# The TLS Client and `tls-check`

> How Lamaste's tools verify the panel before they present a certificate, how to check a machine, and what to do when the check reports a problem.

## In Plain English

Lamaste's tools show the panel a client certificate to prove who they are: the agent its own, `lamaste-server` the admin's. A client should check that it is talking to the real panel before it shows that certificate. Not every TLS client does: Node's client, and some curl builds, check the server only after the handshake, so an impostor listening at the panel's address can be shown the certificate (its public identity, never the private key).

From 5.1, Lamaste ships its own small TLS program, `lamaste-tls`, written in Rust with rustls. It checks the panel inside the handshake, before the certificate goes out, by the way its TLS library is built rather than by timing. npm installs it with Lamaste's packages, one build per platform. Lamaste uses it whenever it is installed and genuine; when it is missing it falls back to what 5.0 did, and when it has been tampered with it refuses to connect at all.

`tls-check` tells you which of those applies on a machine, and why.

## For Users

### Checking a machine

```bash
lamaste-agent tls-check
```

```bash
sudo lamaste-server tls-check
```

Run the first on an agent machine or the desktop app's machine, the second on a relay (as root, as `lamaste-server` runs). Neither makes a call to the panel. Each prints:

- **the helper:** its verdict (`verified`, `absent:<reason>` or `refused:<reason>`), the version and protocol, the installed binary's path, the path of the private copy that actually runs, and its SHA-256;
- **the sandbox** (Linux): how much of the helper's Landlock confinement the kernel enforces — `full` on Linux 7.1 and later (every right the helper relies on), `partial` on 5.13 to 7.0 (filesystem rights only before 6.7; TCP bind and connect from 6.7; the signal and abstract-socket scopes from 6.12; on 7.0 everything but `ResolveUnix`, the right that keeps it from connecting to a pathname socket), or `none` (no Landlock);
- **the curl probe:** the curl on the `PATH` (or `--curl <path>`), probed afresh, and whether it verifies the server inside the handshake;
- **the decision:** which transport a call would take — the helper, the probed curl, or none (refused). `lamaste-agent` shows it for a P12 identity and for a macOS keychain identity (and, when it is another file than the `PATH`'s, the probe of `/usr/bin/curl`, which keychain calls run); `lamaste-server` for the admin P12. `absent:node` (a Node older than 20.18.1) appears here, as `the probed curl (helper absent:node)`, not in the helper's verdict, which can read `verified`: the helper is fine, the Node running the tool cannot drive it.

`lamaste-agent tls-check` reports what the agent CLI, `lamaste-agentd` and `create-lamaste-agent` would do on this machine, as the user who runs it; the desktop app keeps its own client (below) and is not what it checks.

`--json` prints one line for scripts. The exit status is 1 when a call would be refused (on macOS, `lamaste-agent` also counts a keychain identity).

`lamaste-agent curl-check` is the same command as `lamaste-agent tls-check`. `lamaste-server curl-check` keeps 5.0's report, which the 5.0 cloud provisioner reads: its `--json` line is 5.0's (`ok`, `curl` the probed path, `version`, `problem`, `refusal`, `outcomes`, `libraries`), and `ok` is the curl probe's verdict — except that a refused helper makes it `false` with `problem: "tls_helper_refused"`, since nothing presents the admin certificate on a refused install.

### Which transport a call takes

| The helper is…     | CLIs, `lamaste-agentd`, provisioners                                                 | Tickets and identity SDKs (default)                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `verified`         | the helper                                                                           | the helper                                                                                                           |
| `absent:<reason>`  | curl, only if the probe passes it, with one warning on stderr per process and reason | Node's TLS client, TLS 1.3 only, as before 5.1; nothing is written — the dispatcher reports it in `lamasteTlsClient` |
| `refused:<reason>` | **no call**, naming the reason; never curl                                           | **no call** (the dispatcher throws)                                                                                  |

A macOS keychain identity (a hardware-bound agent or admin key) always takes curl behind the probe, until Lamaste's macOS binaries carry a Developer ID signature, and always macOS's own `/usr/bin/curl`, whatever the `PATH` says: the key's access list admits only that program (`security import … -T /usr/bin/curl`), so the probe and the call both run that exact path. An SDK caller that passes `tlsClient: 'helper'` requires the helper and fails on `absent` too. `TicketInstanceManager`, which builds its dispatcher itself, logs its choice once per `start()` through the logger its caller supplies (a warning with the `absent` reason) and exposes it as `tlsClientChoice`.

### `absent`: the helper cannot run here

An `absent` verdict is about the machine, not the helper's bytes. Lamaste behaves as 5.0 did and keeps working: the CLIs and `lamaste-agentd` print one warning on stderr per process and reason, naming `tls-check`; the SDKs write nothing and report the choice instead (above). Fixing the cause moves the machine to the helper.

| Reason            | What it means                                                                                                                                                                                                                                                                                                                                                                                                                      | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `absent:platform` | No build for this system. Builds exist for macOS (arm64, x64) and Linux (arm64, x64; static, any distribution).                                                                                                                                                                                                                                                                                                                    | Nothing: curl behind the probe is used. Run Lamaste on a supported platform to use the helper.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `absent:package`  | The platform package `@lamalibre/lamaste-tls-<platform>` is not installed, or cannot be read. npm skips it with `--omit=optional`; a lockfile written on another platform can have lost it ([npm/cli#4828](https://github.com/npm/cli/issues/4828)); an install copied from another platform, a bundler that rewrote the package's location and Yarn PnP archives cannot provide it.                                               | Reinstall the Lamaste package without `--omit=optional` (an agent: `sudo npm install -g --@lamalibre:registry=https://feria.codelama.com.tr/ @lamalibre/lamaste-agent`; a relay: run its update). In a project whose lockfile was written elsewhere, delete `node_modules` and `package-lock.json` and install again on this machine, or add the platform package at Lamaste's exact version.                                                                                                                                    |
| `absent:cache`    | The private copy cannot be written. The helper runs from `~/.lamalibre/lamaste/tls-helper/` (the home from the password database, never `$HOME`). Every directory from there up to `/` must be writable only by you or root — by root alone when the caller is root — and `tls-helper` must be yours with no group or other write bit. A home that does not exist or is read-only, or one another account can write, fails.        | Read the detail `tls-check` prints: it names the directory. Lamaste repairs its own directories (`~/.lamalibre`, `~/.lamalibre/lamaste`, `tls-helper`) when they carry group or other write bits; above them it changes nothing, so give the home a mode no one else can write (`chmod go-w ~`), or run the tool as an account with a writable home. Under systemd, the unit must allow writes to that directory: the agent panel's unit does since 5.1, and `lamaste-agent update` (or `panel --enable`) rewrites an older one. |
| `absent:exec`     | The verified copy could not be started. The detail names the error: `EACCES` (the home is on a `noexec` filesystem, or a mandatory access control profile denies execution there), `EPERM` (a security policy — seccomp, SELinux, AppArmor — forbids it), `EAGAIN` or `ENOMEM` (the account's process or memory limits are reached), or the copy vanished between being written and being run (another process removed it, twice). | `noexec`: run the tool as an account whose home allows execution; the cache's location is fixed, there is no setting to move it. A policy: allow execution of `~/.lamalibre/lamaste/tls-helper/<sha256>` for that account. Limits: raise them (`ulimit -u`, the unit's `TasksMax=` or `MemoryMax=`) or retry when the machine is less loaded. A vanished copy: run `tls-check` again; if it repeats, find what cleans that directory.                                                                                            |
| `absent:node`     | Node is older than 20.18.1, the floor of the HTTP library the helper's connector uses.                                                                                                                                                                                                                                                                                                                                             | Upgrade Node (22 LTS or later recommended).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

When the helper is `absent` and the call takes curl, the curl probe still applies: a curl that presents its certificate before it verifies the server (curl 8.17.0 to 8.23.x with an OpenSSL-family backend, without upstream commit 22a680d — Ubuntu 26.04's 8.18.0 among them) is refused. Fix the helper's cause, or put curl 8.24.0 or later first on the `PATH`.

### `refused`: the helper's bytes are wrong

A `refused` verdict means the installed helper is not the one this release built: a damaged download, a mixed install of two versions, or tampering. Lamaste then makes **no** certificate-presenting call, by any transport — not through curl, not through Node — until the install is repaired. No setting or environment variable overrides it.

| Reason             | What it means                                                                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refused:digest`   | The binary's SHA-256 is not the one `@lamalibre/lamaste-tls` lists for this platform, the binary is a link, not a regular file or too large, or the client's own `package.json` or `digests.json` cannot be read. |
| `refused:version`  | The platform package's name or version is not the one the client expects (its own version), or its `package.json` is not JSON.                                                                                    |
| `refused:protocol` | The verified copy does not answer `lamaste-tls <protocol> <version>` with this release's version and a protocol the client speaks, or the system cannot recognise it as a program.                                |

To repair it, reinstall the package the tool came from: on an agent machine `sudo npm install -g --@lamalibre:registry=https://feria.codelama.com.tr/ @lamalibre/lamaste-agent`; on a relay, the update (`create-lamaste` places the Linux helper it carries, checked against the same digest). Then run `tls-check` again. If it is refused again after a clean reinstall, treat the machine as compromised and check the binary against the release. The GitHub Release carries the platform packages' tarballs and `release-manifest.json` with their integrity, not bare binaries; each binary's build provenance attestation is recorded against its SHA-256, so the installed file itself can be checked (the `install` path `tls-check` prints; GitHub CLI, signed in):

```bash
gh attestation verify <install path> \
  --repo lamalibre/lamaste \
  --signer-workflow lamalibre/lamaste/.github/workflows/release.yml \
  --source-ref refs/tags/v<version> \
  --deny-self-hosted-runners
```

It passes only for the bytes release CI built for that tag; the same command on the private copy (`copy`) checks the bytes that run.

### What stays on curl or Node's TLS client

- **macOS keychain identities:** `/usr/bin/curl` (that path, never the `PATH`'s), behind the probe, until Developer ID signing exists.
- **Wherever the helper is `absent`:** the CLIs on curl behind the probe; the SDKs on Node's client, which checks the server only after the handshake (TLS 1.3 only, so nothing is sent to an impostor, but it can be shown the client certificate).
- **The desktop app:** its own client (rustls reads, curl behind the probe); it moves to rustls in process later.
- **Calls that present no client certificate:** binary downloads (SHA-256 verified), health probes, npm and Feria, and the first fetch of an IP panel's certificate through its pin.

## For Developers

The design, with the protocol, the threat model and the tests, is in `packages/core/docs/tls-client-helper-design.md`. The selection is core's `chooseTlsTransport` / `tlsRequest` (`@lamalibre/lamaste`) over `locateTlsHelper` (`@lamalibre/lamaste-tls`); `checkTlsTransports` is what both `tls-check` commands print.
