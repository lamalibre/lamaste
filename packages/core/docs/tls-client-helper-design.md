# Built-in Connection Client (`lamaste-tls`) — Design Document

> **Status:** as planned, for review. Nothing is implemented yet. The four decisions it builds on
> were taken with issue #21 (below). This note comes first; the code lands in the reviewable
> pull requests listed under _Delivery_.
> **Target:** Lamaste after 5.0.0, on `develop` (based on `a48e8df`, the 5.0.0 release merge). No version is bumped, tagged or published here.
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

## Decisions taken (issue #21)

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
then connecting again with the certificate is a TOCTOU race. A separate process also keeps the key
and the P12 password out of the long-lived Node heap, and a crash in TLS code cannot take the
calling process down.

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

One function, `locateTlsHelper()` in `@lamalibre/lamaste-tls`, answers `{ path, digest, version }`,
`absent` or `refused:<reason>`. Everything that would run the helper calls it.

### Locating

1. Map `process.platform` and `process.arch` to the platform package's name. A platform without a
   build (FreeBSD, 32-bit ARM, Windows) returns `absent`.
2. Resolve `<platform package>/package.json` **from `@lamalibre/lamaste-tls`'s own location**
   (`createRequire(import.meta.url)`). It is never resolved from the caller's directory, the PATH
   or an environment variable, so a different copy elsewhere on the machine is never picked up.
   Not found (`--omit=optional`, or an install made on another platform and copied): `absent`.
3. The platform package's `name` and `version` must equal the expected name and
   `@lamalibre/lamaste-tls`'s own version. Otherwise: `refused:version`.

### Verifying

4. **Integrity of the binary.** `@lamalibre/lamaste-tls` ships `digests.json`, the SHA-256 of each
   platform's `bin/lamaste-tls` as built by the same release run. Release CI writes it between the
   build and the pack (_Release workflow_). The file at the resolved path is opened once with
   `O_RDONLY | O_NOFOLLOW` and must be a regular file. It is hashed through that descriptor, and
   the digest must equal the one listed for this platform. Otherwise: `refused:digest`. A
   workspace build writes `digests.json` from the binaries it just built, so a development
   checkout follows the same rule. There is no "skip the check" switch.
5. **Who can change it.** The file and every ancestor directory up to `/` must be writable by
   nobody but the current user or root: the owner is the current uid or 0, and there is no group or
   other write bit (a directory with the sticky bit set, such as `/tmp`, does not count as
   writable). When the caller runs as root (`lamaste-server`, `create-lamaste-*` under sudo), the
   file and every ancestor must be **owned by root**, the same rule `lamaste-priv` follows.
   Otherwise: `refused:owner`.
6. **It answers as itself.** `lamaste-tls --version` prints exactly `lamaste-tls <protocol>
<version>` (protocol `1`). The version must equal the expected one, and the protocol must be
   one the client speaks. Otherwise: `refused:protocol`.

The verdict is cached per process, keyed by the file's `(dev, ino, size, mtime, ctime)`. Any
change re-runs steps 4–6.

### What the checks are for, and what they are not

- **Other local users** are kept out by step 5. Nobody but the caller's own account, or root, can
  replace the binary or a directory above it. So swapping the file after it was hashed (TOCTOU)
  needs a principal who could already edit the calling JavaScript, and that principal is outside
  the threat model, as it is for the CLIs today.
- **The genuine release binary** is established by step 4. The bytes that run are the bytes
  release CI built and tested at the tag (or the bytes this checkout built). A mixed install,
  hoisting that picked up another version, a truncated download or a hand-copied binary are all
  refused, not run. npm's lockfile integrity covers the tarball. `digests.json` covers the file
  inside it after it has been unpacked.
- **Operators can compare out of band.** `release-manifest.json` on the GitHub Release lists each
  platform package's tarball integrity. `lamaste-agent tls-check` and `lamaste-server tls-check`
  print the binary's path, digest, version and verdict.

### Running it

- The helper is spawned by absolute path with fixed arguments (`lamaste-tls connect`), an
  **empty environment**, `cwd: '/'`, and stdin, stdout and stderr all pipes. It never runs
  through a shell.
- One helper process per TLS connection. undici keeps connections alive, so this means one process
  per pooled connection, not per request. The busiest caller, the agent's 30-second sync, makes a
  few calls per run.

### Which transport a call uses

| Caller                                                              | Helper verified | Helper `absent`                                                        | Helper `refused:*`                                  |
| ------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| CLIs, `lamaste-agentd`, provisioners (certificate-presenting calls) | helper          | curl, only if the probe passes, else refused (today's 5.0.0 behaviour) | **refused**, naming the reason; no fallback to curl |
| Tickets and identity SDKs (D3)                                      | helper          | Node's client, TLS 1.3 only, with the documented residual              | **refused** (the dispatcher throws)                 |
| Desktop app (D4)                                                    | not used        | —                                                                      | —                                                   |

A helper that is present but fails a check is a fault or tampering, so the call fails closed and
never falls back silently. `LAMALIBRE_LAMASTE_TLS_CLIENT=curl` exists for diagnosis on the CLIs
only. It can select curl, which the probe still gates. It can never select a transport that fails
its own check.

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
     "connect": { "host": "203.0.113.10", "port": 9292 },
     "serverName": "203.0.113.10",
     "trust": { "ca": ["-----BEGIN CERTIFICATE-----…"], "pinSha256": "base64…" },
     "identity": { "kind": "pem", "certChain": "…", "key": "…" },
     "alpn": ["http/1.1"],
     "timeoutsMs": { "connect": 10000, "handshake": 10000 }
   }
   ```

   - `connect` may differ from `serverName`. `lamaste-server` connects to `127.0.0.1:9292` and
     verifies the panel's certificate for its public IP, which replaces curl's `--connect-to`.
   - `trust.ca` is required and is the only trust there is. The helper reads **no** system
     trust store. A panel at its domain is given `tls.rootCertificates` (or the caller's own
     roots), and a panel at its IP address its own certificate, as with curl's `--cacert` today.
   - `pinSha256` is optional. It is an SPKI SHA-256 that the verifier checks after the chain,
     still before the client certificate is sent.
   - `identity.kind` is one of:
     - `pem`: chain and PKCS#8, SEC1 or PKCS#1 key;
     - `p12`: base64 bytes and a password;
     - `keychain`: macOS only, an identity label, signed through `SecKeyCreateSignature`, so a
       non-extractable key stays in the keychain;
     - `none`: for a certificate-free fetch.

2. **Helper → Node:** a 4-byte length and one status frame:
   - `{"v":1,"ok":true,"protocol":"TLSv1.3","alpn":"http/1.1"}`; or
   - `{"v":1,"ok":false,"code":…}`, where `code` is one of `untrusted`, `pin`, `name`, `connect`,
     `timeout`, `identity`, `config` or `tls`.

   `ok` is sent only after the handshake has completed. On failure the helper exits. Nothing was
   sent with the client identity unless the server had already been verified.

3. **After `ok`**, plaintext flows both ways: stdin → TLS, TLS → stdout. EOF on stdin sends
   `close_notify`. The peer's `close_notify` closes stdout, and the helper exits 0.

- **stderr** carries at most one short line of fixed diagnostic codes, and never frame contents,
  certificate bytes or key material.
- **Protocol versions:** TLS 1.2 (rustls offers only ECDHE AEAD suites) and TLS 1.3. No
  renegotiation. No resumption across processes. No 0-RTT.

**P12 is parsed in the helper.** Node has no P12 parser, and adding one to the SDKs would be their
first dependency besides undici. The parser accepts only the algorithms that Lamaste's own P12
producers write:

- PBES2 with PBKDF2-HMAC-SHA256 and AES-CBC (OpenSSL 3's default);
- PBES1 with 3DES and SHA-1 (node-forge's default, older OpenSSL);
- MACs HMAC-SHA1 and HMAC-SHA256.

RC2-40 and anything else is `identity`. A fixture test covers a P12 from each producer that
Lamaste has used.

**Mapping to today's errors.** `untrusted` replaces curl's exit 60, so `runWithPanelCurlTls`'s
"re-issued with the same key" path still fetches the certificate through the pin and retries once.
`pin` maps to `PanelCertificateError`, naming `lamaste-agent panel reset-pin`. `connect` and
`timeout` map to the network errors callers already report.

### The Node side

`@lamalibre/lamaste-tls` exports:

- `connectThroughHelper(options)`: spawns the helper, writes the frame, awaits the status, and
  answers a `Duplex` over the child's stdio. It also exposes the `net.Socket` surface undici
  calls (`setNoDelay`, `setKeepAlive`, `setTimeout`, `ref`, `unref`, `alpnProtocol`,
  `authorized`). Killing the child destroys the stream, and destroying the stream kills the child.
- `helperConnector(options)`: an undici `connect` function, so
  `new Agent({ connect: helperConnector(...) })` is a whole dispatcher. undici's pinned major is
  covered by the tests.
- `runRequest(options)`: one HTTP request for the CLIs, replacing their certificate-presenting
  curl calls. It uses undici through the connector, so the CLIs keep one HTTP stack.

## Attack surface

- **New code that root runs.** `lamaste-server` runs the helper with the admin identity, under the
  root-ownership rule of step 5. The helper reads no environment, no files (except the macOS
  keychain, through Security.framework, for `keychain` identities) and no arguments beyond its
  fixed verb.
- **Inputs it parses:**
  - the config frame (bounded, strict schema);
  - PEM;
  - P12, restricted to the algorithms listed above;
  - the server's certificates (rustls with webpki, the stack the desktop already ships);
  - TLS records.

  It parses no HTTP.

- **Secrets:** the key and P12 password cross one pipe once. They are held only for the life of
  the connection and zeroized on drop where the type allows (`zeroize` on the frame buffers and
  the decrypted P12). They never reach argv, the environment, logs or files.
- **Process hardening, Linux:**
  - `PR_SET_DUMPABLE 0` and `RLIMIT_CORE 0`, so no core file and no same-uid ptrace;
  - `PR_SET_NO_NEW_PRIVS`;
  - after the config is read, a Landlock ruleset with no filesystem access (best effort on
    kernels before 5.13, reported by `tls-check`).

  **macOS:** `RLIMIT_CORE 0`.

- **Local reachability:** stdio only. There is no listening socket, so no other local user can
  borrow the identity. (A loopback proxy was rejected for exactly this reason.)
- **Network:** one outbound TCP connection to the frame's `connect` address. The helper resolves
  no names: the caller passes an IP address or a hostname, and resolution is `getaddrinfo` in the
  helper, as curl does today. It follows no redirects, because HTTP is in Node.
- **Supply chain:**
  - the crate's dependencies: rustls, ring, rustls-pki-types/webpki, a P12 parser,
    `serde_json`, `zeroize`, plus `security-framework` on macOS and `landlock` on Linux;
  - `Cargo.lock` committed, builds `--locked`;
  - `cargo deny` (advisories, licenses, crates.io as the only source) and `cargo audit` in CI;
  - release binaries come only from the tag's CI, with GitHub artifact attestations on each
    binary;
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

1. **`cargo test`**: frame bounds and unknown keys; the pin verifier; P12 fixtures from each
   producer (and RC2-40 refused); and zeroized buffers.
2. **The behavioural test** (Node, `packages/tls/client/test/handshake.test.js`). It reuses the
   probe's listener design. A Node TLS listener with `requestCert` and OpenSSL's protocol trace
   counts any non-empty client `certificate_list`. The test runs over TLS 1.2 and TLS 1.3, each
   case 20 times. The listener must record **no** client certificate when:
   - its CA is unknown to the helper;
   - its CA is known but its key fails `pinSha256`;
   - its name fails `serverName`.

   A **control run**, where the helper trusts the listener, must record the certificate, or the
   test fails as `probe_failed`. That proves the listener could have seen it.

3. **Integration:**
   - an undici `Agent` with `helperConnector` makes HTTP/1.1 requests, keep-alive and a streamed
     upload to a listener that checks the client certificate;
   - the SDKs' dispatchers with and without the helper installed;
   - `runRequest` against a stand-in panel.
4. **Selection and integrity:** `absent`; and each refusal (wrong digest, symlink, group-writable
   file, an ancestor writable by others, a version mismatch, a wrong `--version` answer). On
   Linux, the root rule runs under `sudo`.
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

1. Downloads the four binaries into `packages/tls/platforms/*/bin/` (mode 0755).
2. Writes `packages/tls/client/digests.json`.
3. Checks every platform package carries exactly its one binary.
4. Packs as today.

`release-manifest.json` lists the five new packages like any other. `feria.yml` publishes them
unchanged. Publishing is ordered so that no client package is ever available before its helper
packages: platform packages, then `@lamalibre/lamaste-tls`, then everything else.

`create-lamaste` bundles the Linux helper packages in its `vendor/` like the rest of its
dependencies, so the relay's `lamaste-server` has its helper without a further download.

## What stays on curl, behind the probe

- **macOS keychain identities**, until Developer ID signing exists (see above).
- **Platforms without a build:** curl behind the probe, as in 5.0.0.
- **The desktop app (D4):** `api::run_curl` and `cloud.rs`. A later change moves it to rustls in
  process.
- **Calls that present no client certificate** are unaffected: binary downloads (SHA-256
  verified), health probes, npm and Feria, and the pin-only certificate fetch.

The probe stays as the gate for every remaining certificate-presenting curl path. The
curl-invocation test (`curl-invocations.test.js`) keeps failing on any new one.

## Delivery

Each item is one reviewable pull request into `develop`, in order:

1. **This design note.**
2. **The helper crate** (`packages/tls/helper`): the protocol, verifier, identities, hardening and
   `cargo test`; the `tls-helper` CI job on four runners with the behavioural test.
3. **`@lamalibre/lamaste-tls` and the platform packages:**
   - locating and verifying;
   - the connector and `runRequest`;
   - selection and integrity tests;
   - the release workflow (build matrix, `digests.json`, attestations, publish order);
   - `release-packages.mjs`.
4. **The SDKs' dispatchers** (tickets, identity): the helper when installed, today's path when
   absent, a refusal when it is refused. Docs list what each mode guarantees.
5. **Core and the agent side:**
   - a core transport selection;
   - `lamaste-agent` / `lamaste-agentd` panel calls through `runRequest`;
   - `create-lamaste-agent`'s certificate-presenting calls;
   - `lamaste-agent tls-check` (supersedes `curl-check`, which stays as an alias).
6. **The relay side:** `lamaste-server`'s `panel-api.js` (`connect` to loopback, root rule),
   `create-lamaste-admin`, `create-lamaste`'s vendored helper, the cloud provisioner's remote
   calls through `lamaste-server`, and `lamaste-server tls-check`.
7. **Docs and the CHANGELOG:** the security model, the operations guide (`tls-check`, remedies),
   and the residual narrowed to what stays on curl.

## Open points for review

1. **Developer ID signing for macOS**, which unlocks keychain identities in the helper. It is not
   needed for any other part of this work.
2. **Linux arm64 runner availability:** `ubuntu-24.04-arm` is a hosted runner for public
   repositories. If it is unavailable, cross-compile and test under QEMU in CI instead.
