# Built-in Connection Client (`lamaste-tls`) — Design Document

> **Status:** approved after three reviews (see _Review record_). The helper crate
> (`packages/tls/helper`, _Delivery_ step 2) and `@lamalibre/lamaste-tls` with its platform
> packages and their release (step 3), the SDKs' dispatchers (step 4) and core's transport with
> the agent side (step 5) are implemented as described here; steps 6–7 are not yet.
> Each implementing pull request updates this note.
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
  everywhere. `runRequest` alone needs undici: it is an **optional peer dependency** (`^7.8.0`,
  the SDKs' range), loaded on the first `runRequest` call, so the connector and
  `connectThroughHelper` pull nothing in. Its consumers already depend on undici. The package's
  `engines` stay core's (`>=20.4.0`); undici 7 needs Node 20.18.1, so `runRequest` checks that
  floor itself and says so before loading it.
- **In this repository** the client is a workspace (`packages/*/*`); the platform packages are
  not, since npm refuses to install a workspace whose `os` / `cpu` do not match. The root
  package.json (private) lists them as `file:` `optionalDependencies` instead: the lockfile
  records all four, and `npm ci` links the one of this machine, so the client resolves it as an
  install would. `digests.json` and the platforms' `bin/` are git-ignored. `npm run build` writes
  `digests.json` from whatever binaries are present (none: it lists none, and the client answers
  `refused:digest`); `node packages/tls/client/scripts/digests.mjs install-host` builds the helper
  for this machine at the client's version, puts it in its platform package and writes the
  digests. The client's tests need that binary and run as `npm run test:helper -w
packages/tls/client`, in the `tls-helper` CI job rather than the workspace-wide `npm test`.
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
   install copied between platforms, or a bundler that rewrote `import.meta.url`. A resolved path
   that is not on the real filesystem, such as one inside a Yarn PnP `.zip` archive, is also
   `absent:package`: the binary is only looked for at a path `lstat` finds as a regular file under
   a real directory. `tls-check` names the cause.
3. The platform package's `name` and `version` must equal the expected name and
   `@lamalibre/lamaste-tls`'s own version. Otherwise, or when its `package.json` is not JSON:
   `refused:version`. `@lamalibre/lamaste-tls`'s own `package.json` or `digests.json` that cannot
   be read or parsed is `refused:digest`: they are the package's own bytes, and nothing can be
   checked without them.

### Verifying

4. **Integrity of the binary.** `@lamalibre/lamaste-tls` ships `digests.json`, the SHA-256 of each
   platform's `bin/lamaste-tls` as built by the same release run. Release CI writes it between the
   build and the pack (_Release workflow_). The file at the resolved path is opened once with
   `O_RDONLY | O_NOFOLLOW`, must be a regular file of at most 32 MiB, and is read whole through
   that descriptor. The SHA-256 of those bytes must equal the one listed for this platform.
   Otherwise: `refused:digest`. A read that fails because of the file's nature — a link (`ELOOP`
   under `O_NOFOLLOW`), not a regular file, over 32 MiB, changed while read, or an error the client
   does not know — is `refused:digest` too. A read the environment prevents — `EACCES`, `EPERM`,
   `EMFILE`, `ENFILE`, `EIO`, or the file missing — is `absent:package`. A workspace build writes
   `digests.json` from the binaries it just built, so a development checkout follows the same
   rule. There is no "skip the check" switch.
5. **The bytes that run are a private copy.** The verified bytes, still in memory, are written to
   a per-user cache and the helper is executed from there, never from the npm install:
   - the cache is `<home>/.lamalibre/lamaste/tls-helper/`, where `<home>` comes from the password
     database (`os.userInfo().homedir`), never from `HOME`;
   - **the directories Lamaste owns** — `<home>/.lamalibre`, `<home>/.lamalibre/lamaste` and
     `tls-helper` — are created 0700 if missing. If one exists, is owned by the caller and carries a
     group or other write bit, it is `chmod`ed to drop those bits. That repairs what an older
     Lamaste left under umask 002: several `mkdir` calls on the agent side create directories
     under `~/.lamalibre` without a mode (for example `lamaste-agent setup`'s
     `~/.lamalibre/lamaste/bin`, and the local plugin host's directories), so a `recursive` call
     that created `~/.lamalibre` or `~/.lamalibre/lamaste` first left them `drwxrwxr-x`. Nothing
     in Lamaste needs group access to them. PR 5 also gives every such `mkdir` in core's agent
     subpath and the agent CLI an explicit mode;
   - **the rule for the chain**: `tls-helper` and every ancestor up to `/` must be writable by
     nobody but the caller's uid or root (owner is the uid or 0, no group or other write bit; a
     sticky directory such as `/tmp` does not count as writable). `tls-helper` itself, as its real
     path resolves, is held to more: it must be **owned by the caller's uid** (root's when the
     caller is root) and carry no group or other write bit at all, sticky or not — a link from
     `tls-helper` to a shared sticky directory would otherwise let another account hold the copy's
     name. A link there is followed, never repaired through. When the caller runs as root
     (`lamaste-server`, `create-lamaste-*` under sudo), every directory of the chain must be
     **owned by root**, the same rule `lamaste-priv` follows. Above `<home>/.lamalibre` nothing is repaired: a home that
     another account can write to is reported, not changed;
   - the copy is named by its digest (`<sha256 hex>`). It is written to a temporary name
     (`O_CREAT | O_EXCL | O_NOFOLLOW`, 0600), fsynced, `fchmod`ed to 0500 and renamed into place.
     Its mtime is the time it was written, and nothing touches it afterwards;
   - an existing copy is reused only when, opened `O_NOFOLLOW`, it is a regular file owned by the
     caller's uid with mode exactly 0500 and its bytes hash to the same digest; anything else is
     removed and written again;
   - **pruning is by age**: after a successful write, copies with another name whose mtime is more
     than 7 days old are removed. The current digest's copy is never pruned. A spawn that fails
     with `ENOENT` (another version's process pruned the copy in between) writes the copy again
     and retries once.

   **A cache that cannot be used is `absent:cache`, not a refusal.** That covers a home that does
   not exist or cannot be written (a system account with home `/nonexistent`, a read-only
   container), a chain that fails the rule (a home writable by another account), and a copy that
   cannot be written or removed. These are properties of the environment, not of the binary, so
   they take the same path as a missing package: the 5.0.0 transport, with a warning. The bytes of
   step 4 were never in doubt.

   The npm install itself is not held to an ownership rule. On Ubuntu, users have private groups
   and a umask of 002, so a user's own npm install is group-writable (_Review record_); requiring
   otherwise would refuse ordinary installs. Its bytes are trusted only after step 4, and only the
   copy is run.

6. **It answers as itself.** The copy is run as `lamaste-tls --version` (deadline 5 s, then
   SIGKILL). It must print exactly `lamaste-tls <protocol> <version>` (protocol `1`) and exit 0.
   The version must equal the expected one, and the protocol must be one the client speaks.
   Otherwise: `refused:protocol`. A copy the system will not execute (a `noexec` home: `EACCES`
   from `spawn`) is `absent:exec`, an environmental condition like `absent:cache`. `ENOEXEC` (the
   kernel does not recognise a binary that passed step 4) is `refused:protocol` — on Linux libuv's
   `execvp` hands such a file to `/bin/sh` instead, whose answer is not the version line: the same
   verdict.

**`refused:*` means the bytes or their package are wrong**: `refused:version`, `refused:digest`,
`refused:protocol`. Nothing else refuses. Every other reason the helper cannot be used is
`absent:*`.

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

**`absent:node`.** For the CLIs, `lamaste-agentd` and the provisioners, a Node older than
undici's floor (20.18.1) is one more `absent` reason, `node`: core's `engines` are `>=20.4.0`, so
it is reachable on Node 20.4 to 20.18.0. Such a call takes curl behind the probe with the same
warning, as for any `absent:*`; a refused helper is still refused first. (The SDKs' `engines` are
`>=20.18.1`, so they never meet it.)

There is one rule and no switch: a helper whose bytes or package are wrong (`refused:*`, which
is only `version`, `digest` or `protocol`) is a fault or tampering, and the call fails closed.
Anything about the environment that keeps the helper from running is `absent:*` and takes the
5.0.0 path. Nothing selects curl or Node's client while the helper is
refused, and no environment variable or flag changes that (an earlier draft had one for diagnosis;
it is dropped). `tls-check` is the diagnosis: it reports each transport's verdict without making a
certificate-presenting call. A test asserts that no code path reaches curl or Node TLS after a
`refused:*` verdict.

The fallback for `absent:*` is not silent:

- the CLIs and `lamaste-agentd` print one warning per process naming the reason and
  `tls-check`;
- the SDKs' dispatchers report the transport they chose (`dispatcher.lamasteTlsClient`:
  `'helper'` or `'node'`, with the `absent` reason), and accept `tlsClient: 'helper'` to require the
  helper (fail closed) or `'auto'` (the default, D3). `'helper'` is only ever chosen by the caller;
  no Lamaste package passes it on a caller's behalf;
- `TicketInstanceManager` builds its dispatcher itself, so its callers would see neither: it logs
  the choice once per `start()` through the logger the caller supplies (`info` on the helper; a
  `warn` with the `absent` reason and detail on Node's client) and exposes it as
  `tlsClientChoice` (`{ client, absent }`, `null` before a start).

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
   2 MiB (see _The frame limit_ below), with unknown keys refused:

   ```json
   {
     "v": 1,
     "connect": { "addresses": ["203.0.113.10"], "port": 9292 },
     "serverName": "203.0.113.10",
     "trust": { "anchors": ["MIID…(DER, base64)"], "pinSha256": "base64…" },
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
   - **`trust`** is the only trust there is. It holds exactly one source of anchors and an
     optional pin:
     - **`{ "anchors": [DER base64…] }`**: these certificates only. Node converts what callers
       give today, PEM strings or Buffers, one or many blocks each (the SDKs' `ca`, curl's
       `--cacert` file), into DER, one entry per certificate;
     - **`{ "system": { "files": [path…], "dirs": [path…] } }`**: the trust store curl uses for a
       panel at its domain today, **as the exact paths curl would read**. The helper has no
       default paths, reads no environment and asks no platform API: Node works the paths out
       and the helper reads exactly those, **before** Landlock is applied.
       - **Which paths.** curl's own defaults, as each platform's curl is built: Ubuntu's curl
         (OpenSSL) reads the bundle `/etc/ssl/certs/ca-certificates.crt` and the directory
         `/etc/ssl/certs`; macOS's `/usr/bin/curl` (LibreSSL) reads the bundle
         `/etc/ssl/cert.pem` and no directory. It does **not** read the keychain, so neither does
         the helper.
       - **The variables replace, they do not add.** `CURL_CA_BUNDLE`, else `SSL_CERT_FILE`,
         replaces the bundle; `SSL_CERT_DIR` replaces the directory and leaves the bundle as it
         is. That holds on Ubuntu and on macOS (both measured, _Review record_). Node reads the
         variables and passes the result.
       - **Files** are PEM bundles of `CERTIFICATE` and `TRUSTED CERTIFICATE` blocks, as OpenSSL
         reads them; anything between blocks is ignored. A file that cannot be read is `config`
         with reason `trust_file`, as curl fails on a bad `CURL_CA_BUNDLE`. **Directories** are
         read as OpenSSL's `CApath`: only entries named by subject hash (`[0-9a-f]{8}.N`), and a
         directory that does not exist is skipped, as OpenSSL skips it. Duplicates count once.
       - A store that yields no certificate at all is `config` with reason `trust_empty`. curl
         fails in that case too;
     - **`pinSha256`** (optional): an SPKI SHA-256, as the agents pin their panel today.

     **One verifier, for a domain and for an IP alike.** The server's certificate is admitted in
     one of two ways:
     1. **it is a self-signed anchor, byte for byte** (subject equals issuer). Then the helper
        builds no chain. This is how OpenSSL treats a self-signed certificate that is in its
        trust store, so it is what curl's `--cacert` and the SDKs' `ca` accept today. It is also
        necessary: the IP panel's certificate is self-signed by `create-lamaste` with OpenSSL's
        default extensions, so it is marked `CA:TRUE`, and webpki refuses a CA certificate as an
        end entity (`CaUsedAsEndEntity`). A certificate that is an anchor but **not** self-signed
        gets no such pass: OpenSSL builds no partial chain to it (Node's
        `allowPartialTrustChain` is off), so it must chain like any other;
     2. **otherwise, webpki builds a chain to an anchor** for `serverAuth`, as for any domain
        panel.

     On either path the server's own certificate must then pass what OpenSSL checks on an SSL
     server's leaf (`check_purpose_ssl_server` and the critical-extension check), so that neither
     path is wider than OpenSSL:
     - each only when its extension is present: extendedKeyUsage includes `serverAuth` (OpenSSL
       also takes the old SGC usages; the helper does not), nsCertType has its SSL-server bit,
       keyUsage has `digitalSignature`, `keyEncipherment` or `keyAgreement`; else `untrusted` /
       `purpose`;
     - no extension outside the set OpenSSL handles (`X509_supported_extension`, the same in 3.0
       and in master) is marked critical; else `untrusted` / `critical_extension`. webpki's own
       set lies within OpenSSL's, and webpki also refuses a critical extension it does not handle
       (a critical `certificatePolicies`, say): a narrowing, with the same code.

     Either way, the helper then checks the validity period, the name (a DNS name, or an IP
     literal against an `iPAddress` subjectAltName; a DNS name also against each of the subject's
     commonNames when the certificate has no `dNSName`, by Node's `checkServerIdentity` rule:
     a wildcard only in the leftmost of at least three labels, never in an IDN label), and the pin
     if one was given. It also checks the handshake signature against the certificate's key, with
     rustls's own `verify_tls12_signature` / `verify_tls13_signature`. Every check runs inside the
     verifier, before the client certificate is sent.

     Lamaste's own callers pass exactly what they pass to curl today:
     - for a panel at its IP, `anchors` = the stored panel certificate plus `pinSha256`, both
       always present;
     - for a panel at its domain, `system`, plus the pin where the agent has one.

     The SDKs map their `ca` to `anchors` unchanged. That includes the documented
     `ca: tls.rootCertificates`: 116 certificates, 125,444 bytes of DER on Node 22.

     **Checks and the code each failure gives**, in this order, with the failure frame's
     `reason` (below):

     | #   | Check                                                                        | Failure code | `reason`                                                                                                                                                                  |
     | --- | ---------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
     | 1   | The certificate parses                                                       | `tls`        | `bad_certificate`, `x509_v1`                                                                                                                                              |
     | 2   | When `pinSha256` is given: the SPKI SHA-256 equals it                        | `pin`        | —                                                                                                                                                                         |
     | 3   | It is a self-signed anchor byte for byte, or chains to one, for `serverAuth` | `untrusted`  | `self_signed`, `self_signed_in_chain`, `unknown_issuer`, `ca_as_end_entity`, `purpose`, `bad_signature`, `name_constraints`, `path_length`, `critical_extension`, `chain` |
     | 4   | It is inside its validity period                                             | `expired`    | `expired`, `not_yet_valid`                                                                                                                                                |
     | 5   | The name matches `serverName`                                                | `name`       | —                                                                                                                                                                         |
     | 6   | The handshake signature verifies under its key                               | `tls`        | `handshake_signature`                                                                                                                                                     |

     Trust comes before validity and validity before the name, because that is the order in which
     Node reports them: OpenSSL's chain verification gives `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`
     before `CERT_HAS_EXPIRED`, and Node runs `checkServerIdentity` only after it. webpki checks
     time while it builds the chain; when it reports a time error, the helper builds the chain
     again at the middle of the certificate's own validity period, so that an untrusted expired
     certificate is `untrusted`, not `expired`.

     The pin comes before trust on purpose. A panel certificate renewed with the same key differs
     from the stored one but carries the pinned key, so it fails check 3 with `untrusted`. That is
     the code `runWithPanelCurlTls` needs, because it then fetches the new certificate through the
     pin and retries once. Only a different key gives `pin`, whose remedy is
     `lamaste-agent panel reset-pin`. A test covers each row, including the renewed certificate
     with the same key and the retry it leads to.

   - **`identity.kind`** is one of:
     - `pem`: chain (at most 8 certificates, 64 KiB of PEM in all) and a PKCS#8, SEC1 or PKCS#1
       key (at most 16 KiB of PEM); the first certificate must carry the key's public half;
     - `p12`: base64 bytes (at most 128 KiB before encoding) and a password (at most 1024
       bytes); as OpenSSL's `PKCS12_parse`, the certificate presented is the first one whose
       public key is the key's, and the others follow it as the chain;
     - `keychain`: macOS only, an identity label (at most 256 bytes), signed through
       `SecKeyCreateSignature`, so a non-extractable key stays in the keychain. The label is the
       name the P12 carried when it was imported (`security import`; Lamaste's own callers'),
       which macOS stores on the private key, and it is matched exactly. The keychain applies no
       label filter to an identity query, and an identity's attributes are its certificate's
       (labelled with its subject), so the helper finds the key by label and the identity by its
       certificate's public-key hash, which equals the key's application label. Exactly one
       identity must match: two or more (a label on keys of different certificates, or one key
       with several certificates, such as an old one kept beside its renewal) are refused rather
       than one picked; so is the same identity imported into two keychains of the search list,
       an accepted side effect. As on the PEM and P12 paths, the certificate's public key must be
       the private key's;
     - `none`: for a certificate-free fetch.

     A failure here is `identity`, with reason `bad_certificate`, `bad_key`, `key_mismatch`,
     `no_key`, `p12_password`, `p12_decrypt`, `p12_unsupported`, `p12_malformed`,
     `p12_iterations`, `keychain_not_found`, `keychain_ambiguous` or (outside macOS)
     `keychain_unsupported`.

   **The frame limit** is **2 MiB (2,097,152 bytes)**, and it holds every field at its cap:

   | Field                                                                                         | Cap                                                        | Bytes in the frame, at most |
   | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------: |
   | `trust.anchors`                                                                               | ≤ 1024 certificates, ≤ 16 KiB DER each, ≤ 1 MiB DER in all |          1,398,104 (base64) |
   | `identity`: `p12` (128 KiB, base64) or `pem` (64 KiB chain + 16 KiB key), whichever is larger | —                                                          |                     174,764 |
   | `trust.system` paths (≤ 16, ≤ 4 KiB each), names, addresses, pin, keys, JSON syntax           | —                                                          |                     131,072 |
   | **Sum**                                                                                       |                                                            |               **1,703,940** |

   That leaves 393,212 bytes of the 2 MiB unused. **Every cap is measured on the frame as sent**,
   that is on the JSON-escaped value, so a path full of characters JSON must escape reaches its
   cap sooner rather than growing the frame past the table. A unit test builds that largest frame,
   and one byte past any cap is `config`. The documented SDK call with `ca: tls.rootCertificates` sends
   about 168 KB of anchors on Node 22. The system trust store itself is never sent; the helper
   loads it.

2. **Helper → Node:** a 4-byte length (at most 4 KiB) and one status frame, with unknown keys
   refused by Node:
   - `{"v":1,"ok":true,"protocol":"TLSv1.3","alpn":"http/1.1"}`; or
   - `{"v":1,"ok":false,"code":…,"reason":…}`, where `code` is one of `untrusted`, `pin`, `name`,
     `expired`, `connect`, `timeout`, `identity`, `config` or `tls`. `connect` also carries
     `errno`, the system error name (`ECONNREFUSED`, `EHOSTUNREACH`, …) of the last address
     tried.
   - **`reason`** is optional and refines `code` where the codes alone are too coarse to give
     Node's `err.code` (Node tells `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN` and
     `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` apart; all three are `untrusted`). Its values are listed
     with the checks and identities above; for `tls` also `protocol_version`,
     `handshake_failure`, `alert`, `handshake`, `closed` and `io`; for `config` also
     `trust_file` and `trust_empty`. The set is frozen with version 1: a new value is a new
     protocol version, and Node refuses a value it does not know as it refuses an unknown key.

   `ok` is sent only after the handshake has completed. On failure the helper exits. Nothing was
   sent with the client identity unless the server had already been verified.

3. **After `ok`**, plaintext flows both ways: stdin → TLS, TLS → stdout. EOF on stdin sends
   `close_notify`. Truncation follows RFC 8446 §6.1. While the helper has not yet sent its own
   `close_notify`, a TCP close without the peer's `close_notify` is truncation: the helper exits 3.
   Its `close_notify` counts as sent once stdin has reached EOF and every byte rustls queued, the
   `close_notify` included, has been handed to the socket; a peer that resets the connection
   before then leaves it truncated. Once it is sent, the peer may simply close the connection,
   and the helper exits 0 whether or not a `close_notify` came back. A peer `close_notify` exits 0
   too. Any other TLS error after `ok` makes it exit 4.

- **stderr** carries at most one short line of fixed diagnostic codes, and never frame contents,
  certificate bytes or key material. Node reads at most 1 KiB of it and accepts only
  `[a-z_]{1,32}`. The one code today is `landlock_unavailable` (Linux, a kernel without
  Landlock).
- **Verbs.** `lamaste-tls --version` prints `lamaste-tls <protocol> <version>`; `connect` is the
  above; `sandbox` hardens itself as `connect` would and prints `sandbox full|partial|none|unsupported`,
  so that `tls-check` can report how much Landlock the kernel enforces (`full` from Linux 7.1,
  `partial` before; see _Attack surface_). Anything else exits 64.
- **The frame is read straight from fd 0**, not through Rust's buffered stdin, which would keep
  part of it (secrets included) in a static buffer for the life of the process and take bytes the
  caller sends right after the frame, which belong to the plaintext stream.
- **Protocol versions:** with any identity other than `none`, **TLS 1.3 only**: in TLS 1.2 the
  client Certificate travels unencrypted, and the 5.0.0 SDKs already refuse 1.2. Every panel
  vhost Lamaste writes offers TLS 1.3. With `identity: none`, TLS 1.2 (ECDHE AEAD suites only) and
  1.3. No renegotiation. No resumption across processes. No 0-RTT.

**P12 is parsed in the helper.** Node has no P12 parser, and adding one to the SDKs would be their
first dependency besides undici.

**What it must accept is what callers can pass today.** The SDKs pass any `p12Path` to Node as
`pfx`, so the reference is Node's own OpenSSL with its default provider. There is no single
reference: the SDKs' `engines` admit Node 20 (OpenSSL 3.0), which has no PBMAC1, and the newest
Node accepts it. **The rule is the union of what any supported Node accepts**, so no P12 that works
on some supported Node stops working on any. Measured on Node 20.20, 22.23, 24.24 and 26.12 (one
fixture per scheme, _Review record_), the union is:

- PBES1 `pbeWithSHAAnd3-KeyTripleDES-CBC` and `pbeWithSHAAnd2-KeyTripleDES-CBC`;
- PBES2 with PBKDF2 (any PRF below) and AES-128/192/256, Camellia-128/192/256, ARIA-128/192/256
  and SM4, each in ECB, CBC, CFB, OFB (and CTR for Camellia, ARIA and SM4), or DES-EDE3-CBC.
  OpenSSL writes CFB1 and CFB8 under the CFB128 identifier, so they are CFB128 here too;
- the classic PKCS#12 MAC with MD5, SHA-1, SHA-224/256/384/512, SHA-512/224, SHA-512/256,
  SHA3-224/256/384/512, RIPEMD-160, SM3, BLAKE2b-512 or BLAKE2s-256;
- PBMAC1 (PBKDF2, any PRF above) and no MAC at all (`-nomac`). Node 20 refuses both; Node 22 and
  later accept them, so they are in the union.

Every supported Node refuses RC2 (`Unsupported PKCS12 PFX data`, OpenSSL 3's legacy provider),
RC4, single DES and Blowfish. That covers OpenSSL 1.1's default export (certificates under RC2-40)
and older macOS keychain exports, so a caller cannot use those with the SDKs today, and the helper
answers `identity` for them too. **Passwords** are taken as OpenSSL takes them: the PKCS#12 key
derivation gets the password as BMPString (UTF-16BE and two zero bytes), PBKDF2 and PBMAC1 its
UTF-8 bytes, and an empty password is tried first as no password, then as the empty string, as
`PKCS12_parse` does. **Iteration counts** (key derivation and MAC) are capped at 10,000,000;
above it the file is `identity` / `p12_iterations`. That is an accepted narrowing of the union:
OpenSSL and Node have no cap, but one file with a count near 2³² would hold the helper for hours,
until Node's deadline ended it. OpenSSL writes 2048, and PBMAC1 files carry 10,000 or so.
Lamaste's own producers all write `PBE-SHA1-3DES` with an SHA-1 MAC:

- `lamaste-agent`'s `cert-store.js`;
- core `server/mtls.ts`;
- `create-lamaste`'s `tasks/mtls.js`;
- `create-lamaste-admin`.

So they sit inside the set.

**The test is differential.** `tests/fixtures/p12/` holds 84 P12s that OpenSSL 4.1 writes
(`generate.sh`): every scheme, cipher mode and MAC digest above, `-nomac`, `-pbmac1_pbkdf2`, RC2,
RC4, DES, Blowfish, `-legacy`, empty and non-ASCII passwords, EC and RSA keys. `manifest.json`
records, for each, every supported Node's verdict (`tls.createSecureContext({ pfx })`) and the
union. CI checks each Node 20, 22, 24 and 26 still gives its recorded verdicts
(`node-verdicts.cjs check`), so a change in a Node's accepted set fails CI rather than a caller;
`cargo test` and the Node test check the helper accepts exactly the union, and that a wrong
password is `p12_password`. On the macOS runners, a P12 `security export` writes is checked
against the running Node the same way. What `openssl pkcs12 -export` cannot write is built by hand
in `test/p12-structure.test.js` and checked against the running Node: PBES2 with each PRF (SHA-1,
SHA-2, SHA-512/224 and /256, SHA-3, MD5, SM3), certificates before the key, the chain in reverse,
and several keys (the first counts, as in `PKCS12_parse`).

It is a minimal parser in the crate, not a P12 crate: the existing ones (`p12`, `p12-keystore`)
have few maintainers and parse more than Lamaste needs, and root runs this code on the admin's
secret. It reads DER/BER with its own bounded reader (32 levels, lengths of at most 4 bytes,
indefinite lengths and constructed strings as OpenSSL reads them) and uses RustCrypto only for
the primitives: the block ciphers (`aes`, `camellia`, `aria`, `sm4`, `des`), the digests and
`hmac`/`pbkdf2`. The cipher modes and their padding check are a few dozen lines in the crate,
tested against NIST SP 800-38A; the PKCS#12 key derivation (RFC 7292, Appendix B) is tested against
OpenSSL's own `kdf PKCS12KDF`. Every structure is length-checked before it is read, and at most 256
bags are read. `cargo fuzz` targets (the frame, P12, the certificate reader, PEM) run for a bounded
time in CI. The helper builds with an exact stable pinned in its `rust-toolchain.toml`. cargo-fuzz
needs a nightly compiler: the fuzz job uses a nightly pinned by date in its own `rust-toolchain.toml`
under `fuzz/`, with its own lockfile, so the `--locked` stable build of the helper is unaffected.
cargo-fuzz itself is installed at a pinned version, and since it has no `--locked`, the job checks
the fuzz lockfile is current before the run (`cargo metadata --locked`) and unchanged after it.

**Mapping to today's errors.**

- **The CLIs.** `untrusted` replaces curl's exit 60, so `runWithPanelCurlTls`'s "re-issued with
  the same key" path still fetches the certificate through the pin and retries once. `pin` maps to
  `PanelCertificateError`, naming `lamaste-agent panel reset-pin`. `connect` and `timeout` map to
  the network errors callers already report.
- **The SDKs.** An error from the helper path carries the same `code` that Node's TLS client
  gives for the same condition, so a caller that matches on `err.code` sees no change. The table
  from helper failure to Node code is not written by hand. PR 4 derives it and keeps it with a
  differential test: each failing case of the behavioural test (unknown issuer, a self-signed
  certificate that is not an anchor, a wrong name, an expired certificate, a refused or timed-out
  connection, a P12 with a wrong password, a protocol failure) is run through Node's client and
  through the helper, and the codes must match. The connector reports `connect` with the system's
  `errno` and `timeout` as undici's own connect timeout. The helper's own code is kept as
  `err.lamasteTlsCode`. `pin` cannot occur, because the SDKs pass no pin.

  What the test found (`packages/tls/client/test/node-errors.test.js`, on Node 20, 22, 24 and 26 in
  CI's `tls-helper` job, on every platform it builds): every
  case gives Node's code on the helper path — `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`,
  `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `INVALID_PURPOSE`,
  `ERR_TLS_CERT_ALTNAME_INVALID`, `CERT_HAS_EXPIRED`, `CERT_NOT_YET_VALID`, the `errno`
  (`ECONNREFUSED`), `UND_ERR_CONNECT_TIMEOUT`, `ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION`, `ECONNRESET`
  (closed before the handshake) and `ERR_OSSL_X509_KEY_VALUES_MISMATCH` — and a P12 with a wrong
  password or that is not one carries no `code` on either, as Node's does not. One divergence
  remains, which protocol version 1 cannot resolve: for an issuer the anchors do not hold, Node
  says `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` when the server sends its chain (every panel at its
  domain) and `UNABLE_TO_VERIFY_LEAF_SIGNATURE` when it sends its certificate alone; the helper
  reports `unknown_issuer` for both, and the first is given. A failure the table does not list
  (`config`, the process-boundary codes, conditions Node's client never reports) keeps
  `ERR_LAMASTE_TLS`; `lamasteTlsCode` says which.

### Failures at the process boundary

Each of these has a defined outcome and a test in PR 3:

| Failure                                                                                                                                                                                                        | Outcome                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No status frame within `timeoutsMs.connect + timeoutsMs.handshake + 2 s`. `connect` is the budget for all addresses together: the helper stops trying further addresses when it is spent and answers `timeout` | Node sends SIGKILL; the connection fails `helper_timeout`                                                                                                                                                                  |
| EOF before a whole status frame, or the helper exits before `ok`                                                                                                                                               | `helper_exit`, with the exit code or signal                                                                                                                                                                                |
| Status frame over 4 KiB, not JSON, unknown keys, unknown `code`                                                                                                                                                | Node sends SIGKILL; `helper_protocol`                                                                                                                                                                                      |
| stdout ends after `ok`                                                                                                                                                                                         | Node holds the stream's end until the child exits. Exit 0: the stream ends. Anything else: it is destroyed `truncated`                                                                                                     |
| stdin write fails (`EPIPE`)                                                                                                                                                                                    | The stream is destroyed with the child's exit status                                                                                                                                                                       |
| Idle connection                                                                                                                                                                                                | Node's caller closes it (undici's `keepAliveTimeout`, `runRequest`'s deadline); destroying the stream kills the child                                                                                                      |
| The Node process dies                                                                                                                                                                                          | The pipes close. The helper sees EOF on stdin and exits. On Linux it also sets `PR_SET_PDEATHSIG` (SIGKILL), re-checking its parent after setting it; on macOS it watches the parent with kqueue `EVFILT_PROC`/`NOTE_EXIT` |
| More stderr than 1 KiB                                                                                                                                                                                         | The rest is read and discarded                                                                                                                                                                                             |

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
  curl calls. It uses undici through the connector, so the CLIs keep one HTTP stack. A deadline
  for the whole request (60 s by default) and a cap on the response body (16 MiB by default).
- `locateTlsHelper()`: the verdict of _How a client selects the helper_ —
  `{ status: 'verified', path, digest, version, protocol, platform, installPath }`, or
  `{ status: 'absent' | 'refused', reason, detail }`. Callers choose their transport from it;
  `connectThroughHelper` uses it unless given a verified helper.

Every failure is a `TlsHelperError`: `code` is `'ERR_LAMASTE_TLS'`, `lamasteTlsCode` the helper's
status code (`untrusted`, `pin`, …), a process-boundary code (`helper_timeout`, `helper_exit`,
`helper_protocol`, `truncated`) or `absent` / `refused`; `reason`, `errno`, `exitCode`, `signal`
and (for `absent` / `refused`) the verdict as `helper` carry the rest. `code` stays
`'ERR_LAMASTE_TLS'` for every caller but the SDKs: their dispatchers (step 4) connect through
`nodeCompatibleConnector`, which gives each failure the `code` Node's own client gives for it
(`withNodeErrorCode`, `NODE_ERROR_CODES`; _Mapping to today's errors_). `chooseTlsClient(mode)` is
their choice of client (_Which transport a call uses_). Both live in the package so the two SDKs
share one table and one rule.

## Attack surface

- **New code that root runs.** `lamaste-server` runs the helper with the admin identity, from a
  root-owned copy (step 5). The helper reads no environment and no arguments beyond its fixed verb.
  It reads files only to load the trust files and directories `trust.system` names, before
  Landlock is applied, and the macOS keychain, through Security.framework, for `keychain`
  identities only.
- **Inputs it parses:**
  - the config frame (bounded, strict schema);
  - PEM;
  - P12, restricted to the algorithms listed above;
  - the PEM bundles and certificate directories `trust.system` names;
  - the server's certificates (rustls with webpki, the stack the desktop already ships, or a
    byte comparison with an anchor);
  - TLS records.

  It parses no HTTP and no DNS.

- **Secrets:** the key and P12 password cross one pipe once. In the helper they are held only for
  the life of the connection, in buffers that are zeroized on drop and sized once, so that no
  reallocation leaves a copy:
  - the frame, read straight from fd 0;
  - the identity's strings, kept as raw JSON borrowed from the frame and unescaped by the helper
    into such buffers (serde would buffer a tagged enum, secrets included, in its own copies, and
    serde_json unescapes into a scratch buffer of its own);
  - the PEM key's base64 and DER, the P12 password forms, the PKCS#12 key derivation's
    intermediates and the decrypted P12. The key reaches ring borrowed from those buffers.

  What ring and Security.framework keep inside their own key objects is theirs. Secrets never
  reach argv, the environment, logs or files. The Node side holds them as it does today
  (_Why a helper_).

- **Process hardening, Linux:**
  - `PR_SET_DUMPABLE 0` and `RLIMIT_CORE 0`, so no core file and no same-uid ptrace;
  - `PR_SET_NO_NEW_PRIVS`;
  - `PR_SET_PDEATHSIG`, then the parent re-checked: a changed parent (it died before the signal
    was armed) ends the helper. A parent that is PID 1 is not taken as dead: the caller may be a
    container's init, as with `docker run … node app.js`;
  - once the config is read and the trust store and identity loaded, a Landlock ruleset that
    handles the rights the helper's confinement rests on and grants none but one connect:
    - every filesystem right, including `ResolveUnix` (ABI 9), without which a confined helper,
      root's included, could still connect to a pathname socket such as systemd's;
    - TCP bind and connect, granting only a connect to the frame's port;
    - the signal and abstract UNIX socket scopes.

    UDP (ABI 10) is not handled: the helper may already connect over TCP to its port on any
    address, so denying UDP would confine nothing more. It is best effort: each right is enforced
    where the kernel's Landlock ABI has it (filesystem from 5.13, network from 6.7, scoping from
    6.12, `ResolveUnix` from 7.1). `lamaste-tls sandbox` reports `full` when the kernel enforces
    them all (ABI 9, Linux 7.1), `partial` when it enforces some, `none` without Landlock, and
    `tls-check` shows it. GitHub's Ubuntu runners, 24.04 and 26.04 alike, run 7.0 kernels (ABI
    8): `partial`, every right but `ResolveUnix`. CI reads the kernel's ABI itself and fails
    unless `sandbox` reports what that ABI implies.

  **macOS:** `RLIMIT_CORE 0`, and the parent watched with kqueue (`NOTE_EXIT`), registered and
  then re-checked as on Linux; PID 1 (launchd) is a parent like any other.

- **Local reachability:** stdio only. There is no listening socket, so no other local user can
  borrow the identity. (A loopback proxy was rejected for exactly this reason.)
- **Network:** one outbound TCP connection, to one of the frame's IP literals. It follows no
  redirects, because HTTP is in Node.
- **Supply chain:**
  - the crate's dependencies: rustls and ring, rustls-webpki, the RustCrypto primitives listed
    for P12, `serde`/`serde_json`, `base64`, `zeroize`, `libc`, plus `security-framework` on
    macOS and `landlock` on Linux;
  - `Cargo.lock` committed, builds `--locked`, with the exact stable `rust-toolchain.toml` names;
  - the CI jobs that build and check the helper use actions pinned by commit SHA;
  - `cargo deny` in CI (`deny.toml`): RustSec advisories, unmaintained and yanked crates
    included (the database `cargo audit` reads, so no second tool), licences, crates.io as the
    only source, and no OpenSSL, native-tls or aws-lc in the tree;
  - release binaries come only from the tag's CI, with GitHub artifact attestations on each
    binary, verified again before they are packed;
  - the same `@lamalibre` trust as the packages that load it.
- **Failure is refusal.** No error path falls back to a weaker transport (see the table above).

## Tests on all four platforms in CI

A new CI job, `tls-helper`, runs on five runners:

| Target                       | Runner                            |
| ---------------------------- | --------------------------------- |
| `aarch64-apple-darwin`       | `macos-latest`                    |
| `x86_64-apple-darwin`        | `macos-15-intel`                  |
| `aarch64-unknown-linux-musl` | `ubuntu-24.04-arm`                |
| `x86_64-unknown-linux-musl`  | `ubuntu-24.04` and `ubuntu-26.04` |

On each, the job builds the helper natively (static musl on Linux), clippy with `-D warnings`,
and runs:

1. **`cargo test`**: frame bounds (including a frame with every field at its cap, measured
   escaped) and unknown keys; host names in `connect.addresses` refused; the verifier's table of
   checks, row by row (`tests/verifier.rs`), including a renewed certificate with the pinned key
   (`untrusted`, not `pin`), an anchor that is itself the server certificate with `CA:TRUE`, a
   non-self-signed anchor that does not pass, the leaf's purpose (EKU, keyUsage, nsCertType) and
   critical extensions on both paths, every commonName, the handshake signature (row 6, TLS 1.2
   and 1.3) and the order between rows; the identity's fields per kind and the secrets'
   unescaping; the iteration cap; the cipher, digest and KDF vectors; and the P12 fixtures. `cargo deny` and a bounded `cargo fuzz`
   run of each parser (Linux x64 only, its own pinned nightly) run in a job of their own.
2. **The behavioural test** (Node, `packages/tls/helper/test/handshake.test.js`, run against the
   built binary). It reuses the probe's listener (core `curl-probe.ts` `LISTENER` and
   `readProbeTrace`). A Node TLS listener with `requestCert` and OpenSSL's protocol trace counts
   any non-empty client `certificate_list`. Each case runs 20 times. The listener must record
   **no** client certificate when:
   - its CA is unknown to the helper (TLS 1.3);
   - its CA is known but its key fails `pinSha256` (TLS 1.3);
   - its name fails `serverName` (TLS 1.3);
   - its certificate has expired (TLS 1.3);
   - it is an IP listener whose certificate is neither an anchor nor chains to one, or whose key
     fails the pin;
   - it offers **TLS 1.2 only** (the helper must refuse with `tls` before any certificate).

   **Control runs**, where the helper trusts the listener, must record the certificate, or the test
   fails as `probe_failed`. That proves the listener could have seen it. There are two: a domain
   listener with a CA chain, and an **installer-shaped IP listener**: a certificate made exactly as
   `create-lamaste` makes it (`openssl req -x509 … -addext subjectAltName=IP:<ip>`, so `CA:TRUE`),
   connected to by IP with that certificate as the only anchor and its `pinSha256`.

   With it, `test/stdio.test.js` covers the stdio contract against the built binary (each frame
   refusal and a frame body cut short, `connect` with its `errno`, `timeout`, addresses in order,
   the plaintext relay and bytes sent right after the frame, a peer `close_notify` exiting 0, a
   bare TCP close exiting 3, and the helper's own `close_notify` followed by the peer's bare TCP
   close exiting 0), `test/trust.test.js` the
   `system` source (bundles, hashed directories, `trust_file`, `trust_empty`, and that
   `SSL_CERT_FILE` in the helper's environment changes nothing), `test/p12.test.js` the union
   over every fixture, and `test/p12-structure.test.js` the hand-built P12s, `test/explicit-curve.test.js` chains with explicit EC parameters (refused, nothing presented, as Node refuses them). The tests make their
   certificates with OpenSSL 3 or later (`LAMASTE_TLS_TEST_OPENSSL`, Homebrew's on the macOS
   runners) and refuse to run with anything older: on a root made with `req -x509 -addext
basicConstraints=…`, OpenSSL 1.1.1 (the macOS Intel runner's PATH openssl) writes the extension
   twice, and LibreSSL writes EC keys with explicit curve parameters. Helper and Node both refuse
   each, so with them the cases would test that instead of what they name. Each test closes what
   it opened (servers, connections, the listener) whatever its outcome, and the step has a
   per-test timeout, so a failure fails the job rather than holding it.

3. **Integration** (from step 3 of _Delivery_ on):
   - an undici `Agent` with `helperConnector` makes HTTP/1.1 requests, keep-alive and a streamed
     upload to a listener that checks the client certificate, on the lowest and highest undici
     versions of the SDKs' range;
   - a named target (`localhost`, resolved by Node) with Landlock applied, on both Linux runners;
   - the SDKs' dispatchers with the helper installed, absent (`'auto'` and `'helper'`) and refused,
     each called as the SDKs document it: `ca: tls.rootCertificates` for a panel at its domain,
     and `ca` = the panel's own certificate for a panel at its IP;
   - the P12 matrix: each fixture through the SDKs' dispatcher on the helper and on Node's client,
     on the oldest and newest Node of the `engines` range; the helper accepts exactly what Node
     accepts;
   - the error codes: each failing case through both clients, the same `err.code`;
   - a domain panel whose CA is in `SSL_CERT_FILE` only, through `runRequest` (Linux);
   - `runRequest` against a stand-in panel;
   - the process-boundary failures above, each with a stand-in helper that misbehaves in that way.
4. **Selection and integrity:**
   - each refusal: a wrong digest, a symlink, a version mismatch, a wrong `--version` answer, a
     `--version` that hangs, a binary the kernel does not recognise;
   - each `absent:*` cause, each of which must take the 5.0.0 path: no package, a Yarn PnP `.zip`
     path, a home that does not exist, a read-only home, a home writable by another account, a
     `noexec` home (Linux);
   - the repairs, which must end in a working helper: an existing `~/.lamalibre/lamaste` at 0775
     (as an older `lamaste-agent setup` left it under umask 002), a tampered or wrongly owned copy,
     and a copy pruned between verification and spawn (`ENOENT`, written again);
   - an npm install **made under umask 002**, which must be accepted.

   On Linux, the root rule runs under `sudo` (`test/root/root.test.js`, with a copy owned by
   another account and a `noexec` home on a tmpfs mounted for the test); the file fails when it
   is not run as root on Linux, so it can never pass empty.

5. **macOS keychain (both macOS runners, `test/keychain.test.js`):** a temporary keychain added to
   the runner's search list, with an identity imported `-x`. A `keychain` identity completes the
   handshake and the server sees its certificate. A longer label, a prefix of it and the
   certificate's subject are each `identity` / `keychain_not_found`; two identities under one
   label, and one key with a second certificate, are each `identity` / `keychain_ambiguous`. It
   changes the user's keychain search list for its run, so it runs only
   where `LAMASTE_TLS_KEYCHAIN_TEST=1` is set, as CI sets it on its disposable runners.

The **release workflow** runs tests 2 and 4 again on each platform against the exact binary it
publishes, before upload.

Ubuntu 24.04 and 26.04 both run the Linux x64 musl binary, because the curl matrix already covers
both and the helper must not depend on the system's libraries. If a macOS job is cancelled because
no hosted runner was available, it is re-run, not skipped.

## Release workflow

`release.yml` builds, tests and attests the helper in four jobs before the pack, so that no job
holding an OIDC token runs a package or the repository's tests, and the bytes attested are the
bytes built:

1. **`tls-helper-build`** (matrix, the four targets above; `contents: read`, cargo only, no npm):
   build `--locked --release` with a stripped binary and `--remap-path-prefix` (the workspace,
   `~/.cargo`, `~/.rustup`), at the tag's version. It checks `--version`, that no path of the
   runner is left in the binary, and on Linux that it is static, and uploads the binary with its
   SHA-256 beside it.
2. **`tls-helper-digests`** (one job, right after the build, before anything installs a package):
   checks each binary against its leg's SHA-256 (`tls-helper-digests.mjs`) and makes the four one
   job output, `digests`. A matrix job's outputs hold one value per name for the whole matrix, so
   the legs report through their artifacts; every later job checks against `digests`, and none can
   change it.
3. **`tls-helper-test`** (matrix; `contents: read`, no OIDC token): downloads the binary, checks
   it against `digests`, installs with `npm ci --ignore-scripts`, and runs the helper's behaviour
   (test 2), the client's suite (tests 3 and 4), and on Linux the root cases under `sudo`.
4. **`tls-helper-attest`** (after the tests; `id-token: write` and `attestations: write` only, no
   checkout, no npm): downloads the four binaries, checks each against `digests`, and attests
   provenance (`actions/attest-build-provenance`).

Every action in `release.yml` and `feria.yml` is pinned by commit SHA, and the tag's version
reaches shell steps only through `env:`.

The **`pack`** job (`contents: read`) then places the four binaries in
`packages/tls/platforms/*/bin/` (mode 0755), runs `npm ci` and the build, writes
`packages/tls/client/digests.json` from those files (in a checkout, `digests.json` and the platform
`bin/` directories are git-ignored), packs the release (`pack-release.mjs`; the platform packages
as folders, since they are not workspaces), and uploads the tarballs and `release-manifest.json`.
`npm ci` runs install scripts, which the build needs, so what this job checks — its
`digests.json` against the packed binaries, each platform package carrying its one binary — catches
mistakes, not tampering: a dependency's install script could change the scripts or the files.

The boundary is the **`release`** job (`contents: write`, `attestations: read`). It checks out the
tag and installs nothing; it runs no package's code, only `verify-release.mjs` (Node built-ins):

1. Each of the four binaries must match `digests` and pass `gh attestation verify` against this
   repository, this workflow and this tag, with `--deny-self-hosted-runners`.
2. The packed release must hold `release-manifest.json` and exactly the tarballs it lists; the
   manifest is of the tag's version, lists exactly the tag's release packages in publish order,
   and every tarball matches its integrity and names its package at that version.
3. The client's packed `digests.json` lists exactly `digests`, and each platform tarball's `bin/`
   holds `lamaste-tls` alone, executable, with its digest from `digests`.

Only this job creates the GitHub Release, and `feria.yml` publishes only the Release's assets, so
both carry helper binaries that are the ones built and attested. What it does not establish is
that any JavaScript was built from the tag's sources — and that includes `@lamalibre/lamaste-tls`'s
own: its `dist/` (`locate.js`, which checks the binary, among it) comes from the pack job, like
every other package, as before this design. Of `@lamalibre/lamaste-tls` only `digests.json` and the
platform packages' binaries are verified here.

Pull-request CI exercises these paths before any tag. `ci.yml`'s `release-path` job runs
actionlint (a pinned release, checksum verified) on `release.yml` and `feria.yml`, then places
stand-in binaries as the pack job places the built ones, runs `digests.mjs write --require-all`
and `pack-release.mjs`, runs `verify-release.mjs` against the stand-ins' digests and checks the
publish order, and checks that a release whose binary and `digests.json` were swapped after the
build is refused. The `digests-path-*` jobs run the build-matrix-to-`digests` path on stand-ins:
four legs upload, one job collects with the same script, and a third asserts that all four values
reach `needs.*.outputs` and match the artifacts.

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

The work ships in a **minor** release, 5.1.0, without a `BREAKING-CHANGE` footer. That rests on
what changes for a caller who opts into nothing, which is all of the following:

- **Which code makes the TLS connection.** When the helper is installed and usable, a
  certificate-presenting call goes through it instead of curl (the CLIs) or Node's client (the
  SDKs). There is one child process per pooled connection, visible in `ps`.
- **What it accepts is unchanged**, with the exceptions listed next. The same anchors (the SDKs'
  `ca` as given; the system store, `CURL_CA_BUNDLE`, `SSL_CERT_FILE` and `SSL_CERT_DIR` as curl
  reads them; the stored panel certificate), the same pins, the same P12 algorithms as Node, and
  certificate checks that `--cacert` and `ca` already pass. Each is a test (above). The round-3
  review asked for three possible exceptions to be listed if any remained after the fixes:
  - **Exact match (low 1): none remains.** Only a self-signed anchor is matched byte for byte, and
    on that path, as on the chain path, the leaf meets OpenSSL's SSL-server purpose (EKU,
    nsCertType, keyUsage) and critical-extension rules, which is what OpenSSL does.
  - **P12 (medium 2): one, a widening.** The helper accepts the union of every supported Node,
    so on **Node 20** it accepts a P12 with PBMAC1 or with no MAC, which Node 20's own client
    refuses. Nothing that worked stops working.
  - **Spawn errors (low 4): not an acceptance change.** `EPERM`, `EAGAIN` and `ENOMEM` at spawn
    are `absent:exec` (step 3 of _Delivery_), which is 5.0.0's path.
  - **One narrowing found while implementing:** a server certificate that is a CA (`CA:TRUE`),
    not self-signed, and issued by an anchor. OpenSSL accepts it as a leaf; webpki refuses it
    (`untrusted` / `ca_as_end_entity`). No Lamaste panel has such a certificate (the IP panel's is
    self-signed, domain panels have Let's Encrypt's), so only an SDK caller whose own CA issues
    CA certificates to servers would see it.
  - **An X.509 v1 server certificate** (`tls` / `x509_v1`), decided in review. Node accepts a
    self-signed v1 anchor as the server's certificate, and a v1 leaf under a v1 root; webpki reads
    v3 only, and accepting v1 would take a certificate path of the crate's own for a deprecated
    format. Lamaste's panels are v3. A v1 root that issues a v3 server certificate is no
    narrowing: it passes. `tests/verifier.rs` covers the three.
  - **A P12 iteration count above 10,000,000** (`identity` / `p12_iterations`), decided in the
    fourth review.
  - **Found in implementation and accepted in review:** the old SGC usages in place of
    `serverAuth` (`untrusted` / `purpose`), and a critical extension OpenSSL handles but webpki
    does not (`untrusted` / `critical_extension`).
  - **Found in implementation and accepted in review: an EC identity key with explicit curve
    parameters** (as LibreSSL 3.3, macOS's `/usr/bin/openssl`, writes it from `-newkey ec`) is
    `identity` / `bad_key`: ring signs only with named curves. Node loads such a key, but RFC 5480
    requires named curves in PKIX, and no Lamaste producer writes the form. Explicit parameters in
    the anchor or the server certificate are no narrowing: the helper refuses such a chain before
    presenting its certificate (an anchor `untrusted` / `bad_signature`, a server key at the
    handshake signature), and Node's own client refuses it too. CI proves the latter on Node 20,
    22, 24 and 26 (`tests/fixtures/explicit-curve.cjs check`, beside the P12 verdicts), and
    `test/explicit-curve.test.js` and `tests/verifier.rs` pin the helper's side.
- **What its errors look like is unchanged** for the SDKs (the same `err.code`, plus
  `lamasteTlsCode`, but for the one divergence under _Mapping to today's errors_), and for the CLIs
  (the same exit paths and messages).
- **The SDKs' `engines` are now `>=20.18.1`** (they were `>=20.0.0`). That is undici `^7.8.0`'s own
  floor, which the SDKs already depended on, so the effective floor is unchanged: no Node that ran
  them before is excluded.
- **TLS 1.3 only with a client certificate.** The SDKs already refuse TLS 1.2, so for them nothing
  changes. The CLIs, through curl, could reach a TLS 1.2-only endpoint. Every endpoint they present
  a certificate to is a panel vhost Lamaste writes, and all of those offer TLS 1.3.
- **A missing or unusable helper** (`absent:*`: no package, platform, cache, exec) gives exactly
  5.0.0's behaviour. So does `absent:node` for core's callers: core's `engines` stay `>=20.4.0`,
  and on Node 20.4 to 20.18.0 (below undici's floor) the CLIs and `lamaste-agentd` take curl
  behind the probe, as 5.0.0 did, with the warning. The CLIs add one warning line on stderr. The SDKs' dispatchers set
  `dispatcher.lamasteTlsClient` and write nothing; `TicketInstanceManager` logs one warning through
  the caller's logger.
- **A new refusal, and the only one:** `refused:*`, when the helper's own bytes or package do not
  match this release. Its digest is wrong, its version is wrong, or it will not answer its version.
  That is a damaged or tampered install of a Lamaste package, the class of fault 5.0.0 already
  refuses rather than runs (its curl probe). `tls-check` names it, and reinstalling fixes it.
- **`lamaste-agentd`'s forwarded routes answer as the panel did.** Its tunnel routes
  (`POST /api/tunnels`, `PATCH` and `DELETE /api/tunnels/:id`) and certificate rotation
  (`POST /api/certificate/rotate`) now pass the panel's status and error on. Before, any refusal
  from the panel (curl `-f`, exit 22) was a `500` carrying curl's message. A caller that treated
  every failure as one kind still sees a failure; one that reads the status now sees the panel's
  (`404`, `409`, …). A call that gets no answer from the panel is still a `500`.
- **`lamaste-server curl-check` keeps 5.0's contract; `tls-check` is new.** The published 5.0
  cloud provisioner runs `lamaste-server curl-check --json` on a new server and presents the
  admin P12 through the curl it names when `ok === true && typeof curl === 'string'`. So under
  `curl-check` the line is 5.0's in shape, key order and types — `ok`, `curl` (the probed path),
  `version`, `problem` (a string or null), `refusal` (a message or null), `outcomes`,
  `libraries` — and `ok` is true only when the probe accepts the curl **and the helper is not
  refused**: nothing presents a certificate on a `refused:*` install, by any transport, so there
  `ok` is false, the exit status 1, `problem` is `tls_helper_refused` and `refusal` names the
  helper's refusal, and a 5.0 provisioner stops with that message. An absent helper changes
  nothing: the curl's verdict decides. Only `tls-check` gives the new report, where `ok` means a
  call with the admin P12 would be made (by the helper or by a probed curl) and `curl` is an
  object; the two shapes are never mixed. Tests: server CLI `onboarding-tls-check` (the line for
  a refused curl, a refused helper and an absent one, and the real program run as both).
- **The dependency tree** gains `@lamalibre/lamaste-tls` and one optional platform package, from
  the same release and registry.
- **New, and opt-in only:** `tlsClient: 'helper'` and `tls-check`. `curl-check` stays as an alias.
  No Lamaste package opts in on a caller's behalf.

The three failure modes the first revision would have added are removed, not covered by a major
version:

- an unusable cache, which is now `absent`;
- the 32-root cap, which is replaced by a 1 MiB anchor budget that the documented
  `tls.rootCertificates` fits;
- P12s that Node accepts and the parser did not, which it now accepts by construction and by test.

The CHANGELOG lists the change under _Security_, with `refused:*` and `tls-check`.

## Delivery

Each item is one reviewable pull request into `develop`, in order:

1. **This design note.**
2. **The helper crate** (`packages/tls/helper`): the protocol, the verifier (anchor or chain, the table of checks), the
   P12 parser, identities, hardening and `cargo test`; the `tls-helper` CI job on four runners with
   the behavioural test. **Implemented.** The crate's version follows the release
   (`Cargo.toml`); release CI sets the version `--version` answers (`LAMASTE_TLS_VERSION`), so
   the binary and the packages that check it cannot disagree.
3. **`@lamalibre/lamaste-tls` and the platform packages:**
   - locating, verifying and the private copy;
   - the connector, name resolution and `runRequest`;
   - the process-boundary failures;
   - selection and integrity tests;
   - the release workflow (build matrix, attestation check, `digests.json`, publish order);
   - `release-packages.mjs`.

   **Implemented.** `release-packages.mjs` holds a dependency on the helper's packages to the
   exact `<version>` (every other internal one stays `^<version>`), orders publishing (platform
   packages, the client, the rest) and checks the packed bytes (`tlsReleaseErrors`).
   `publish-to-feria.mjs` publishes a tier only when every package of the tiers before it is on
   Feria. A version bump must also bump the client's exact `optionalDependencies`, or packing
   refuses the release.

4. **The SDKs' dispatchers** (tickets, identity): the helper when installed, today's path when
   absent (`'auto'`), `tlsClient: 'helper'`, a refusal when it is refused, `lamasteTlsClient`. Docs
   list what each mode guarantees. _Implemented:_ `chooseTlsClient` and `nodeCompatibleConnector`
   in `@lamalibre/lamaste-tls`; the dispatchers carry `lamasteTlsClient` and `lamasteTlsAbsent`
   (the `absent` reason and detail, `null` on the helper); `TicketInstanceManager` passes
   `tlsClient` through, logs the choice and exposes it (`tlsClientChoice`); the SDKs' engines are
   `>=20.18.1`, undici 7's own floor. Tests:
   `node-errors.test.js` (the differential table), `sdks.test.js` (both SDKs installed with the
   helper verified, absent and refused, in both modes, PEM and P12, with both documented `ca`
   forms, the refusal observed at the TLS layer by the curl probe's listener with a control;
   `TicketInstanceManager`'s log and getter), in CI's `tls-helper` job on Node 20, 22, 24 and 26.
5. **Core and the agent side:**
   - a core transport selection;
   - `lamaste-agent` / `lamaste-agentd` panel calls through `runRequest`;
   - `create-lamaste-agent`'s certificate-presenting calls;
   - `lamaste-agent tls-check` (supersedes `curl-check`, which stays as an alias).

   _Implemented:_ core `tls-transport.ts` (root): `chooseTlsTransport` applies the table above
   for one call's identity, through one rule `checkTlsTransports` shares — a refused helper
   refuses every identity (keychain ones too: nothing reaches curl after `refused:*`); a keychain
   identity takes curl, by design and without a warning, until there is Developer ID signing; an
   absent helper, or a Node older than undici's floor (20.18.1, reason `node`), takes curl behind
   the probe with one `process.emitWarning` per reason and process (code
   `LAMASTE_TLS_HELPER_ABSENT`, naming `tls-check`). `tlsRequest` makes the call on either:
   `runRequest` with core's own undici (`RunRequestOptions.undici`, so the helper package needs
   none of its own) and the P12 read into a buffer zeroed afterwards; or the verified curl with
   the identity and the anchor in 0600 files named like curl configs (swept by
   `sweepStaleCurlConfigs`), the body on stdin. Both resolve with any HTTP status; neither throws
   on one. Trust: an IP panel's stored certificate as the only anchor plus the pin, a domain
   panel's system trust as curl names it (`curlSystemTrust`) plus the pin if there is one.
   `/agent` `panelRequest`/`panelJson` (`panel-request.ts`) wrap it in `runWithPanelTrust`, which
   follows a certificate re-issued with the pinned key on either transport's `untrusted` refusal
   (helper `untrusted`, curl exit 60) — never on a pin mismatch — and `PanelHttpError` names a
   non-2xx status and the panel's `error`. `lamaste-agent`, `lamaste-agentd` (whose proxied
   tunnel and certificate routes now pass the panel's status and error on; before, a panel
   refusal — curl `-f`, exit 22 — reached the caller as a 500 carrying curl's message) and
   `create-lamaste-agent` make every certificate-presenting call through them; the multipart site
   upload is built in JavaScript. `authenticatedPanelCurlTls` and `runWithPanelCurlTls` stay
   exported (5.0 API), deprecated, and refuse a refused helper before curl runs, as every path
   does (`assertTlsHelperNotRefused`). `lamaste-agent tls-check` (alias `curl-check`) prints
   `checkTlsTransports`: the helper located afresh (install path, copy, digest, version, verdict),
   on Linux the sandbox level (`helperSandbox`, `lamaste-tls sandbox`), the curl probe, and each
   identity's transport; exit 1 when a call would be refused. The agent panel unit's
   `ReadWritePaths` gains `-<home>/.lamalibre/lamaste/tls-helper` (with `ProtectSystem=strict`
   the copy was otherwise read-only and agentd `absent:cache`). The path has one source,
   `@lamalibre/lamaste-tls` `tlsHelperCacheDir` (the home from the password database, as the
   locator uses, not `$HOME`), re-exported by core's `/agent`. Before writing the unit,
   `lamaste-agent` makes it and repairs its Lamaste-owned parents with the locator's own code
   (`prepareTlsHelperCacheDir`: `.lamalibre` and `lamaste` lose the group and other write bits an
   older Lamaste left under umask 002 — inside the unit they are read-only, so the locator could
   not); a 5.0 unit is refreshed without a `.bak`. Every `mkdir` in core's agent subpath and the agent CLI has a mode (0700). Tests: core
   `tls-transport.test.js` (selection for every verdict and identity, no curl after a refusal,
   one warning per reason, `tlsRequest` over a real curl against a stand-in requiring a client
   certificate, the follow, `checkTlsTransports`), core `tls-helper-cache-dir.test.js`
   (one path, whatever `$HOME` says), agentd's `panel-forward.test.js` (a panel 404 or 409 reaches
   the caller as it was), the agent CLI's `panel-service` (0775 parents repaired),
   `panel-unit-sandbox` (the copy writable under systemd; in the `tls-helper` job on Linux, the
   helper's locator inside the unit: `absent:cache` with 0775 parents, verified once they are
   repaired) and `panel-tls`, and
   `packages/tls/client/test/core-transport.test.js` — core's transport on the genuine helper (an
   IP panel, a re-issued one followed, a domain by `CURL_CA_BUNDLE`, nothing presented to a panel
   not verified) in CI's `tls-helper` job on Node 20, 22, 24 and 26.

6. **The relay side:** `lamaste-server`'s `panel-api.js` (`connect` to loopback, root rule),
   `create-lamaste-admin`, `create-lamaste`'s vendored helper, the cloud provisioner's remote
   calls through `lamaste-server`, and `lamaste-server tls-check`.

   _Implemented._ `lamaste-server` presents the admin P12 through core's transport
   (`panel-api.js` `sendPanelRequest`): `chooseTlsTransport` with a private request directory,
   then `tlsRequest` to `https://<SAN address>:9292` dialled on `127.0.0.1` (`connectAddress`:
   the helper connects there with the SAN address as the name it verifies; curl gets
   `--connect-to … --noproxy '*'`, the ECDHE-only `curlCiphers`, `--proto =https`), verified
   against the panel's certificate read from disk (`anchorsPem` + pin). The CLI runs as root, so
   the root rule applies to the helper's cache. Transport failures keep their operator messages
   (nothing listening, not the panel, a bad P12, a timeout). `create-lamaste-admin`
   (`panel-tls.js` `openPanelCalls`) does the same for its three calls; a domain panel is verified
   by the system trust store. `create-lamaste` vendors the two Linux helpers into `vendor/tls/`
   (`bundle-vendor.js`, each checked against the client's `digests.json`) and, after installing
   `lamaste-server`, places the one for its platform only when the installed client lists the
   same digest (`lib/tls-helper.js`); the release check refuses a create-lamaste tarball without
   both, executable and verified. The cloud provisioner no longer runs curl on the droplet: each
   onboarding step is `lamaste-server --json onboarding status|domain|verify-dns|provision` over
   SSH. `lamaste-server tls-check` prints the helper's install path, its
   copy, digest, version and verdict, Landlock on Linux, the curl probe and the P12 decision;
   `curl-check` keeps 5.0's `--json` line and verdict (_Versioning_). The vendored package
   replaces npm's only when it is `@lamalibre/lamaste-tls-<platform>` at the installed client's
   version. Tests: server CLI `panel-api` (each transport, the helper refused, another address presented
   nothing), `onboarding-tls-check`, admin `panel-tls`, create-lamaste `tls-helper`, the cloud
   SDK's `onboarding-answer`, core `tls-transport` (`connectAddress`), the client's
   `core-transport` (dialled on loopback, verified for the public address), the release check;
   CI's `tls-helper` job runs the relay's tests on the genuine helper, and as root on Linux.

7. **Docs and the CHANGELOG:** the security model, the operations guide (`tls-check`, each
   `absent` and `refused` reason with its remedy, npm/cli#4828), and the residual stated as what
   stays on curl or Node TLS (above).

   _Implemented._ `05-operations/tls-client.md` (in the docs index): `tls-check` on both sides,
   the transport per verdict, each `absent` reason with its remedy (npm/cli#4828 under
   `absent:package`), the three `refused` reasons and the repair, and what stays on curl or
   Node's client. `01-concepts/security-model.md`: the helper as the transport of every
   certificate-presenting call, `lamaste-server` through it (the connect address grants no
   trust), curl and Node's client as the `absent` paths, the residual. `05-operations/upgrades.md`
   _Upgrading to 5.1_. The CHANGELOG's _Security_ entry, with `refused:*` and `tls-check`. The
   review's ruling on keychain identities was a code change first (#56): they run `/usr/bin/curl`
   by that exact path, probe and call (`KEYCHAIN_CURL`).

## Open points for review

1. **Developer ID signing for macOS**, which unlocks keychain identities in the helper. It is not
   needed for any other part of this work.
2. **Intel macOS runners end with the macOS 15 image.** `macos-15-intel` is GitHub's last x86_64
   image (actions/runner-images#13045). Its retirement is proposed for 29 November 2027
   (actions/runner-images#15456). Before then, the `x86_64-apple-darwin` build moves to an arm64
   runner as a cross-build, and its tests run there under Rosetta 2. Whether the darwin-x64
   package is kept at all after that is a separate decision.

## Review record

**First review** (at `ddaf16f`): three blocking problems, six major and five minor.

| Finding                                                    | Where                                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| The IP panel's certificate is `CA:TRUE`; webpki refuses it | Protocol, one verifier (anchor as end entity); installer-shaped control |
| The ownership rule refused ordinary npm installs           | Verifying, step 5 (private copy); test 4 under umask 002                |
| Name resolution versus Landlock                            | Protocol, `connect.addresses`; integration test with a named target     |
| TLS 1.2 offered with an identity                           | Protocol versions; behavioural test, TLS 1.2-only listener              |
| Process-boundary failures                                  | _Failures at the process boundary_                                      |
| Frame limit and trust source                               | Protocol, `trust` and the frame limit                                   |
| A missing helper was silent                                | Transport table, `tlsClient`, warnings, `tls-check`                     |
| The diagnosis switch contradicted the table                | Dropped; one rule                                                       |
| Versioning undecided                                       | _Versioning_                                                            |
| P12 parser                                                 | Minimal parser over RustCrypto, fuzzed                                  |
| Key isolation overstated                                   | _Why a helper_, _Attack surface_                                        |
| Release flow                                               | Attestation check, `digests.json` git-ignored and re-checked            |
| Intel macOS runners                                        | Open point 2                                                            |
| Decisions said to be on the issue                          | _Decisions_                                                             |

**Second review** (at `e8139b4`): four high, two medium and five low findings.

| Finding                                                                | Where                                                                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The cache's parents fail under umask 002; environment failures refused | Step 5: Lamaste's own directories repaired, an unusable cache `absent:cache`; step 6 `absent:exec` |
| The SDKs' documented `ca: tls.rootCertificates` hit the 32-root cap    | `trust.anchors`, 1 MiB budget; the SDKs map `ca` unchanged; integration test                       |
| The frame-cap arithmetic did not add up                                | The frame limit table, 2 MiB                                                                       |
| The minor-release case did not hold                                    | _Versioning_, restated from what changes for a caller who opts into nothing                        |
| The P12 parser accepted less than Node                                 | P12: Node's set, differential test                                                                 |
| The IP verifier's error codes; a renewed certificate gave `pin`        | One verifier, the table of checks and codes                                                        |
| A client-initiated close counted as truncation                         | Protocol step 3, RFC 8446 §6.1                                                                     |
| The status deadline versus several addresses                           | `connect` is the budget for all addresses                                                          |
| Cache pruning                                                          | Pruned by age, never the current copy; rewritten once on `ENOENT`                                  |
| Yarn PnP                                                               | Locating, step 2: `absent:package`                                                                 |
| Partial trust-store loads; `SSL_CERT_FILE`                             | `trust.system`: what loaded is used and reported; curl's variables passed as paths                 |

**Third review** (at `1eaeac4`): approved, with two medium and seven low items for the
implementing pull requests. The helper crate (step 2) carries these:

| Item                                                                       | Where                                                                                     |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Medium 1: the codes are too coarse for Node's `err.code`                   | Status frame, optional `reason`, frozen with version 1                                    |
| Medium 2: no single Node to accept exactly what it accepts                 | P12: the union of every supported Node, each Node checked against its recorded verdicts   |
| Low 1: exact match wider than Node, no EKU check                           | One verifier: self-signed anchors only, `serverAuth` when an EKU is present               |
| Low 5: caps on raw bytes; password and label uncapped                      | The frame limit, measured escaped; `p12` password and `keychain` label capped             |
| Low 6: macOS trust source; replace or add; `SSL_CERT_FILE` on macOS        | `trust.system`: curl's exact paths, replace semantics measured on both; no keychain trust |
| Not verified: P12 results, root sizes, explicit paths, macOS curl's bundle | Facts below; `rustls-native-certs` dropped (it reads the environment and the keychain)    |
| Versioning exceptions                                                      | _Versioning_                                                                              |

Low 2 (the CLIs' mapping of `name` and `expired`) belongs to step 5; lows 3, 4 and 7 (the
`--version` timeout, spawn errors, an unremovable tampered copy) to step 3.

Facts checked for the third revision:

- **Node's bundled roots** (`tls.rootCertificates`): Node 20.20.2 144 certificates, 154,035 bytes
  of DER; Node 22.23.4 116, 125,444; Node 24.24.0 and 26.12.1 118, 127,103. The largest is 2,007
  bytes on each. All fit the 1 MiB anchor budget.
- **curl's trust paths.** macOS `/usr/bin/curl` 8.7.1 (LibreSSL): CAfile `/etc/ssl/cert.pem`, no
  CApath, no keychain. Ubuntu 24.04 curl 8.5.0 (OpenSSL 3.0.13): CAfile
  `/etc/ssl/certs/ca-certificates.crt`, CApath `/etc/ssl/certs`. On both, `CURL_CA_BUNDLE` and
  `SSL_CERT_FILE` replace the CAfile (`CURL_CA_BUNDLE` first) and `SSL_CERT_DIR` replaces the
  CApath while the CAfile stays.
- **`rustls-native-certs`** reads `SSL_CERT_FILE`/`SSL_CERT_DIR` from the environment and, on
  macOS, the keychain trust settings, which is neither what curl reads nor possible in an empty
  environment. The helper reads the paths it is given instead.
- **P12 per Node**: the union above, from `tests/fixtures/p12/manifest.json` (Node 20.20.2,
  22.23.4, 24.24.0, 26.12.1). Node 20 alone refuses PBMAC1 and `-nomac`; every Node refuses RC2,
  RC4, DES and Blowfish. An ECB scheme's IV is written by OpenSSL as an empty OCTET STRING.

Facts checked for the second revision:

- **The IP certificate.** `create-lamaste` (`tasks/nginx.js`) runs
  `openssl req -x509 -newkey rsa:2048 … -addext subjectAltName=IP:<ip>`, which gives
  `basicConstraints: critical, CA:TRUE`. rustls-webpki 0.103.16 refuses that certificate as an end
  entity (`verify_cert.rs`, `CaUsedAsEndEntity`).
- **The umask.** On a freshly launched Ubuntu 24.04 cloud image, `login.defs` has `UMASK 022` and
  `USERGROUPS_ENAB yes`, and `pam_umask` is in `common-session`. The umask is `0002` for `ubuntu`
  and for a new user (`useradd -m`) in `su -`, `sudo -i` and non-interactive sessions. That user's
  `npm i -g` under a user prefix and a local `npm i` both left directories `drwxrwxr-x` and the
  bin file `-rwxrwxr-x`, group the user's private group. The new user's home was `drwxr-x---`.
- **undici with a `Duplex`.** A custom `connect` that answers a plain `Duplex` over a child
  process's stdio (not a `net.Socket`) served sequential keep-alive GETs and a streamed 5 MiB
  upload on undici 7.8.0 and 7.25.0 (the lower bound of the SDKs' `^7.8.0` range, and the
  workspace's version). undici called only `ref` and `unref` on it.
- **`ubuntu-24.04-arm`** has been generally available for public repositories since
  7 August 2025, free of charge.
- **Node's bundled roots** on Node 22.23 are 116 certificates, 125,444 bytes of DER, largest
  2,007 bytes.
- **P12 in Node 22.23 (OpenSSL 3.6.3).** `tls.createSecureContext({ pfx })` accepted P12s written
  by OpenSSL with `PBE-SHA1-3DES`, `PBE-SHA1-2DES`, `AES-128-CBC` and `AES-256-CBC` (MAC SHA-1,
  SHA-256 and SHA-512), `DES-EDE3-CBC` (MAC SHA-384), `-nomac` and `-pbmac1_pbkdf2`. It refused a
  `-legacy` P12 with RC2-40 certificates (`Unsupported PKCS12 PFX data`).
