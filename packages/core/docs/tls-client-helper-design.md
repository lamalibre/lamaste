# Built-in Connection Client (`lamaste-tls`) — Design Document

> **Status:** as planned, revised after the first review (see _Review record_). Nothing is
> implemented yet. This note comes first; the code lands in the reviewable pull requests listed
> under _Delivery_.
> **Target:** Lamaste 5.1.0 (a minor release, see _Versioning_), on `develop` (based on `a48e8df`,
> the 5.0.0 release merge). No version is bumped, tagged or published here.
> **Issue:** #21, _Verify the panel inside the TLS handshake in Node clients_.

## Goal

Every Lamaste client that presents a client certificate to a panel verifies the panel's server
certificate **inside the TLS handshake**, before the client certificate goes out. Today two kinds of
client fall short of that:

1. **Node's TLS client**, and so undici and the `@lamalibre/lamaste-tickets` /
   `@lamalibre/lamaste-identity` SDKs. Node finishes the handshake and checks `ca` /
   `rejectUnauthorized` afterwards, in JavaScript. Over TLS 1.2 a listener that holds the panel's
   address is always shown the client certificate (its public identity: name, serial, validity)
   before the connection is refused. Over TLS 1.3 it has not been seen, but that comes down to
   timing, not a guarantee. The SDKs offer TLS 1.3 only and document this residual.
2. **The CLIs' curl.** 5.0.0 gates every certificate-presenting curl call behind a behavioural
   probe (core `curl-probe.ts`). A curl that presents its certificate to a server it cannot verify
   is refused. On a machine whose curl is refused (curl 8.17.0–8.23.x with an OpenSSL-family
   backend, without upstream 22a680d), the operator must put a fixed curl first on the PATH.

Exposure in both cases is the certificate itself. In TLS 1.3 there is also a CertificateVerify
over the impostor's own transcript, which cannot be replayed. No private key and no request data
are exposed.

## Decisions

The maintainers took four decisions when this work was scheduled. They are recorded here, not on
the issue.

| #   | Decision                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------- |
| D1  | A **separate Rust helper program** that does the TLS layer only. No code is loaded into Node (no napi module).         |
| D2  | **One npm package per platform per release**: macOS arm64, macOS x64, Linux arm64, Linux x64.                          |
| D3  | The **SDKs use the helper when it is installed**, and keep today's path when it is not.                                |
| D4  | **The desktop app stays on its current client** (rustls reads plus curl behind the probe) for now, and switches later. |

## Why a helper, and why rustls

rustls processes the server's whole flight and calls its certificate verifier before it writes
the client's Certificate message, in TLS 1.2 (`ExpectServerDone`) and in TLS 1.3 (the client
Certificate follows the server's Finished). That holds by construction of its state machine, not
by timing. The desktop's `panel_tls.rs` already relies on it.

Node cannot do this on its own. Node sets `SSL_VERIFY_NONE` for clients, exposes no client
certificate callback, and verifies after `SSL_connect`. Pre-verifying on a first connection and
then connecting again with the certificate is a TOCTOU race.

A separate process also means a crash in TLS code cannot take the calling process down. It does
**not** keep secrets out of the Node process: Node reads the PEM or P12 and its password to build
the config frame, and a password held in a JavaScript string stays in the V8 heap until it is
collected. The frame `Buffer` is zero-filled once written; nothing more is claimed.

## Components

```
packages/tls/
├── helper/                    Rust crate → binary `lamaste-tls` (not published to crates.io)
├── client/                    @lamalibre/lamaste-tls — JS: locate, verify, spawn; undici connector
└── platforms/
    ├── darwin-arm64/          @lamalibre/lamaste-tls-darwin-arm64  (bin/lamaste-tls)
    ├── darwin-x64/            @lamalibre/lamaste-tls-darwin-x64
    ├── linux-arm64/           @lamalibre/lamaste-tls-linux-arm64   (static, musl)
    └── linux-x64/             @lamalibre/lamaste-tls-linux-x64     (static, musl)
```

- **`@lamalibre/lamaste-tls`** has no runtime dependencies. It lists the four platform packages
  as `optionalDependencies` at its own exact version (the pattern esbuild uses), with `os` / `cpu`
  set on each, so npm installs only the matching one. No install scripts: `--ignore-scripts` holds
  everywhere.
- **Consumers**:
  - core `@lamalibre/lamaste`, for the CLIs, `lamaste-agentd` and the provisioners;
  - `@lamalibre/lamaste-tickets`;
  - `@lamalibre/lamaste-identity`.

  Each depends on `@lamalibre/lamaste-tls` at the release's exact version. Every package is
  released at one version (`release-packages.mjs` enforces this), so a client's JS and its helper
  always come from the same release.

- **The binary** is built from `packages/tls/helper` only by release CI, at the tag
  (_Release workflow_). Linux builds are static against musl, so one binary runs on every glibc or
  musl distribution Lamaste supports. macOS builds carry the linker's ad-hoc signature, which
  arm64 requires.
- **Crypto provider:** rustls with `ring`. It builds static for musl with a C compiler alone, and
  its binary is smaller than one with aws-lc-rs. The desktop keeps aws-lc-rs; the two do not need
  to match.

## How a client selects the helper and verifies it is the genuine one

One function, `locateTlsHelper()` in `@lamalibre/lamaste-tls`, answers `{ path, digest, version }`
(where `path` is the private copy of step 5), `absent:<reason>` or `refused:<reason>`. Everything
that would run the helper calls it.

### Locating

1. Map `process.platform` and `process.arch` to the platform package's name. A platform without a
   build (FreeBSD, 32-bit ARM, Windows) returns `absent:platform`.
2. Resolve `<platform package>/package.json` **from `@lamalibre/lamaste-tls`'s own location**
   (`createRequire(import.meta.url)`). It is never resolved from the caller's directory, the PATH
   or an environment variable, so a different copy elsewhere on the machine is never picked up.
   Not found: `absent:package`. The usual causes are `--omit=optional`, a lockfile written on
   another platform that lost the other platforms' optional dependencies (npm/cli#4828), an
   install copied between platforms, a bundler that rewrote `import.meta.url`, or Yarn PnP.
   `tls-check` names them.
3. The platform package's `name` and `version` must equal the expected name and
   `@lamalibre/lamaste-tls`'s own version. Otherwise: `refused:version`.

### Verifying

4. **Integrity of the binary.** `@lamalibre/lamaste-tls` ships `digests.json`, the SHA-256 of each
   platform's `bin/lamaste-tls` as built by the same release run. Release CI writes it between the
   build and the pack (_Release workflow_). The file at the resolved path is opened once with
   `O_RDONLY | O_NOFOLLOW`, must be a regular file of at most 32 MiB, and is read whole through
   that descriptor. The SHA-256 of those bytes must equal the one listed for this platform.
   Otherwise: `refused:digest`. A workspace build writes `digests.json` from the binaries it just
   built, so a development checkout follows the same rule. There is no "skip the check" switch.
5. **The bytes that run are a private copy.** The verified bytes, still in memory, are written to
   a per-user cache and the helper is executed from there, never from the npm install:
   - the cache is `<home>/.lamalibre/lamaste/tls-helper/`, where `<home>` comes from the password
     database (`os.userInfo().homedir`), never from `HOME`; the directories are created 0700;
   - the copy is named by its digest (`<sha256 hex>`). It is written to a temporary name
     (`O_CREAT | O_EXCL | O_NOFOLLOW`, 0600), fsynced, `fchmod`ed to 0500 and renamed into place;
   - an existing copy is reused only when, opened `O_NOFOLLOW`, it is a regular file owned by the
     caller's uid with mode exactly 0500 and its bytes hash to the same digest; anything else is
     removed and written again (or, if it cannot be removed, `refused:cache`);
   - the cache directory and every ancestor up to `/` must be writable by nobody but the caller's
     uid or root (owner is the uid or 0, no group or other write bit; a sticky directory such as
     `/tmp` does not count as writable). When the caller runs as root (`lamaste-server`,
     `create-lamaste-*` under sudo), all of them must be **owned by root**, the same rule
     `lamaste-priv` follows. Otherwise: `refused:cache`, naming the path;
   - only the two most recently used copies are kept.

   The npm install itself is not held to an ownership rule. On Ubuntu, users have private groups
   and a umask of 002, so a user's own npm install is group-writable (_Review record_); requiring
   otherwise would refuse ordinary installs. Its bytes are trusted only after step 4, and only the
   copy is run.

6. **It answers as itself.** The copy is run as `lamaste-tls --version` (deadline 5 s, then
   SIGKILL). It must print exactly `lamaste-tls <protocol> <version>` (protocol `1`) and exit 0.
   The version must equal the expected one, and the protocol must be one the client speaks.
   Otherwise: `refused:protocol`. A copy that cannot be executed (a `noexec` home, `EACCES`,
   `ENOEXEC`) is `refused:exec`.

The verdict is cached per process, keyed by the `(dev, ino, size, mtime, ctime)` of both the
install file and the copy. Any change re-runs steps 4–6.

### What the checks are for, and what they are not

- **Other local users** cannot change the bytes that run. Only the caller's own account, or root,
  can write the copy or any directory above it. So swapping the copy after it was verified
  (TOCTOU) needs a principal who could already edit the calling JavaScript, and that principal is
  outside the threat model, as it is for the CLIs today. A group-writable npm install can be
  altered by another member of its group, but altered bytes fail step 4 and are never copied.
- **The genuine release binary** is established by step 4. The bytes that run are the bytes
  release CI built and tested at the tag (or the bytes this checkout built). A mixed install,
  hoisting that picked up another version, a truncated download or a hand-copied binary are all
  refused, not run. npm's lockfile integrity covers the tarball. `digests.json` covers the file
  inside it after it has been unpacked.
- **Operators can compare out of band.** `release-manifest.json` on the GitHub Release lists each
  platform package's tarball integrity, and each binary carries a build provenance attestation.
  `lamaste-agent tls-check` and `lamaste-server tls-check` print the install path, the copy's
  path, the digest, the version, the verdict and, on Linux, whether Landlock was applied.

### Running it

- The copy is spawned by absolute path with fixed arguments (`lamaste-tls connect`), an
  **empty environment**, `cwd: '/'`, and stdin, stdout and stderr all pipes. It never runs
  through a shell.
- One helper process per TLS connection. undici keeps connections alive, so this means one process
  per pooled connection, not per request. The busiest caller, the agent's 30-second sync, makes a
  few calls per run.

### Which transport a call uses

| Caller                                                              | Helper verified | Helper `absent:*`                                                               | Helper `refused:*`                                  |
| ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------- | --------------------------------------------------- |
| CLIs, `lamaste-agentd`, provisioners (certificate-presenting calls) | helper          | curl, only if the probe passes, else refused (5.0.0's behaviour), and a warning | **refused**, naming the reason; no fallback to curl |
| Tickets and identity SDKs (D3), default                             | helper          | Node's client, TLS 1.3 only, with the documented residual                       | **refused** (the dispatcher throws)                 |
| Tickets and identity SDKs with `tlsClient: 'helper'`                | helper          | **refused** (the dispatcher throws `absent:<reason>`)                           | **refused**                                         |
| Desktop app (D4)                                                    | not used        | —                                                                               | —                                                   |

There is one rule and no switch: a helper that is present but fails a check is a fault or
tampering, and the call fails closed. Nothing selects curl or Node's client while the helper is
refused, and no environment variable or flag changes that (an earlier draft had one for diagnosis;
it is dropped). `tls-check` is the diagnosis: it reports each transport's verdict without making a
certificate-presenting call. A test asserts that no code path reaches curl or Node TLS after a
`refused:*` verdict.

The fallback for `absent:*` is not silent:

- the CLIs and `lamaste-agentd` print one warning per process naming the reason and
  `tls-check`;
- the SDKs' dispatchers report the transport they chose (`dispatcher.lamasteTlsClient`:
  `'helper'` or `'node'`, with the `absent` reason), and accept `tlsClient: 'helper'` to require the
  helper (fail closed) or `'auto'` (the default, D3). Lamaste's own packages that use the SDKs on
  a platform with a build pass `'helper'`.

**macOS keychain identities** (hardware-bound agent and admin keys). Today the key is imported
with `-T /usr/bin/curl` and the partition list `apple-tool:,apple:`, so macOS lets only Apple's
tools use it without a prompt. For a binary with no Developer ID signature, the keychain's access
list pins its code hash, which changes with every release. Each update would then need the login
password again. Until Lamaste signs its macOS binaries with a Developer ID (partition
`teamid:<id>`, a designated requirement that survives updates), keychain identities stay on
`/usr/bin/curl`, which macOS ships, and which the probe passes on every macOS runner in CI. The
helper's keychain signing (below) is built and tested in CI with a temporary keychain, so the
switch is a provisioning change when the signing exists.

## The helper's protocol

Over the helper's stdio, version 1:

1. **Node → helper:** a 4-byte big-endian length, then a UTF-8 JSON config frame of at most
   256 KiB, with unknown keys refused:

   ```json
   {
     "v": 1,
     "connect": { "addresses": ["203.0.113.10"], "port": 9292 },
     "serverName": "203.0.113.10",
     "trust": { "certificate": "-----BEGIN CERTIFICATE-----…", "pinSha256": "base64…" },
     "identity": { "kind": "pem", "certChain": "…", "key": "…" },
     "alpn": ["http/1.1"],
     "timeoutsMs": { "connect": 10000, "handshake": 10000 }
   }
   ```

   - **`connect.addresses`** is a list of 1–8 IP literals, tried in order. The helper accepts **no
     host names**: Node resolves them (`dns.lookup` with `all: true`, which follows the system's
     resolver configuration) before spawning the helper. The helper therefore reads no
     `/etc/hosts`, `resolv.conf` or `nsswitch.conf`, which is what lets Landlock deny the whole
     filesystem (below).
   - **`serverName`** is what the certificate is verified for, and may differ from the address.
     `lamaste-server` connects to `127.0.0.1:9292` and verifies the panel's certificate for its
     public IP, which replaces curl's `--connect-to`.
   - **`trust`** takes exactly one of three forms, and it is the only trust there is:
     - **a domain `serverName`, `{ "system": true }`**: the operating system's trust store, as
       curl uses for a panel at its domain today. The helper loads it (`rustls-native-certs`:
       the certificate files on Linux, the keychain trust settings on macOS) **before** Landlock
       is applied, and verifies the chain with webpki;
     - **a domain `serverName`, `{ "ca": [PEM…] }`**: these roots only (at most 32 certificates),
       for callers that pass their own CA, such as the SDKs' `ca` option;
     - **an IP `serverName`, `{ "certificate": PEM, "pinSha256": … }`**, both required. The IP
       panel's certificate is self-signed and generated by `create-lamaste` with OpenSSL's
       default extensions, so it is marked `CA:TRUE`, and webpki refuses a CA certificate as an end
       entity (`CaUsedAsEndEntity`). The helper therefore does not build a chain for an IP. Its
       own verifier admits the server's certificate only when its DER equals `certificate` byte for
       byte (what curl's `--cacert` with that file accepts today), its SPKI SHA-256 equals
       `pinSha256`, its subjectAltName names the IP, and it is inside its validity period. The
       handshake signature is checked against that certificate's key with rustls's own
       `verify_tls12_signature` / `verify_tls13_signature`. An IP `serverName` with any other
       `trust` is `config`.

     A domain `serverName` may also carry `pinSha256`, checked after the chain, as the agents do
     today. Every check runs inside the verifier, before the client certificate is sent.

   - **`identity.kind`** is one of:
     - `pem`: chain (at most 8 certificates) and a PKCS#8, SEC1 or PKCS#1 key;
     - `p12`: base64 bytes (at most 64 KiB) and a password;
     - `keychain`: macOS only, an identity label, signed through `SecKeyCreateSignature`, so a
       non-extractable key stays in the keychain;
     - `none`: for a certificate-free fetch.

   **The 256 KiB limit** holds every field at its cap (32 roots, an 8-certificate chain, a 64 KiB
   P12, each certificate at most 16 KiB in PEM), with room to spare. A unit test builds that frame.
   The system trust store is never sent in the frame: Node's bundled roots alone are about 175 KiB
   as JSON (116 certificates on Node 22), and passing them would also have changed whose roots a
   domain panel is checked against.

2. **Helper → Node:** a 4-byte length (at most 4 KiB) and one status frame, with unknown keys
   refused by Node:
   - `{"v":1,"ok":true,"protocol":"TLSv1.3","alpn":"http/1.1"}`; or
   - `{"v":1,"ok":false,"code":…}`, where `code` is one of `untrusted`, `pin`, `name`, `connect`,
     `timeout`, `identity`, `config` or `tls`.

   `ok` is sent only after the handshake has completed. On failure the helper exits. Nothing was
   sent with the client identity unless the server had already been verified.

3. **After `ok`**, plaintext flows both ways: stdin → TLS, TLS → stdout. EOF on stdin sends
   `close_notify`. The helper exits 0 **only** after it has received the peer's `close_notify`. A
   TCP close without `close_notify` (truncation) makes it exit 3, and any TLS error after `ok` makes
   it exit 4.

- **stderr** carries at most one short line of fixed diagnostic codes, and never frame contents,
  certificate bytes or key material. Node reads at most 1 KiB of it and accepts only
  `[a-z_]{1,32}`.
- **Protocol versions:** with any identity other than `none`, **TLS 1.3 only**: in TLS 1.2 the
  client Certificate travels unencrypted, and the 5.0.0 SDKs already refuse 1.2. Every panel
  vhost Lamaste writes offers TLS 1.3. With `identity: none`, TLS 1.2 (ECDHE AEAD suites only) and
  1.3. No renegotiation. No resumption across processes. No 0-RTT.

**P12 is parsed in the helper.** Node has no P12 parser, and adding one to the SDKs would be their
first dependency besides undici. The helper's own parser accepts only the algorithms that
Lamaste's own P12 producers write:

- PBES2 with PBKDF2-HMAC-SHA256 and AES-CBC (OpenSSL 3's default);
- PBES1 `pbeWithSHAAnd3-KeyTripleDES-CBC` (node-forge's default, older OpenSSL);
- MACs HMAC-SHA1 and HMAC-SHA256.

RC2-40 and anything else is `identity`. It is a minimal parser in the crate, not a P12 crate: the
existing ones (`p12`, `p12-keystore`) have few maintainers and parse more than Lamaste needs, and
root runs this code on the admin's secret. It is written over RustCrypto's `der`, `pkcs5` (PBES2),
`aes`, `des`, `cbc`, `hmac`, `sha1` and `sha2`. The PKCS#12 key derivation that PBES1 and the MAC
need (RFC 7292, Appendix B) is about forty lines, tested against published vectors. Every
structure is length-checked before it is read. A fixture test covers a P12 from each producer that
Lamaste has used, and a `cargo fuzz` target runs for a bounded time in CI.

**Mapping to today's errors.** `untrusted` replaces curl's exit 60, so `runWithPanelCurlTls`'s
"re-issued with the same key" path still fetches the certificate through the pin and retries once.
`pin` maps to `PanelCertificateError`, naming `lamaste-agent panel reset-pin`. `connect` and
`timeout` map to the network errors callers already report.

### Failures at the process boundary

Each of these has a defined outcome and a test in PR 3:

| Failure                                                          | Outcome                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No status frame within `connect + handshake + 2 s`               | Node sends SIGKILL; the connection fails `helper_timeout`                                                                                                                                                                  |
| EOF before a whole status frame, or the helper exits before `ok` | `helper_exit`, with the exit code or signal                                                                                                                                                                                |
| Status frame over 4 KiB, not JSON, unknown keys, unknown `code`  | Node sends SIGKILL; `helper_protocol`                                                                                                                                                                                      |
| stdout ends after `ok`                                           | Node holds the stream's end until the child exits. Exit 0: the stream ends. Anything else: it is destroyed `truncated`                                                                                                     |
| stdin write fails (`EPIPE`)                                      | The stream is destroyed with the child's exit status                                                                                                                                                                       |
| Idle connection                                                  | Node's caller closes it (undici's `keepAliveTimeout`, `runRequest`'s deadline); destroying the stream kills the child                                                                                                      |
| The Node process dies                                            | The pipes close. The helper sees EOF on stdin and exits. On Linux it also sets `PR_SET_PDEATHSIG` (SIGKILL), re-checking its parent after setting it; on macOS it watches the parent with kqueue `EVFILT_PROC`/`NOTE_EXIT` |
| More stderr than 1 KiB                                           | The rest is read and discarded                                                                                                                                                                                             |

### The Node side

`@lamalibre/lamaste-tls` exports:

- `connectThroughHelper(options)`: resolves the name, spawns the helper, writes the frame, awaits
  the status, and answers a `Duplex` over the child's stdio. It also carries the `net.Socket`
  members undici may call (`setNoDelay`, `setKeepAlive`, `setTimeout`, `ref`, `unref`,
  `alpnProtocol`, `authorized`). Killing the child destroys the stream, and destroying the stream
  kills the child.
- `helperConnector(options)`: an undici `connect` function, so
  `new Agent({ connect: helperConnector(...) })` is a whole dispatcher. undici accepts a plain
  `Duplex` from a custom connector (_Review record_). The SDKs' whole undici range is covered by the
  tests.
- `runRequest(options)`: one HTTP request for the CLIs, replacing their certificate-presenting
  curl calls. It uses undici through the connector, so the CLIs keep one HTTP stack.

## Attack surface

- **New code that root runs.** `lamaste-server` runs the helper with the admin identity, from a
  root-owned copy (step 5). The helper reads no environment and no arguments beyond its fixed verb.
  It reads files only to load the system trust store when `trust.system` is set, before Landlock
  is applied, and the macOS keychain, through Security.framework, for `keychain` identities and
  trust settings.
- **Inputs it parses:**
  - the config frame (bounded, strict schema);
  - PEM;
  - P12, restricted to the algorithms listed above;
  - the system trust store's certificates, when asked for;
  - the server's certificates (rustls with webpki, the stack the desktop already ships, or the
    IP verifier's byte comparison);
  - TLS records.

  It parses no HTTP and no DNS.

- **Secrets:** the key and P12 password cross one pipe once. In the helper they are held only for
  the life of the connection and zeroized on drop where the type allows (`zeroize` on the frame
  buffers and the decrypted P12). They never reach argv, the environment, logs or files. The Node
  side holds them as it does today (_Why a helper_).
- **Process hardening, Linux:**
  - `PR_SET_DUMPABLE 0` and `RLIMIT_CORE 0`, so no core file and no same-uid ptrace;
  - `PR_SET_NO_NEW_PRIVS`;
  - `PR_SET_PDEATHSIG`;
  - once the config is read and the trust store loaded, a Landlock ruleset that handles every
    filesystem access right and grants none (best effort on kernels before 5.13, reported by
    `tls-check`).

  **macOS:** `RLIMIT_CORE 0`.

- **Local reachability:** stdio only. There is no listening socket, so no other local user can
  borrow the identity. (A loopback proxy was rejected for exactly this reason.)
- **Network:** one outbound TCP connection, to one of the frame's IP literals. It follows no
  redirects, because HTTP is in Node.
- **Supply chain:**
  - the crate's dependencies: rustls, ring, rustls-pki-types/webpki, `rustls-native-certs`, the
    RustCrypto crates listed for P12, `serde_json`, `zeroize`, plus `security-framework` on macOS
    and `landlock` on Linux;
  - `Cargo.lock` committed, builds `--locked`;
  - `cargo deny` (advisories, licenses, crates.io as the only source) and `cargo audit` in CI;
  - release binaries come only from the tag's CI, with GitHub artifact attestations on each
    binary, verified again before they are packed;
  - the same `@lamalibre` trust as the packages that load it.
- **Failure is refusal.** No error path falls back to a weaker transport (see the table above).

## Tests on all four platforms in CI

A new CI job, `tls-helper`, runs on four runners:

| Target                       | Runner             |
| ---------------------------- | ------------------ |
| `aarch64-apple-darwin`       | `macos-latest`     |
| `x86_64-apple-darwin`        | `macos-15-intel`   |
| `aarch64-unknown-linux-musl` | `ubuntu-24.04-arm` |
| `x86_64-unknown-linux-musl`  | `ubuntu-24.04`     |

On each, the job builds the helper natively and runs:

1. **`cargo test`**: frame bounds (including a frame with every field at its cap) and unknown
   keys; host names in `connect.addresses` refused; the IP verifier; the pin verifier; P12
   fixtures from each producer (and RC2-40 refused); the PKCS#12 KDF vectors; and zeroized
   buffers. A bounded `cargo fuzz` run on the frame and P12 parsers (Linux x64 only).
2. **The behavioural test** (Node, `packages/tls/client/test/handshake.test.js`). It reuses the
   probe's listener design. A Node TLS listener with `requestCert` and OpenSSL's protocol trace
   counts any non-empty client `certificate_list`. Each case runs 20 times. The listener must
   record **no** client certificate when:
   - its CA is unknown to the helper (TLS 1.3);
   - its CA is known but its key fails `pinSha256` (TLS 1.3);
   - its name fails `serverName` (TLS 1.3);
   - it is an IP listener whose certificate is not the given one, or whose key fails the pin;
   - it offers **TLS 1.2 only** (the helper must refuse with `tls` before any certificate).

   **Control runs**, where the helper trusts the listener, must record the certificate, or the test
   fails as `probe_failed`. That proves the listener could have seen it. There are two: a domain
   listener with a CA chain, and an **installer-shaped IP listener**: a certificate made exactly as
   `create-lamaste` makes it (`openssl req -x509 … -addext subjectAltName=IP:<ip>`, so `CA:TRUE`),
   connected to by IP with `trust.certificate` and `pinSha256`.

3. **Integration:**
   - an undici `Agent` with `helperConnector` makes HTTP/1.1 requests, keep-alive and a streamed
     upload to a listener that checks the client certificate, on the lowest and highest undici
     versions of the SDKs' range;
   - a named target (`localhost`, resolved by Node) with Landlock applied, on both Linux runners;
   - the SDKs' dispatchers with the helper installed, absent (`'auto'` and `'helper'`) and refused;
   - `runRequest` against a stand-in panel;
   - the process-boundary failures above, each with a stand-in helper that misbehaves in that way.
4. **Selection and integrity:** each `absent:*` cause; each refusal (wrong digest, symlink, a
   version mismatch, a wrong `--version` answer, a `--version` that hangs, a cache directory or
   ancestor writable by others, a tampered or wrongly owned copy, a `noexec` cache on Linux); and an
   npm install **made under umask 002**, which must be accepted. On Linux, the root rule runs under
   `sudo`.
5. **macOS keychain (both macOS runners):** a temporary keychain with an identity imported `-x`,
   its access list naming the built helper. A `keychain` identity completes the handshake. A
   non-matching label is `identity`.

The **release workflow** runs tests 2 and 4 again on each platform against the exact binary it
publishes, before upload.

Ubuntu 24.04 and 26.04 both run the Linux x64 musl binary, because the curl matrix already covers
both and the helper must not depend on the system's libraries. If a macOS job is cancelled because
no hosted runner was available, it is re-run, not skipped.

## Release workflow

`release.yml` gains a `tls-helper` matrix job (the four targets above), which runs before the
current pack job:

1. Build `--locked --release` with a stripped binary and `--remap-path-prefix`.
2. Run the tests against the built binary.
3. Attest provenance (`actions/attest-build-provenance`).
4. Upload the binary as an artifact.

The pack job then:

1. Downloads the four binaries and runs `gh attestation verify` on each, against this repository
   and this workflow. A binary that fails is not packed, and the release stops.
2. Places them in `packages/tls/platforms/*/bin/` (mode 0755).
3. Writes `packages/tls/client/digests.json` from those exact files. In a checkout,
   `digests.json` and the platform `bin/` directories are git-ignored; the pack job checks that the
   `digests.json` it packs is the one it just wrote, and that each digest matches the binary in its
   platform package.
4. Checks every platform package carries exactly its one binary.
5. Packs as today.

`release-manifest.json` lists the five new packages like any other. `feria.yml` publishes them
unchanged. Publishing is ordered so that no client package is ever available before its helper
packages: platform packages, then `@lamalibre/lamaste-tls`, then everything else.

`create-lamaste` bundles the Linux helper packages in its `vendor/` like the rest of its
dependencies, so the relay's `lamaste-server` has its helper without a further download.

## What stays on curl or Node TLS

- **macOS keychain identities**, until Developer ID signing exists (see above): curl, behind the
  probe.
- **Wherever the helper is `absent:*`**: the CLIs on curl behind the probe, and the SDKs (with
  `'auto'`) on Node's client with the documented residual. This covers platforms without a build
  and installs that dropped the optional package.
- **The desktop app (D4):** `api::run_curl` and `cloud.rs`. A later change moves it to rustls in
  process.
- **Calls that present no client certificate** are unaffected: binary downloads (SHA-256
  verified), health probes, npm and Feria, and the pin-only certificate fetch.

The probe stays as the gate for every remaining certificate-presenting curl path. The
curl-invocation test (`curl-invocations.test.js`) keeps failing on any new one.

## Versioning

The work ships in a **minor** release, 5.1.0, without a `BREAKING-CHANGE` footer, because:

- **every existing call keeps working on a correct install.** The SDKs' constructors and options
  are unchanged; `tlsClient` and `lamasteTlsClient` are additions. `curl-check` stays as an alias of
  `tls-check`;
- **the new refusals come only from a helper that fails its own integrity checks.** That is a
  damaged or tampered install, which 5.0.0 already treats as a refusal for curl (the probe). An
  install without the helper behaves exactly as 5.0.0 does, with a warning added;
- **TLS 1.3 only with an identity** changes nothing in practice. The SDKs already refuse 1.2, and
  every panel vhost Lamaste writes offers 1.3;
- **the new runtime dependency** (`@lamalibre/lamaste-tls` and its optional platform packages)
  comes from the same release and the same registry as the SDKs themselves.

The CHANGELOG lists the refusals under _Security_, with `tls-check` as the remedy. If review of
PR 4 or 5 finds a behaviour change this list misses, the release becomes 6.0.0 instead. That is
decided before either PR merges.

## Delivery

Each item is one reviewable pull request into `develop`, in order:

1. **This design note.**
2. **The helper crate** (`packages/tls/helper`): the protocol, the verifiers (chain and IP), the
   P12 parser, identities, hardening and `cargo test`; the `tls-helper` CI job on four runners with
   the behavioural test.
3. **`@lamalibre/lamaste-tls` and the platform packages:**
   - locating, verifying and the private copy;
   - the connector, name resolution and `runRequest`;
   - the process-boundary failures;
   - selection and integrity tests;
   - the release workflow (build matrix, attestation check, `digests.json`, publish order);
   - `release-packages.mjs`.
4. **The SDKs' dispatchers** (tickets, identity): the helper when installed, today's path when
   absent (`'auto'`), `tlsClient: 'helper'`, a refusal when it is refused, `lamasteTlsClient`. Docs
   list what each mode guarantees.
5. **Core and the agent side:**
   - a core transport selection;
   - `lamaste-agent` / `lamaste-agentd` panel calls through `runRequest`;
   - `create-lamaste-agent`'s certificate-presenting calls;
   - `lamaste-agent tls-check` (supersedes `curl-check`, which stays as an alias).
6. **The relay side:** `lamaste-server`'s `panel-api.js` (`connect` to loopback, root rule),
   `create-lamaste-admin`, `create-lamaste`'s vendored helper, the cloud provisioner's remote
   calls through `lamaste-server`, and `lamaste-server tls-check`.
7. **Docs and the CHANGELOG:** the security model, the operations guide (`tls-check`, each
   `absent` and `refused` reason with its remedy, npm/cli#4828), and the residual stated as what
   stays on curl or Node TLS (above).

## Open points for review

1. **Developer ID signing for macOS**, which unlocks keychain identities in the helper. It is not
   needed for any other part of this work.
2. **Intel macOS runners end with the macOS 15 image.** `macos-15-intel` is GitHub's last x86_64
   image (actions/runner-images#13045). Its retirement is proposed for 29 November 2027
   (actions/runner-images#15456). Before then, the `x86_64-apple-darwin` build moves to an arm64
   runner as a cross-build, and its tests run there under Rosetta 2. Whether the darwin-x64
   package is kept at all after that is a separate decision.

## Review record

The first review of this note (at `ddaf16f`) found three blocking problems, six major and five
minor. Each is addressed above:

| Finding                                                    | Where                                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| The IP panel's certificate is `CA:TRUE`; webpki refuses it | Protocol, `trust` for an IP; behavioural test, installer-shaped control |
| The ownership rule refused ordinary npm installs           | Verifying, step 5 (private copy); test 4 under umask 002                |
| Name resolution versus Landlock                            | Protocol, `connect.addresses`; integration test with a named target     |
| TLS 1.2 offered with an identity                           | Protocol versions; behavioural test, TLS 1.2-only listener              |
| Process-boundary failures                                  | _Failures at the process boundary_                                      |
| Frame limit and trust source                               | Protocol, `trust` and the 256 KiB limit                                 |
| A missing helper was silent                                | Transport table, `tlsClient`, warnings, `tls-check`                     |
| The diagnosis switch contradicted the table                | Dropped; one rule                                                       |
| Versioning undecided                                       | _Versioning_                                                            |
| P12 parser                                                 | Minimal parser over RustCrypto, fuzzed                                  |
| Key isolation overstated                                   | _Why a helper_, _Attack surface_                                        |
| Release flow                                               | Attestation check, `digests.json` git-ignored and re-checked            |
| Intel macOS runners                                        | Open point 2                                                            |
| Decisions said to be on the issue                          | _Decisions_                                                             |

Facts checked for this revision:

- **The IP certificate.** `create-lamaste` (`tasks/nginx.js`) runs
  `openssl req -x509 -newkey rsa:2048 … -addext subjectAltName=IP:<ip>`, which gives
  `basicConstraints: critical, CA:TRUE`. rustls-webpki 0.103.16 refuses that certificate as an end
  entity (`verify_cert.rs`, `CaUsedAsEndEntity`).
- **The umask.** On a freshly launched Ubuntu 24.04 cloud image, `login.defs` has `UMASK 022` and
  `USERGROUPS_ENAB yes`, and `pam_umask` is in `common-session`. The umask is `0002` for `ubuntu`
  and for a new user (`useradd -m`) in `su -`, `sudo -i` and non-interactive sessions. That user's
  `npm i -g` under a user prefix and a local `npm i` both left directories `drwxrwxr-x` and the
  bin file `-rwxrwxr-x`, group the user's private group.
- **undici with a `Duplex`.** A custom `connect` that answers a plain `Duplex` over a child
  process's stdio (not a `net.Socket`) served sequential keep-alive GETs and a streamed 5 MiB
  upload on undici 7.8.0 and 7.25.0 (the lower bound of the SDKs' `^7.8.0` range, and the
  workspace's version). undici called only `ref` and `unref` on it.
- **`ubuntu-24.04-arm`** has been generally available for public repositories since
  7 August 2025, free of charge.
- **Node's bundled roots** are 116 certificates and 178,751 bytes as JSON on Node 22.23.
