# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [5.0.0] - Unreleased

The peer path changes are not yet run on rodeo: unit and integration tests only (core, serverd).

### Security

- **Lamaste's clients verify the panel before they present a client certificate.** The client could present its certificate (its public identity: name, serial, validity) to a listener that had not yet proven it is the panel; no private key or request data was exposed. Two causes, both fixed:
  - A panel at its IP address was called with curl's `-k --pinnedpubkey`. curl checks a pinned key only after the TLS handshake, by which time the certificate had been presented. `lamaste-agent`, `lamaste-agentd`, `create-lamaste-agent`, `create-lamaste-admin` and the desktop app now give curl the panel's own certificate as its only CA (`--cacert`), so the panel is checked inside the handshake. The certificate is stored with the agent (`panelServerCertificate` in `config.json`) or by the desktop app (`~/.lamalibre/lamaste/panel-certificates/`), at setup, `panel reset-pin` and re-pin. An agent or server enrolled before this release has only the pin: at its next run the certificate is fetched through that pin, on a connection that presents no certificate, and stored. An IP panel without a pin is no longer called with a client certificate at all. `create-lamaste-agent` had used `-k` with no pin; it now verifies the panel as the agent on the machine does. The cloud provisioner's onboarding calls on a new droplet no longer use `-k`: they check the installer's certificate, as `lamaste-server` does. `lamaste-agent`'s unused WebSocket TLS helper, which did not verify the server, is removed. An agent follows a panel whose certificate was issued again with the same key: each sync stores the certificate the panel presents (read through the pin, presenting nothing), and a call curl refuses with exit 60 reads it the same way and is retried once (`runWithPanelCurlTls`). Another key, or a certificate that does not verify even as the one the pin admits, is refused naming `lamaste-agent panel reset-pin`.
  - curl 8.17.0 up to 8.23.x, built with OpenSSL or a library curl drives the same way (LibreSSL, BoringSSL, AWS-LC, quictls), completes the handshake before it checks the server, whatever it is given. Upstream fixed it in commit [22a680d](https://github.com/curl/curl/commit/22a680d2c035c744ff5bcc8f09fdf8a3efc9175b) ([curl/curl#23762](https://github.com/curl/curl/issues/23762)), first released in curl 8.24.0. Ubuntu 26.04 ships curl 8.18.0 without it. Every caller that gives curl a client certificate now **watches** curl first, rather than reading its version: a loopback listener whose certificate curl cannot verify, over TLS 1.2 and TLS 1.3, sees whether curl presents a client certificate to it (core `curl-probe.ts`, the desktop's `curl_tls.rs` with a rustls listener, both tested against `core/lib/test/fixtures/curl-probe-cases.json`). A curl that presents it, or one the probe cannot judge (no handshake seen, another exit than 60, a listener that failed), is refused; the refusal names the curl's version and TLS library, for diagnosis only. A distribution's curl carrying the fix under an older version passes; one without it fails whatever its version. A **control run** per protocol gives curl the listener's own certificate as its CA: curl trusts it and must be seen presenting its certificate, or the probe refuses — a change in the listener's trace format cannot turn into a pass. Every call that presents a certificate runs the very binary the probe verified (its absolute path, not a new PATH lookup), with `-q` first so no `.curlrc` (`insecure`, `ssl-backend`, `proxy-insecure`) applies — one builder makes both the probe's and the call's command line (core `curlCommand` / `VerifiedCurl`, the desktop's `curl_tls::curl_command`), and a test fails on any curl run by name that is not known to present no certificate. Verdicts are kept per curl binary (path, device, inode, size, mtime, `curl -V`, `CURL_SSL_BACKEND`) and, on Linux, per shared object the probed curl had mapped (libcurl, its TLS library, everything it links: read from `/proc/<pid>/maps` while it ran), each by device, inode, size and mtime; on macOS the system libraries live in the dyld shared cache, so the binary stands for them. Each call re-resolves the PATH and re-checks those identities (a stat each and `curl -V`), probing again on any change. A verdict holds for an hour, in memory and on disk alike (only definite ones on disk: 0600, `~/.lamalibre/lamaste/curl-verdicts.json` for the agent, `desktop-curl-verdicts.json` for the desktop app, read only when owned by the user and not group- or world-writable). This covers `lamaste-server`, `lamaste-agent`, `lamaste-agentd`, both provisioners, the desktop app and the cloud provisioner (which runs `lamaste-server curl-check --json` on the new droplet).
    **If a machine's curl is refused** (Ubuntu 26.04 among them): put a curl that verifies in the handshake first on the `PATH` of the user that runs the Lamaste tool — curl 8.24.0 or later, or a distribution build carrying commit 22a680d — for instance one built from the curl 8.24.0 release into `/usr/local/bin`, then confirm it with `lamaste-agent curl-check` (an agent, the desktop app's machine) or `sudo lamaste-server curl-check` (a relay): it runs the same probe now, ignoring kept verdicts, prints what each protocol showed and exits 1 when the curl would be refused (`--curl <path>` checks another binary, `--json` for scripts). The verdict kept for the old binary does not apply to the new one.

- **A peer call's path is checked before anything is matched.** The relay now refuses a peer call `400 bad_path` — before it looks at the scope, the edge or any endpoint — when its request target is one the provider's router could read otherwise than the relay matched it. In the path: an empty segment (`//`, a trailing `/`), a `.` or `..` segment with its dots raw or percent-encoded in any mix (`.%2E`), an escape of an RFC 3986 unreserved character (`%41`, `%65`, any other `%2E` — Fastify's router reads `/units/%65xport` as its static `/units/export`, where the relay matched `/units/:id`), a backslash raw or `%5C`, `%2F`, `%25`, a malformed escape or one that is not UTF-8 (overlong forms included), a control character raw or encoded (C0, DEL and C1: `%00`, `%0A`, `%C2%85`), `;` (a router that delimits on it would cut the path there), any other character outside RFC 3986 `pchar` and `/`, or a segment longer than 100 characters once decoded (`segment_too_long` — past Fastify's default `maxParamLength` its router falls back from `/units/:id` to a `/units/*` sibling). In the query, which is never matched and so never decoded: anything but `pchar`, `/` and `?` (a raw control character, space, `"`, `<`, …), or a malformed escape — `;` and encoded characters, controls included, are the query's to carry. A `#` and raw non-ASCII are refused anywhere. Empty segments are refused, never normalised: a router that merges slashes, or one that keeps them, would then route another path than the one matched. The answer's `reason` names the problem (`PEER_PATH_PROBLEMS`); the path is never logged or echoed. Before, `..`, `%2e`, `%2f`, `%5c`, `%25` and undecodable escapes were already refused, but encoded control characters and characters outside RFC 3986 reached the provider, and empty segments were answered `403 endpoint_not_allowed` after the edge lookup. Encoded non-ASCII and encoded delimiters in a parameter still pass (`/people/J%C3%BCrgen`, `%40`, `%3B`): what remains decodes only to characters a literal segment cannot hold, so a literal matches byte for byte on both sides. The same rule (`peerRequestPathProblem` in `@lamalibre/lamaste`) is applied by `matchPeerEndpoint`, by the consumer's SDK before it opens a stream (`PeerCallError` `bad_path` with the `reason`), and by a provider's `peerSurface`, which answers such a `/peer` target `400` before any route or the caller check runs. `peerSurface` also refuses to start on a router that is not case-sensitive or whose `maxParamLength` is below 100 — read from what Fastify built its router with, so `routerOptions: {}` beside a top-level `maxParamLength: 30` is refused — on an instance with a `rewriteUrl`, and on one with a custom `defaultRoute`, `onBadUrl` or `frameworkErrors`, which answer before any hook runs (`peerRouterMismatch`; the application must share `@lamalibre/lamaste`'s Fastify version, else it is refused naming both). It registers its own `/peer` catch-all: a `/peer` target without a route of the application's is `404` after the guard, never a not-found handler's answer. A provider must not rewrite URLs in a custom `serverFactory`, which cannot be detected from inside Fastify.
- **Every peer endpoint belongs to exactly one scope.** An install or update is refused (`400`, naming the plugin and each pair of endpoints) when two endpoints under different provided scopes of the plugin could match one request: the same method (`GET` and `HEAD` count as one) and overlapping patterns — the same path twice, a `:param` where another scope has a literal, a final `*` over another scope's endpoints. Majors are not considered: the provider has one handler per route. Overlaps within one scope stay allowed (the most specific endpoint wins). A provider installed before 5.0 whose declaration overlaps keeps its installation, but none of its scopes is served: edges into it are pending with the new reason `provider_ambiguous` (the Peers page and a consumer's own edges show it), and the panel logs an error naming the plugin and the endpoints at start-up. An update that gives each endpoint one scope serves them again. `validateInstalledManifest` (reverts, restores) still reads such a manifest; `validateManifest` refuses it. New in `@lamalibre/lamaste`: `peerScopeAmbiguities`, `peerPatternsOverlap`, `describePeerScopeAmbiguities`.

**Breaking for plugin manifests that declare one endpoint under two scopes** — accepted since 4.13, refused now, and withheld at run time once the relay is on 5.0. Such a plugin must move each endpoint to one scope (for example a literal per scope, `GET /current/people` under one scope and `GET /current/sales` under another, instead of `GET /current/:entity` under both) before it is updated on a 5.0 relay, and should be updated before or with the relay. The shape is that of 4.7.0, which refused manifests whose OIDC clients declare the `refresh_token` grant at install and update while serving plugins installed before without it: a security rule of the plugin contract, refused for new installs and updates, set aside for what is installed. The relay's own API, CLI, configuration and upgrade path are unchanged, and the only input refused is the ambiguity this release removes — which scope a request reached was decided by the consumer's header, not by the request. `peerRoute`'s `{ scope: [...] }` stays accepted.

### Changed

- **Breaking — `@lamalibre/lamaste-tickets` and `@lamalibre/lamaste-identity`:** `createTicketDispatcher` / `createIdentityDispatcher` (and `TicketInstanceManager`) require `ca`, which verifies the panel's server certificate: `tls.rootCertificates` for a panel at its domain, the panel's own certificate for one at its IP address (an agent's `panelServerCertificate`). The panel is always verified and only TLS 1.3 is offered. `rejectUnauthorized` is gone: it defaulted to `false`, which did not verify the panel at all, and passing it now throws. The PEM configuration's `caPath` is gone too: it held the mTLS CA, which cannot verify the panel. **Known residual:** Node checks the server's certificate after the handshake, so a listener that holds the panel's address can still be shown the client certificate (its public identity only) before the connection is refused. TLS 1.3 does not change that. Lamaste's own curl and desktop calls are not affected (they verify inside the handshake). A client that verifies inside the handshake for Node is tracked in issue #21. The break makes this release 5.0.0; every package moves to it together, and each depends on `@lamalibre/lamaste` `^5.0.0`.

### Added

- `lamaste-agent curl-check` and `lamaste-server curl-check` (`[--curl <path>] [--json]`): whether a curl verifies the server inside the TLS handshake, by the probe.
- Core `@lamalibre/lamaste`: `probeCurl`, `assertCurlVerifiesInHandshake` (resolves with the `VerifiedCurl` to run), `curlCommand`, `sharedObjectsOfMaps`, `curlProbeVerdict`, `curlProbeRefusal`, `readProbeTrace`, `resolveCurlBinary`, `resetCurlTlsVerdicts`, `CurlTlsRefusedError`, `parseCurlVersion`, `CURL_PROBE_PROTOCOLS`, `CURL_PROBE_VERSION`, `CURL_UPSTREAM_FIX`, `CURL_VERDICT_TTL_MS`, `fetchPanelCertificate`, `panelKeyPinOf`, `isIpPanelUrl`; `/agent`: `authenticatedPanelCurlTls`, `runWithPanelCurlTls`, `PanelCertificateError`, `CURL_PEER_FAILED_VERIFICATION`, `ensurePanelCertificate`, `pinnedPanelCertificate`.
- **The peer overlap rule as stable API.** `peerEndpointsOverlap({ method, path }, { method, path })` and `peerScopeAmbiguities(provides)` (with `describePeerScopeAmbiguities`) are exported from `@lamalibre/lamaste` and documented in `04-api-reference/peers.md`, so a plugin SDK can refuse an overlapping declaration at start-up or in its tests with the same rule an install applies; both throw `TypeError` on a declaration they cannot read (`peerScopeAmbiguities` takes a plain object only — a `Map` is refused, never read as no scope) (core `peer-overlap-public-api.test.js`, through the package's public entry).

Tests: core `curl-probe.test.js` (the shared `curl-probe-cases.json` with the control runs, stand-in curls that present their certificate, verify, exit otherwise or never connect, `-q` first on every probe call, the PATH resolved on every call, the kept verdicts rechecked, their TTL and the kept file's owner and mode, the mapped shared objects, and this runner's own curl), `curl-invocations.test.js` (every curl run by name in the sources is one that presents no certificate; the certificate-presenting calls run the verified curl), `node-client-cert-canary.test.js` (reports, per Node version and protocol, whether Node's client shows its certificate to a listener it cannot verify — an observation, never a failure); `panel-tls.test.js`; server CLI `panel-api.test.js`, whose impostor listeners record a client certificate from the TLS trace, in any handshake, and on an affected curl expect the documented refusal (`trace-listener.js`, `curl-verdict.js`); agent CLI `panel-tls.test.js` (the migration against a local panel); `create-lamaste-admin`; the SDKs' `dispatcher.test.js`; CI jobs `client-tls` and `desktop-curl-tls` on Ubuntu 24.04, Ubuntu 26.04 and macOS, each stating the verdict expected of the runner's own curl (`LAMASTE_EXPECT_CURL_PROBE`): 24.04 (curl 8.5.0) and macOS pass, 26.04 (curl 8.18.0) is refused.

Tests: core `peer-paths.test.js` (a table of attack paths, each refused with its reason, and legitimate ones — encoded non-ASCII included — still matched; a seeded fuzz of 20 000 targets: whatever passes is the same path to a WHATWG URL parser and decodes to nothing structural, and 1 500 are routed by Fastify's own router, among literal and parameter routes, to the very endpoint the relay matched; the gateway refusing before the edge lookup and logging none of the targets; overlapping registrations refused and disjoint ones accepted; the overlap check against brute force over every request path), `peer-surface.test.js` (a provider answers such targets `400` before the caller is verified or the body read); serverd `peers.test.js` (an overlapping install refused; an installed overlapping provider withheld, its consumer's call refused, named at start-up, and served again once fixed).

## [4.16.0] - 2026-12-02

Run on rodeo 2026-12-02 on fresh VMs, the candidate on a development Feria only: upgrade `01` from the released 4.15.0 tarballs 122 of 122; three-VM 70 of 71 (spec 20's old skip), spec 62 failing its first assertion because the development Feria was 0.4.0, which has no hosted scopes (the spec needs Feria 0.5) — on Feria 0.5.0 it passed 60 of 60 on its rerun, 3980 assertions with the rerun; single-VM 44 of 44 (2155, the 5 old one-VM skips). New spec: single-VM 45 (22).

### Added

- **Remembered consent for plugin sign-in clients.** An `oidcClients` entry whose one grant is `authorization_code` may declare `rememberConsentDays` (1–90): the panel renders it with Authelia's `consent_mode: pre-configured` and `pre_configured_consent_duration: <days>d`, so a web application that signs the relay's users in asks for consent once instead of at every sign-in. The client's policy — its domain's members and the external members granted it — is still evaluated on every authorization request, before Authelia looks for a remembered consent (Authelia 4.39.28 `handleOAuth2AuthorizationConsent`). Device-code clients, and clients that mix grants, are refused the option: a device approval always asks.

## [4.15.0] - 2026-11-18

Run on rodeo 2026-11-18 on fresh VMs, the candidate on a development Feria only: upgrade `01` from the released 4.14.3 tarballs 122 of 122; three-VM 70 of 71 (spec 20's old skip), spec 71 failing four assertions of its own reading (Authelia's refusal page carries `error_status_code`, which the spec took for a delivered code — fixed) and passing 77 of 77 on its rerun, 3980 assertions with the rerun; single-VM 43 of 43 (2133, the 5 old one-VM skips). New and touched specs: three-VM 70 (56), 71 (77), 63 (117), 64 (70), 65 (52), 34 (217), 35 (100), 36 (83).

### Added

- **Desktop native clients.** A native client now has a kind: `mobile` (4.14's, claimed HTTPS redirects on the application host and app association files) or `desktop`, for desktop apps (Windows, macOS, Linux). A desktop client registers 1–4 loopback paths, rendered as the redirect URIs `http://127.0.0.1<path>` with no port: the app binds a listener on `127.0.0.1` on any free port, signs the person in through the system browser with PKCE `S256`, and receives the code there (RFC 8252 §7.3; Authelia 4.39.28 compares a loopback redirect without its port and refuses `localhost`, `[::1]` and `https` loopback, verified in Docker). It has the same token broker, grants, rotation, reuse detection, standing checks, revocation per device and sign-in events as a mobile client, and the agent half receives the same `user` caller. A desktop client writes no association files and adds no location to the host. A host holds at most one client of each kind (migration `0025` rebuilds `native_clients` with `kind` and `loopback_paths_json`; every existing client becomes `mobile`). `POST /api/native-apps` takes `kind` (`mobile` when absent), the kind cannot change; the panel's Native Apps page, `lamaste-server native-apps create --kind desktop --loopback-path <p>`, the audit and Gatekeeper's projection carry the kind. Design: `packages/core/docs/desktop-native-clients-design.md`; reference: [Native Apps](packages/core/docs/04-api-reference/native-apps.md).

Tests: three-VM spec 71: a desktop client on a plugin's site, the code on the app's loopback listener with its state, the exchange (another port: `invalid_grant`), the agent half's caller, rotation, reuse and revocation from the panel, a mobile client beside it on the same host, and redirects the client does not hold (another path, `localhost`, `[::1]`, the host) refused at authorization.

- **A key directory for an agent half, apart from its data.** An agent half whose manifest sets `agent.service.keysDir: true` gets `/var/lib/lamalibre/app-keys/<route>` (0700, its account's), named `LAMASTE_APP_KEYS_DIR` in its unit and writable there. It is a sibling tree of the data directories, so `/var/lib/lamalibre/apps` can be backed up without the keys that sign for or unseal what the data holds. The directory is made at install (taken back if the install fails), kept across versions and on removal, made again before a unit that names it starts, and deleted by a purge through its own root-only trash. A key directory with no owner record is never taken over. The app host helper speaks protocol 4. `apphostProtocolFor` now takes the agent half's spec and requires 4 only for a half that asks for a key directory; halves that do not ask install with the helper they used before. `keysDir` is in the approval digest only when `true`, so every existing digest is unchanged. An update that adds it is never auto-approved (`agent-half.keys-dir`). The approval preview, the CLI and the Plugins page show the directory, and retained-data records and purge confirmations name it. [App Host](packages/core/docs/04-api-reference/app-host.md#key-directory) says what to back up: `apps/`, never `app-keys/`, never both together. A whole-disk copy still holds both; only key wrapping closes that.

Tests: core and serverd `agent-half-contract.test.js` (the path, protocol 4, the spec, `agentHalfOf`, the preview, the digest written out by hand with and without a key directory), `agent-half-staging.test.js` (auto-approve withheld when one is added, not when one is given up), agent CLI `lamaste-apphost.test.js` (the spec line, the unit, install, activate across versions with and without one, made again when gone, kept on remove, purged through its own trash, a failed install taking it back, no takeover without an owner record, the twin paths, the spec line the agent sends). Three-VM spec 70: a half without a key directory, an update that asks for one (withheld from auto-approve, then approved), the directory as made and as systemd applies the unit, the key kept on unhosting and found again, and deleted by a purge.

## [4.14.3] - 2026-11-18

Run on rodeo 2026-11-17/18 on fresh VMs, the candidate on a development Feria only: upgrade `01` from the released 4.14.2 tarballs 122 of 122, three-VM 69 of 69 (3847 assertions, spec 20's old skip), single-VM 43 of 43 (2133, the 5 old one-VM skips).

### Security

- **nginx no longer logs query strings.** Every server block the relay renders now carries `access_log /var/log/nginx/access.log lamaste_noquery;`, replacing Ubuntu's http-level `combined` log for it: the same file and the same line shape, but the request's path without its query, no referrer and no client-chosen Basic username. A plugin that carries an identifier, a search or a single-use code in a query no longer has it kept for two weeks. The format and a `$lamaste_request_path` variable come from a new http-level file the installer writes, `/etc/nginx/conf.d/lamalibre-lamaste-request-privacy.conf` (root, 0644, `nginx -t` with rollback) — on a fresh install before the first vhost, on a redeploy before the panel stops. `lamaste-priv` accepts that one `access_log` at server level, `off` in a location, never `log_format`, and refuses any vhost that sets a `$lamaste_` variable (a `map` target, an `auth_request_set`, a named regex capture).
- **Authelia is no longer asked about query strings.** Authelia logs the URL of every refusal of a signed-in user to its log file. The locations that ask it directly (protected static sites, the sign-in host's change-password page, the desktop's `/api/user-access/authorize`) and Gatekeeper now send it the URL without its query; Gatekeeper keeps the whole URL for its own checks.
- **One sign-in redirect, query intact.** Every page without a session — tunnels, web-surface shells, protected static sites, the portal's change-password page, the desktop's authorize — now goes to Gatekeeper's new `/authz/sign-in/<domain>/<host>`, which redirects to the domain's sign-in with the whole URL percent-encoded as `rd`. Before, tunnels and web surfaces wrote `rd` unencoded, so an `&` in the query was lost on return. A user surface's API keeps its JSON `401`.
- **Gatekeeper is now required for signing in.** The sign-in redirect of protected static sites, of the auth portal's change-password page and `/api/user-access/authorize`, of tunnels and of web-surface shells is Gatekeeper's: while it is down, a visitor without a session gets nginx's `502` there instead of the sign-in page (tunnels and shells already needed it to authorize). The redeploy therefore starts Gatekeeper whenever it installs it, not only when it was running before — before the panel, best effort, never in the way of the panel's restart — and its last step proves Gatekeeper ready by its health endpoint. A Gatekeeper that is masked, will not start or does not answer fails that step with a clear message (the panel keeps running); one disabled at boot is started and reported.

### Added

- **The panel says when queries may still be logged.** After its start-up reconcile and every 10 minutes the panel checks the installer's file and every enabled `lamalibre-lamaste-*` vhost; a missing or changed file, or a vhost without the relay's access log, is audited (`relay.request-privacy.degraded`, naming the vhosts) and notified to the administrators, again when it changes and daily while it lasts; its return is audited. `GET /api/system/stats` carries its status as `requestPrivacy` (`status`, `checkedAt` — never the vhosts' names: agent certificates with `system:read` read that route). A restart while nothing changed tells nobody again: each audit carries a `noticeKey`, and the HTTPS catch-all's notice works the same way. The reconcile's log line marks each vhost it left as it was that keeps the combined log (`logsQueries`).

### Changed

- **What the upgrade rewrites.** The panel's start rewrites each vhost it manages that it can render from its state (chisel's `tunnel.<domain>` vhost is now among them — before, it was written only at onboarding), and the redeploy refreshes the installer's own sites (IP panel, port-80 redirect, 443 catch-all). A vhost the reconcile leaves as it is, an orphan or a failed refresh keeps the combined log, and the notice above names it.
- **Logs written before the update are not scrubbed.** Existing lines of `/var/log/nginx/access.log` and its rotations keep their queries and referrers until logrotate drops them (Ubuntu's default: about 14 days); remove `/var/log/nginx/access.log.*` by hand to be rid of them sooner.
- **Residual:** nginx's error log has no format. It still records the request line, query included, and the referrer on an upstream error (a tunnel down, a backend that does not answer) and on a request `limit_req` rejects — including the desktop's `/api/user-access/authorize?challenge=…&nonce=…`. Documented in the security model; the error log's level is unchanged.

### Fixed

- **The peers SDK never logs an application error's message.** When a listener given to `peers.onEdgesChanged` threw, `createPeers` logged the error's message as a string field, which a process logger that redacts only `Error` objects prints as it stands. It now logs the plugin and the error's class (`{ plugin, error: 'TypeError' }`), as every other line of the SDK and of `peerRoute` already did (checked: none other logs a message). Test: core `peer-channel.test.js` (a throwing listener's message reaches no log line).

## [4.14.2] - 2026-11-17

Run on rodeo 2026-11-16 on fresh VMs, the candidate on a development Feria only: three-VM 01 (55), 58 (52), 60 (41), 61 (35) passed; 59 failed 4 of 44 once (a call on a user's behalf found the consumer's channel not attached yet) and passed 44 of 44 on its rerun; 69 failed one assertion of 65 (the spec read the consumer's events while it was stopped — fixed) and passed 62 of 62 on its rerun.

Rerun on rodeo 2026-11-16 on fresh VMs after the fixes for aborted and cut-short peer answers, the rebuilt candidate on a development Feria only: three-VM 01 (55), 31 (45), 40 (121), 58 (52), 59 (44), 60 (41), 61 (35), 69 (65) — 458 assertions, none failed or skipped.

### Added

- **A provider renews its event stream after a restore.** `renewPeerOutboxStream(db)` (`@lamalibre/lamaste/agent`) and `outbox.renewStream()` give a provider's outbox a new stream id. A restored database (from a backup, a copy, a snapshot rollback) takes the outbox back to the backup's stream id and gives out again the `seq` values it had given after the backup. A consumer that was away until new events carried the head past its cursor then continued from reissued values and never saw the events in between — silently. With a new stream id, every consumer's next pull is answered the gap `stream_changed` at the head, whatever its cursor, and `onGap` reconciles. The new stream begins at the head (`horizon` raised to it); events are neither deleted nor renumbered. `renewPeerOutboxStream` works on a connection with no outbox open, so a restore step can run it while the agent half is stopped; it answers null for a database without an outbox. Both run in their own `BEGIN IMMEDIATE` and refuse to run inside the application's transaction. A pull held open answers at once when the stream changes. Against relays from 4.13 on, a consumer behind the restored head gets the gap with no relay update: the relay's events path already answered another stream id with `stream_changed`.

### Fixed

- **A consumer whose cursor is past the provider's head is answered `stream_changed`, not `502`.** The outbox answered such a pull with `to` at the consumer's cursor, past its own head, and the relay refused any answer with `to` past the head as malformed (`502 provider_unreachable`). The `stream_changed` the relay's events path has for that case was never reached. Such a cursor happens after a provider's database is restored with nothing written since. The outbox now answers `to` at its head, and answers at once instead of holding the pull. The relay reads either answer as the head, so a 4.14.2 relay serves a provider half from before it too. On the cursor's own stream (a restore without renewal), the relay also sets the consumer's floor to the provider's head (`recordEventFloor` option `reset`): left above it, as when a gap was given after the backup, every pull from the gap's resume point was below the floor and answered a gap again, without end. On a relay before 4.14.2, the consumer retries until the provider's head passes its cursor.
- **The SDK backs off on gaps one after another.** A consumer's events loop pulled again at once after every gap, so a provider whose stream kept changing cost a reconcile per pull with no pause. Gaps answered with no events pull between them now back off as failures do (1 s, doubling to 30 s).
- **A peer call aborted after its answer began no longer returns a truncated body.** Aborting a call through its `signal` closes its stream with `CANCEL`, which ends the readable side without an error: `buffer()`, `text()` and `json()` resolved with the bytes received so far, and a prefix that parsed as JSON came back as the answer. They now reject with `PeerCallError` `aborted` (the call's signal) or `truncated` (any other reset before the provider ended the body; a provider failing mid-body had rejected with a raw HTTP/2 error), and a call aborted before its answer rejects with `aborted` instead of `relay_unavailable`. `response.finished()` (new) tells a caller reading `body` itself whether the provider ended it.
- **The relay and the channel end an unfinished answer with a reset a client can see.** A stream ended by `destroy()` without an error is reset with `NO_ERROR`, which the other side reads as the clean end of its body. The relay ended answers that way when a call was no longer allowed (access, grant or delegation gone, the hour's limit), when it failed after the headers, and when a provider's body went idle; the half's SDK and the relay dropped a channel that way when it stopped answering PINGs. The consumer then received a prefix of the answer as the whole of it. Both now reset with `INTERNAL_ERROR` (core `resetAnswer`, used by the forwarding core and the peer gateway), so the consumer's read rejects with `truncated`. The abort listener a call adds to its `signal` is removed when the call's stream closes.
- The outbox answers each pull from one read snapshot, so a renewal or a prune committing during a pull can no longer pair one moment's head with another's stream or horizon (refused by the relay, one `502`). `renewPeerOutboxStream` reports the nesting mistake only for a call inside the application's transaction; anything else (the database busy) is SQLite's own error.

Tests: core `outbox-retention.test.js` (renewal, a held pull, inside a transaction, a restore script with no outbox open, `to` never past the head), `peer-channel.test.js` (a provider restored while the consumer is away: the silent loss without renewal, `stream_changed` with it, behind and ahead of the head; without renewal, ahead of the head with the floor above it: one gap, then events), `peers.test.js` (the relay's reading of an answer for a cursor past the head), `peer-channel.test.js` (a call aborted before and after its headers, a provider failing mid-body, an answer the relay ends because the call is no longer allowed, a channel dropped for an unanswered PING while an answer streams: the helpers and `finished()` reject), `outbox-retention.test.js` (a busy database); serverd `peers.test.js` (a floor reset); three-VM spec 69 (the provider's database restored on its agent while the consumer is away, copied by the plugin's account, the restore step run as that account under its unit's protections: without renewal, with renewal behind the head, with renewal ahead of it, and without renewal ahead of it with the floor above).

## [4.14.1] - 2026-11-16

Run on rodeo 2026-11-11/12 on fresh VMs, the candidate on a development Feria only (0.5.0, `@example` hosted for spec 62): upgrade `01` from the released 4.14.0 tarballs (byte for byte the hosted release) 117 of 117; three-VM 68 of 68 (3775 assertions; spec 20's old skip; the peers specs 58–61 and the app-plugin regressions 31, 33, 38, 40, 42 among them); single-VM 43 of 43 (2133 assertions; the 5 old one-VM skips; spec 44 new).

### Security

- **The relay refuses unknown hostnames over HTTPS.** Before this, nginx answered a name that no server block names with its first 443 server. That happens for a typo under a wildcard DNS record, or for any name pointed at the relay, and the client got that site's certificate and its sign-in redirect. create-lamaste now installs a port-443 catch-all, `lamalibre-lamaste-https-default`: `listen 443 ssl default_server`, `ssl_reject_handshake on`, `return 444`, the same listen as the relay's vhosts, and no certificate. Fresh installs, redeploys and Panel Updates install it, checked with `nginx -t` and the previous state restored on failure. It is skipped, not fatal, when another site already owns port 443's default server. `lamaste-priv` refuses `default_server` and `ssl_reject_handshake` in any vhost the panel writes, and refuses both catch-alls' names for every action. A disabled tunnel's or a deleted site's name is now refused the same way: its vhost is not linked, so no site serves it, where before another site's certificate and sign-in answered it. Port 80 is unchanged: an unknown name is redirected to `https://` on the same name and refused there, and certbot's HTTP-01 still uses port 80's default server. The catch-all carries the relay's TLS settings (core `RELAY_TLS_DIRECTIVES`). nginx settles the protocol version with the socket's default server before SNI, so these are every name's floor, and serverd's `nginx-vhosts.test.js` holds every generator to the same `listen 443 ssl;` and TLS lines. `lamaste-priv` accepts only `listen 443` (no `[::]:443`). The installer skips the catch-all only when nginx reports another default server for that port (`isDuplicateDefaultServer`); any other failure fails the step. **The panel says when it is not in place** (`lib/https-catch-all.js`): at start and every 10 minutes it reads the enabled site (`installed`, `missing`, `changed`, `unreadable`). Anything but `installed` is audited (`relay.https-catch-all.missing`), notified to the administrators as critical when it starts and daily while it lasts, reported as `httpsCatchAll` on `GET /api/system/stats`, and shown as a warning on the Dashboard. Its return is audited (`relay.https-catch-all.restored`), across restarts too. Tests: create-lamaste `https-default.test.js` (the rendered site, the skip rule, and real handshakes against nginx: the known name served, over TLS 1.2 too, an unknown name and no SNI refused); serverd `https-catch-all.test.js` and `nginx-vhosts.test.js`; server-ui `https-catch-all.test.js`; single-VM spec 44 (now also the notice: the link removed, the panel restarted, notified, audited, put back); the upgrade suite's `01` section 7.

- **Peer callers are verified before the body is read.** `peerRoute` (`@lamalibre/lamaste/agent`) now verifies the `peer` caller, checks its endpoint and runs every other check in the route's own `onRequest` hook, so Fastify reads and parses a request body only after the request passed. The assertion is verified once per request. The verifier burns its nonce on every `verify()`, so a second check of the same request was refused as a replay, and a plugin could not verify in `onRequest` itself. A `/peer` route fails its registration if it lost its own `peerRoute()`'s `onRequest` or `onSend` hook (for example, overridden by a spread), runs a hook before that `onRequest`, or carries another `peerRoute()`'s hooks. To add hooks of your own, pass arrays with peerRoute's `onRequest` first. A verifier that cannot verify yet (no configuration) answers `503` before the body. A refusal of a request that carries a body (401, 403, or `peerSurface`'s 404) answers `Connection: close`, so Node closes the connection instead of reading the rest of the upload to keep it open.

### Added

- `peerRoute(handler, { scope })`: the scope, or scopes, the route serves. A call made under another scope gets 403 before its body is read.
- `peerCallerOf(request)`: the verified peer caller, available to the provider's own hooks from `preParsing` on.
- **A consumer's own edges.** `peers.edges()` returns `{ known, confirmedAt, consumes }`, with one entry per scope the half's approved version consumes: `{ scope, provider, major, required, events, effective, reason }`. `peers.onEdgesChanged(listener)` reports every change. A plugin that may use one of several providers now knows which one is granted without calling, and without reading the relay's refusal order. The half reads the list over its own peer channel (`POST /.lamaste/edges`) on every attach, then holds one request. The relay answers it when the list changes (woken by any change to the effective edges or by its tick), when a newer read from the same consumer replaces it, or after 25 s. The digest is an opaque change token, so a newer relay may add fields. serverd computes the list with `edgesOfConsumer` in `lib/peers.js`. Core adds `peer-edges.ts`: `PEER_CHANNEL_EDGES_PATH`, `PEER_EDGE_REASONS`, `peerEdgesAnswer`, `parsePeerEdgesRequest` and `parsePeerEdgesAnswer`. The gateway takes the new options `edges` and `onEdgesChanged`.

## [4.14.0] - 2026-11-11

Lamaste's `@lamalibre/*` packages come from the hosted Feria, `https://feria.codelama.com.tr/`, and no longer from npmjs, frozen at 4.12.0. Every path that installs or checks Lamaste itself names that registry for the `@lamalibre` scope; a release publishes the tag's own packed tarballs to Feria and keeps them on the GitHub Release as the durable copy.

Native apps on the user surface: a mobile app signs a person in through the relay's sign-in and calls the agent-hosted plugins of one host with a bearer token, checked exactly as a browser session is, with credentials that end when the person's standing ends. Design: `packages/core/docs/native-apps-design.md`; reference: `04-api-reference/native-apps.md`.

Mail: a relay sends mail — invitations, a "Reset password" link on every sign-in page, "your password changed" notices and Authelia's one-time codes. Hosts whose provider blocks outbound SMTP (DigitalOcean does on accounts made since mid-2022) send over HTTPS through the **Gmail API** as one Google Workspace mailbox; others may use any **SMTP** server. People can now reset a forgotten password (a link by mail **and** a current authenticator code) and change their own while signed in. Design: `packages/core/docs/mail-design.md`; guide: `02-guides/mail.md`; reference: `04-api-reference/mail.md`.

### Added

- **Native clients** — `GET|POST /api/native-apps`, `GET|PATCH|DELETE /api/native-apps/:clientId`: one OIDC public client (`lamaste-native-<slug>`) per application host, rendered into Authelia with PKCE `S256` required, authorization code and refresh tokens, the host's audience, access tokens of 5–15 minutes, idle and absolute grant lifetimes (default 30 and 90 days), two factors for the domain's members and the external members granted the host.
- **The token broker.** The domain's token and revocation endpoints (`auth.<domain>/api/oidc/token`, `/api/oidc/revocation`) pass through the panel: native clients' requests follow Lamaste's rules — refresh tokens rotate, a reused one ends the whole grant (after a 30-second window for a lost answer), lifetimes and the person's standing are checked at every refresh — and everything else reaches Authelia byte for byte.
- **Grants** per person and device: `GET /api/native-apps/:clientId/grants`, `DELETE …/grants/:grantId`, `POST …/grants/revoke`, `GET /api/users/:username/native-grants`. A grant ends when its person is disabled, removed or erased, leaves the domain, loses every role on the host's plugins or the host's grant, and when its client or host goes.
- **Bearer tokens on the user surface.** `Authorization: Bearer <JWT>` on `/api/<route>/app/*`: Gatekeeper verifies the token (issuer, audience, the host's client, lifetime) and applies a session's checks; the panel admits only tokens its broker saw issued for a live grant and forwards the same `user` caller. A refused token: `401 { "error": "invalid_token" }` with `WWW-Authenticate`.
- **App association files**: the host serves `/.well-known/apple-app-site-association` (claiming only the redirect paths) and `/.well-known/assetlinks.json` from the client's settings, and a fallback page at each redirect path.
- **Application hosts**: a plugin's site can serve other plugins' user surfaces (`PUT|DELETE /api/plugins/:name/web-surface/routes/:route`), and a tunnel can serve a plugin another agent hosts when bound `crossAgent: true` — confirmed per route for the two agents as they are, lapsing when the tunnel or the plugin changes agent.
- **Sign-in events**: a plugin whose identity block declares `signInEvents: true` receives its users' native sign-ins (user, time, client) at `POST /admin/identity/sign-ins`; `createSignInEventsHandler` in `@lamalibre/lamaste/agent`.
- Panel **Native Apps** page, a person's devices on Users, Joined plugins on a web surface, the cross-agent confirmation on Tunnels; CLI `lamaste-server native-apps …`, `users native-grants`, `plugins web-surface <name> join|leave`, `tunnels bind-user-surface --cross-agent`; `AdminClient` and desktop commands; core `@lamalibre/lamaste/native-apps`.
- **One source of truth for the registry**: `LAMALIBRE_REGISTRY_URL` in core `branding.ts`, its twins in the desktop's `branding.rs` and in `lamaste-priv`, tested against one case table (`core/lib/test/fixtures/lamalibre-registry-cases.json`). The rule (core `lamalibre-registry.ts`; `resolveLamalibreRegistry` in `/agent` and `/server`): npm's own `@lamalibre:registry` wins (a development Feria, as `feria-server setup` writes it); one naming a public registry (`registry.npmjs.org` and its mirrors) is refused with `lamalibre_registry_refused`; otherwise the hosted Feria. The choice is passed to npm explicitly (`npm_config_@lamalibre:registry` or `--@lamalibre:registry=`), never left to npm's default registry. `LAMALIBRE_REGISTRY_FLAG` for printed commands.
- **Release CI publishes what it packed.** `release.yml` packs every release package at the tag (`.github/scripts/pack-release.mjs`: npm's integrity checked against the bytes, the `package.json` inside against the name and version) and attaches the tarballs and `release-manifest.json` to the GitHub Release; it then calls `feria.yml`, which publishes those assets through the existing GitHub OIDC login (`publish-to-feria.mjs`: the manifest must list exactly the release's packages, every tarball must match its integrity, a version Feria holds with other bytes is never replaced, Feria must report the same integrity afterwards; `latest`, or `release-<major>.<minor>` for a patch of an older line, `next` for a prerelease). `feria.yml` runs by hand on a tag to publish a release again or check one (`dry_run`).
- Rodeo: three-VM 68, single-VM 43 and upgrade 01's section 6 resolve the rule on the VM and read npm's cache index and debug logs of every user on every VM: `@lamalibre` requests to the development Feria, none to a public registry or the hosted Feria. The tier `node-ready` also routes `@lamalibre` in npm's global npmrc, so the panel's and agents' service accounts follow it.
- **A mail transport** for the relay, and optionally per domain: `gmail-api` (a Web OAuth client of an Internal consent screen, scopes `gmail.send openid email` only; consent through `POST /api/settings/mail/google/start` and Google's return to `https://auth.<primary>/mail/google/callback`, PKCE and a single-use state) or `smtp` (implicit TLS or STARTTLS, AUTH, certificates always verified, `caPem` for a private CA — trusted for that transport alone). Each is checked before it is stored and every six hours. `GET|PUT|PATCH|DELETE /api/settings/mail`, `…/test`, `…/resume`, and the same under `/api/domains/:name/mail` (`PUT …/mail/sender`: a domain's own sender over the relay's transport). Secrets are never answered, logged or passed in arguments.
- **The sending budget.** Counted per sending account over a rolling 24 hours: at most 90 % of the transport's daily limit (default 500 — Google Workspace's trial limit), shared: Authelia's mail and password-changed notices 40 %, reset mails and delegated invitations 40 %, each counting its own, and the rest (at least 20 %) reachable by administrators' invitations and test mails alone — a flood of resets cannot silence Authelia's codes or administrators' invitations. Reset mails 20 an hour per domain; per user none while the last link is live and under 10 minutes old, 3 an hour, 5 a day; per client 5 starts in 15 minutes (IPv6 by /64). 3 new links a day per invitation (`reissue_rate`), 100 invitations a day per delegated inviter (`invitation_daily_rate`). `mail.budget.warning` at 70 %, `mail.budget.exhausted` per share, `mail.budget.reset-cap`, `deferred-budget`; every cap notified once. Only a provider's **daily** limit rests the account (until its `Retry after`, at most 24 hours; `mail.transport.limited`, `…/resume`); Gmail's per-second rate limits are retried with backoff, and an SMTP refusal of one recipient concerns that message. Sends through one account are queued, the Gmail API's at most one a second.
- **Authelia's mail through the panel.** Authelia's notifier submits to the panel's listener on `127.0.0.1:9295` (implicit TLS from a local CA name-constrained to `lamaste-mail.localhost`, AUTH with a password referenced by a template line, the relay's sender and one recipient only, 30 in 10 minutes and 5 an hour per recipient, authentication within 5 seconds), which delivers through the relay's transport: Authelia's one-time codes now arrive. Without a transport it writes to a file, as before; a port another program holds is retried every minute and Authelia moved to its file only after 5 minutes.
- **Forgot password** on every sign-in portal: `https://auth.<domain>/reset` and `POST /api/account/reset/start|lookup|finish`. The start answers alike whatever it found; the link (30 minutes, single use, in the URL fragment) and a current TOTP code set a new password — checked by `lamaste-priv authelia-user verify-totp`, a code never accepted twice. A user without an authenticator is told to ask an administrator; **members of `admins` never reset by mail** (the same answer, no mail). Each portal links its own reset page (none where the domain cannot send), in the domain's language and brand.
- **Change password** while signed in: `https://auth.<domain>/account/password` and `POST /api/account/password` — the page behind Authelia's two-factor forward auth, the API behind Gatekeeper (`/authz/account/<domain>`), which vouches for the user with a relay assertion (never `Remote-User`); the current password always checked; every portal links it. After a reset or a change the relay ends the sessions it holds for the user (desktop sessions, registry tokens, Gatekeeper's cache).
- **Invitations by mail**: answers and listings carry `mail: { status }` (`sent`, `failed`, `not-configured`, `deferred-budget`). An administrator's invitation takes `mail` (default: mailed unless it grants `admins` or a `feria-*` group; `mail: null` when not mailed). **A delegated invitation's link goes by mail only** where its domain can send — the inviter never sees it — and is shown, as before, where it cannot. **A new link**: `POST /api/invitations/:id/reissue` (`{ mail }`) and the inviter's `POST /api/delegated-invitations/:route/:id/reissue` — the old link dead; the inviter's page has a **New link** button. Names that read as a link or a host name are refused (`looksLikeLinkOrHostname`).
- **`emailDeliverable`** on `GET /api/users`; the Users page marks people who cannot reset their own password.
- **Panel:** Settings → Mail (Google connect, SMTP, test mail, budget, resume) and Domains → Mail. **CLI:** `lamaste-server mail show|set-smtp|google|sender|limit|test|resume|clear`, `domains mail <domain> …`, `invitations create <username> <email> … [--mail|--no-mail]`, `invitations reissue <id> [--mail|--no-mail]`. **Desktop:** the matching `admin_*` commands.
- **Audit:** `mail.transport.set|cleared|limited|resumed|down|up`, `mail.budget.warning|exhausted|reset-cap`, `mail.sent|failed`, `mail.submission.refused|recovered`, `account.password.reset-requested|reset|changed`, `invitation.reissued` — never an address, token, password or secret.

### Changed

- **A refusal of the sites API carries its `code`** beside `error` and `details` (create, update, delete, DNS verification) — e.g. `MAIL_SENDER_HOST` for the host the relay's mail is sent from.
- **A bound user-surface route that is not served is answered by the relay** (`503` JSON), no longer sent down the tunnel.
- **Manifests may not declare an OIDC client `lamaste` or `lamaste-*`**: that namespace is Lamaste's own clients'.
- `native-apps` is a reserved API prefix.
- **The token and revocation endpoints take only forms** (`application/x-www-form-urlencoded`, not content-encoded), for every client: Authelia also reads `multipart/form-data`, which would have let a native client's refresh pass the broker unseen.
- **A tunnel with a native client cannot be made public** (`409 native_client_conflict`), and its backend never receives `Authorization` nor sends a `WWW-Authenticate` back.
- **`create-lamaste`**: every `npm install` (panel server, `lamaste-server` CLI, server-ui build, Gatekeeper) routes `@lamalibre` by the rule (`lib/registry.js`, resolved once per run). **The redeploy deploys the panel server from its own `vendor/`** like the full install (`deployServerdPackage`): `create-lamaste@<version>` now installs exactly `<version>`, where it used to `npm pack @lamalibre/lamaste-serverd@latest`. The version step shows installed → this installer's version and the registry; the redeploy summary names the version it installed.
- **The panel's Update action**: `lamaste-priv self-update` runs `npx --yes --@lamalibre:registry=<root's choice> @lamalibre/create-lamaste@<version> --yes`, and refuses a root npmrc routing `@lamalibre` to npmjs.
- **Plugin installs, updates and update checks without a registry credential** — the panel's (`withRegistryUserconfig`), the agent CLI's and agent daemon's, the local plugin host's (`withInstallNpmrc`), core server `installPlugin` — route `@lamalibre` by the rule; npmjs in npm's configuration refuses before npm runs. With a credential nothing changes.
- **Cloud SDK**: the provisioner and updater run `npx --yes --@lamalibre:registry=https://feria.codelama.com.tr/ @lamalibre/create-lamaste@<version>` over SSH (`installerCommand`, plain versions only).
- **Desktop**: the daemon installers, the local plugin host install (now `--ignore-scripts`), the `lamaste-agent` install, the desktop-app installers and the panel update check resolve the registry; the hardcoded development registry (`--registry http://127.0.0.1:4873`, which routed every package through it) is gone — npm's configuration is the development override.
- Install instructions everywhere (README, docs, installer help and summary, repair messages, agent hints) carry `--@lamalibre:registry=https://feria.codelama.com.tr/`.
- **Port 9295 is reserved** (`RESERVED_TUNNEL_PORTS`); `account` is a reserved API prefix.
- **A sending subdomain is no web host**: once a sender's domain under one of the relay's domains carries mail records, tunnels, sites and aliases refuse that hostname (`MAIL_SENDER_HOST`), and a sender is refused on a hostname something serves (`mail_sender_host_taken`).
- **Every sign-in portal links `/brand.css`**: a domain with neither brand nor language gets a stock stylesheet carrying the change-password link's rules.

### Removed

- `.github/scripts/mirror-to-feria.mjs`, which copied releases from npmjs to Feria.

### Upgrade notes

- **Every auth vhost and every user-surface host's vhost is rewritten** at the panel's start (the token endpoints, the bound routes' locations).
- `state.db` migration `0023_native_apps.sql`.
- **Approvals stand**: `identity.signInEvents` enters the digest only when `true`.
- **npmjs is frozen** (2026-11-10): its last Lamaste release is 4.12.0; 4.13.0 and later are on the hosted Feria only. No final release goes to npmjs.
- **A relay or agent on 4.13 or older** updates through code that asks npmjs. Map `@lamalibre` once in npm's global configuration — `sudo npm config set --location=global @lamalibre:registry https://feria.codelama.com.tr/` — then use the panel's **Update** (relay) or `sudo npm install -g @lamalibre/lamaste-agent@4.14.0 && lamaste-agent update` (agents). Or run the redeploy once as root with `--@lamalibre:registry=https://feria.codelama.com.tr/`; a DigitalOcean server the Desktop App provisioned can be redeployed by the 4.14 cloud CLI (`lamaste-cloud update`). See `05-operations/upgrades.md`, "Upgrading to 4.14".
- A machine whose npm configuration names npmjs for `@lamalibre` now stops installs with an error saying to remove the line.
- **Nothing changes until a transport is set.** Authelia keeps its file notifier, no reset link is shown, invitations answer `not-configured` with their link as before.
- **Every domain's sign-in rendering and auth vhost is rewritten once** at start (the new pages, the account locations, the index filters). `lamaste-priv` gains `authelia-user verify-totp` and accepts `access_log off` (only `off`) in a location — the consent callback is not logged.
- **A tunnel on port 9295** (possible only from before 4.14) is left where it is; the mail listener refuses to start and the administrators are told until it moves.
- **create-lamaste** makes `/etc/authelia/certs` (2750 `lamaste:lamaste-authelia`) on install and redeploy.
- **Authelia's own password reset and change stay off**: the panel remains the only writer of `users.yml`; Authelia's portal only links Lamaste's page (`password_reset.custom_url`).
- **Authelia's sessions** and the OpenID Connect tokens it issued stay open after a password change until they expire (Authelia cannot end them); an administrator's disable and enable ends them.
- **The sending mailbox must be dedicated**: no delegates, no human use, no IMAP — its Sent folder keeps every live link. Compromise of the `lamaste` account yields the Google refresh token or the SMTP password (recovery: revoke the app at Google, rotate the password, `mail clear`).
- **create-lamaste** refuses to re-own a file with a second hard link or a foreign owner in a directory the panel writes.
- **Downgrading below 4.14** needs `lamaste-server mail clear` first: an older panel does not know Authelia's second `{{ secret }}` template line.

## [4.13.1] - 2026-11-11

### Fixed

- **A burst of revocations no longer leaves every tunnel down.** Each revocation (a plugin uninstalled, a tunnel disabled, a credential rotated) restarts chisel, and systemd's default start limit (5 starts in 10 s) put chisel in `failed (start-limit-hit)` after a few uninstalls in a row. `try-restart` leaves a failed unit alone and nothing noticed, so every tunnel on the relay stayed dark until someone ran `systemctl reset-failed chisel` by hand. Now:
  - the chisel unit has no start rate limit (`StartLimitIntervalSec=0`, as the Authelia unit already had; crash loops stay bounded by `RestartSec=5`);
  - the panel coalesces its chisel restarts: requests within 500 ms share one restart, restarts start at least 2 s apart, and the restart answering a revocation always starts after it, so nothing revoked stays live;
  - starting chisel resets a failed unit first (new sudoers line `systemctl reset-failed chisel`), and once start-up reconciliation has succeeded the panel checks every 30 s for a failed chisel, reconciles (authfile re-rendered, failure reset, chisel started) and notifies the administrators. A chisel stopped on purpose, or held down by a failed reconciliation, is left alone.

### Upgrade notes

- The Panel Update (create-lamaste's redeploy) rewrites the chisel unit and the sudoers file. A relay whose chisel is already failed is recovered when the updated panel starts.

## [4.13.0] - 2026-11-10

Calls and events between app plugins: an application made of many agent-hosted plugins — a few platform plugins (a directory, audiences, notices, media, search, reporting) used by many domain plugins, on one agent or several behind one relay — lets their agent halves call each other's declared endpoints, on their own or on behalf of the person they serve, and receive each other's events, only along the edges a shelf grants. Design: `plugin-development/design/agent-hosted-app-plugins.md`, _Slice 8 as planned_; reference: `packages/core/docs/04-api-reference/peers.md`.

Trusted publisher scopes: an administrator can trust a second npm scope whose publisher they trust as much as Lamalibre, so its plugins install, update and run like `@lamalibre` ones — on the relay, on agents (which follow their relay's list) and in the desktop's local plugin host (its user's own list). Everything else stays refused; third-party plugins still wait for sandboxed plugin UIs. Design: `packages/core/docs/trusted-publisher-scopes-design.md`; reference: `04-api-reference/settings.md#trusted-publisher-scopes`.

### Added

- **The manifest's `peers` block** (core `peers.ts`, `PeersBlockSchema`; only with `hosting: "agent"` and an `agent` block): the scopes a plugin **provides** (`<route>:<name>` of its own route — description, API `majors`, endpoints on its agent half's `/peer` surface with literal, `:name` and final `*` segments and per-endpoint majors, event types) and **consumes** (`required`, `reason`, the `major` it speaks, the events it subscribes to). The endpoint matcher (`matchPeerEndpoint`) reads the raw path, case-sensitively, literal segments byte for byte, and refuses unsafe segments. In the approval digest only when declared; an update that widens the block (`peers.changed`) or ends what a granted consumer relies on (`peers.breaks`) waits for an administrator, never auto-approved; `pendingUpdate.peers` is `{ before, after, diff, breaks }`.
- **Applied shelves** (`state.db` migration `0022`, serverd `lib/peers.js`): `PUT /api/peers/shelves/:shelfId` with a shelf manifest's `scopes` block replaces that shelf's edges (admin only; `409 not_declared`, `major_mismatch`, `cycle` among required edges across every shelf; edges naming plugins not installed yet kept as pending), `DELETE /api/peers/shelves/:shelfId`, `GET /api/peers` (shelves and their edges, `effective` or `pending` with the reason, the plugins' declarations, the effective edges with their subscription epoch, channels, readiness). Audit `peer.shelf.applied|removed`. `peers` is a reserved API prefix.
- **The peer channel** (core `server/peer-channel.ts`, agent `peer-client.ts`): the relay dials each consumer's agent half through its internal tunnel (`GET /admin/peers/attach`, `Upgrade: lamaste-peers/1`, the `101` signed by the half), then speaks HTTP/2 with the roles reversed — the half sends its calls as streams. No new port, listener or chisel grant. 64 streams, PING keepalive, reattach with backoff, `GOAWAY` on replacement (a rotated secret) so calls in flight finish.
- **The peer gateway** (core `server/peer-gateway.ts`, serverd `lib/peer-runtime.js`): decides each call — `bad_path`, `hop_limit` (4 hops), `not_granted` (an unknown scope or provider answers the same), `endpoint_not_allowed`, `delegation_invalid`, `user_not_entitled`, `peer_unavailable` (`not_hosted`, `down_tunnel`, `down_app`, `not_ready`, with `Retry-After`), `too_large` — then forwards through the provider's approved request hooks (route patterns gain the `/peer` surface) with a **`peer` caller assertion** `{ peer, scope, major, endpoint, hops, user? }`, valid only under `/peer`. Denials audited `peer.call.denied`, once a minute per consumer, scope and code. The forwarding core moved to `server/forward-core.ts`, shared with the admin and user-surface forwarders and safe over HTTP/2 compatibility objects.
- **On behalf of a person.** A request through a plugin's user surface carries a fresh 5-minute **delegation** (`x-lamalibre-delegation`, HMAC under a relay key in `<stateDir>/peer-delegation-keys.json`, rotated daily) when the plugin calls others. A call presenting it names the person — `{ userId, username, roles }`, their roles in the provider — only to a provider that declares `identity` and whose audience holds them, while they are active and in the audience of the plugin they used; onward only to a provider that calls others itself (depth ≤ 3).
- **Events** (core `peer-events.ts`, agent `peer-outbox.ts`): a provider's transactional outbox (`createPeerOutbox`: `publish` joins the application's transaction, reads on a read-only connection of its own, retention by age with a horizon), pulled by each consumer over its channel (`/.lamaste/events`; one open pull per consumer and scope, `429 too_many_pulls`); the relay checks the edge and the subscription's epoch and fetches from the provider (`POST /admin/peers/events/pull`). A first contact, a new or renewed grant, a new subscription, a replaced provider database or a cursor behind the retention is a **gap** at the head, reconciled by the consumer's `onGap`. The consumer's inbox applies each event in the transaction that moves its cursor (at least once, in order per scope, idempotent).
- **Peer readiness**: `GET /admin/peers` (`{ protocol: 1, consumer, outbox, inbox }`) asked after hosting, update, approval and each health transition to up; nothing is sent to a half that did not answer for its installed version.
- **The SDK** in `@lamalibre/lamaste/agent`: `createPeers` (`attach`/`handleUpgrade`, `call`/`json` with `onBehalfOf`/`from`, typed `PeerCallError`, `on(scope, type, handler)`, `onGap`), `peerSurface` (fails closed for unwrapped `/peer` routes, answers `/admin/peers*`), `peerRoute` (verifies the `peer` caller and binds its endpoint to the route), `createPeerOutbox`, `createPeerAdminHandler`.
- **Panel**: the plugin card's **Peers** section (provides, consumes, edges in and out with pending reasons, channel, readiness), the peers block, diff and breaks in the approval preview, a **Peers** page (applied shelves, channels, remove, apply pasted JSON), and a dialog naming the plugins that rely on a provider before it is uninstalled or unhosted. `AdminClient.getPeers|applyPeerShelf|removePeerShelf`; desktop `admin_get_peers`, `admin_apply_peer_shelf`, `admin_remove_peer_shelf`.
- **CLI**: `lamaste-server peers list|apply <shelfId> --file <scopes.json>|remove <shelfId>`.
- **Hardening from the slice's security review.** Events **floors**: the relay records, per consumer and scope (`peer_event_floors` in migration `0022`), the position each gap told the consumer to resume from, and answers a gap to a pull from below it or for an epoch and stream it gave no gap for — a consumer could otherwise replay an old cursor and read events from before its grant; the grant is checked again after the provider answers a held pull. A **disabled** plugin's edges go pending (`consumer_disabled`, `provider_disabled`), its channel is closed at once and every stream of a consumer that no longer qualifies is refused. **Open answers** end after an hour, a call on behalf of a person when its delegation lapses, and are checked again every 5 s (edge, consumer, person). **Bounds**: 128 calls open per provider (`503 peer_unavailable`, reason `busy`); denial audits keyed without the consumer's made-up scopes, within a per-consumer allowance (`suppressed` counts the rest), the windows bounded. A provider's `host` and `http2-settings` response headers are dropped instead of failing the HTTP/2 answer. `peerSurface` must be registered before any `/peer` route, and a `/peer` route not made with `peerRoute` fails its registration. The approval preview lists the applied edges naming the plugin's route (`appliedEdges`), pending ones a new installation would inherit included. Dependents and `breaks` count edges pending only because the provider is disabled.
- `GET|POST /api/settings/trusted-scopes`, `DELETE /api/settings/trusted-scopes/:scope` (admin; audited as `settings.trusted-scope.added|removed`, announced to the administrators); `lamaste-server trusted-scopes`; the Plugins page's **Trusted publishers** card; `AdminClient.getTrustedScopes|addTrustedScope|removeTrustedScope` (web, desktop).
- Core `trusted-scopes.ts` (`isTrustedPackage`, `assertManifestPackagesTrusted`, `effectiveTrustedScopes`, …) and its Rust twin in the desktop, tested against one shared case table (look-alikes, case, Unicode, aliases).
- `trustedScopes` in `GET /api/tunnels/agent-config` and `scopes` in the agent's brokered registry credential; agents record the list at every sync and restart their daemon when a scope their plugins use is dropped.
- `lamaste-agent trusted-scopes [list] | --local [list | add | remove]`.

### Changed

- **Removing a provider others rely on** — `DELETE /api/plugins/:name` and `DELETE /api/plugins/:name/hosting` — answers `409 peer_dependents` with the `consumers` unless `breakPeers=true` (`--break-peers` on `plugins uninstall|unhost`); `force` never implies it.
- A plugin package, and every package its manifest names (which must be in its own scope), is checked against the trusted scopes at install, update staging, agent-half pinning, push install, mount and bundle serving. The manifest schema takes any well-formed scoped name; trust is the installing relay's or agent's decision.
- A package of an additional scope installs only from a registry that hosts the scope (Feria's `GET /-/feria/scopes`): trusting one needs a registry credential whose registry hosts it, the credential cannot be cleared while additional scopes are trusted, and an agent installs such a package only through the brokered credential. The panel's and agents' install userconfigs route every trusted scope to the registry.
- The local plugin host trusts an additional scope only while the user's npm configuration routes it (https, or http to this machine) to a registry that is not a public one and declares the scope hosted — a Feria (checked when it is added and at every install and update; `scope_not_routed`).
- Agents are brokered only the trusted scopes the relay's registry hosts at that moment; the registry credential's change and removal, and push-install policy writes, are serialised with trust changes; a trust change is audited before it is written.
- Every plugin host (relay, agent daemon, local host) reads the trusted scopes at each mount, bundle request and request to a plugin's routes, so a scope no longer trusted stops being served at once.
- `npm uninstall` runs with `--ignore-scripts` everywhere; an agent's update check asks the registry its installs use.
- The app host helper speaks protocol 3: it takes an agent half of any well-formed scope. Protocol 2 still installs `@lamalibre` halves; a half of another scope needs 3 (host eligibility says so).

### Upgrade notes

- **Agent halves that provide or consume** must be built against this core: an older half refuses the `peer` caller, and the relay sends nothing to a half that did not answer the peers protocol for its installed version.
- **A plugin installed on 4.12** that already ships a `peers` block had it stripped: it takes effect at the plugin's next update and approval. Approvals of plugins without `peers` stand, byte for byte.
- **An agent that will host an agent half of an additional trusted scope** needs this `lamaste-agent` and `sudo lamaste-agent apphost enable` again (app host helper protocol 3); host eligibility says so otherwise. `@lamalibre` halves keep installing with protocol 2.

## [4.12.0] - 2026-11-09

A plugin's request body limit: an agent-hosted plugin declares how large a request its agent half takes — `agent.maxBodySizeMb` in its manifest, up to 100 MiB — and an administrator approves it with the plugin. Before, every agent half took at most 10 MiB, which nothing could raise, and a plugin's site refused anything above 1 MiB with a `500`. Reference: `04-api-reference/agent-hosted-plugins.md#request-body-limit`.

### Added

- **`agent.maxBodySizeMb`** in a plugin's manifest: the largest request body, in MiB, the relay passes on to its agent half — a whole number from 1 to 100 (the most an agent may set on a tunnel of its own), 10 when it declares none. nginx applies it in the plugin's user-surface locations, on a bound tunnel and on the plugin's site, and the panel's forwarder in front of the agent half. Core `AGENT_HALF_MAX_BODY_MB`, `AgentHalfMaxBodySizeSchema`, `agentHalfMaxBodyMb`.
- **The approval covers it.** A declared limit is part of the approval digest (`body: { maxBodySizeMb }`, only when declared); `GET /api/plugins/:name/hooks` shows `body: { declared, maxBodySizeMb }`, a pending update `body: { before, after, declared }`, and the plugin card shows it beside what else the approval covers. Auto-approve never covers a limit that rises (`body.raised`, "its request body limit rises (10 → 26 MiB)").

### Changed

- **An internal plugin tunnel has no body limit of its own.** Its plugin's manifest sets it: core `createTunnel` and `reconfigureTunnel` refuse a `maxBodySizeMb` for an internal tunnel (`INVALID_SETTING`), none is stored, and `GET /api/tunnels` shows the plugin's limit on it. Neither could be changed through the panel before.
- **The forwarder's `413`** says `Request body exceeds the plugin's body limit` (was `… the plugin tunnel body limit`).

### Fixed

- **Uploads above 1 MiB to a plugin's site failed with `500`.** nginx checks a request's `Content-Length` in every location it enters, an `auth_request` subrequest and an `error_page` redirect included; the site sets no limit of its own, so its Gatekeeper check kept nginx's 1 MiB, failed with `413`, and `auth_request` answered `500`. A signed-out or refused upload got `413` instead of its JSON `401` or `403`. Every internal location a request may enter on its way — the Gatekeeper checks of a tunnel, of a site's shell and of a user surface, and the user surface's `401` and `403` — now sets `client_max_body_size 0`: none reads the body, and the location serving the request has applied its own limit before. Gatekeeper still never sees a body. The same held on a bound tunnel whose plugin's limit was above the tunnel's.

### Upgrade notes

- **Every tunnel and plugin-site vhost is rewritten once** by the start's reconcile: their internal locations gain `client_max_body_size 0`. `lamaste-priv` needs no change (it accepts `client_max_body_size 0` in a location).
- **Approvals stand.** A plugin that declares no limit keeps its approval digest, byte for byte, and its 10 MiB. A plugin version that declares one is refused by Lamaste 4.11 and earlier (the `agent` block is strict): a plugin that needs it requires Lamaste ≥ 4.12.
- **Administrators' requests** through the panel to an agent half's admin API still pass the panel vhost's 1 MiB first.

## [4.11.0] - 2026-11-04

Site grants for plugin web surfaces: an administrator lets an entitled user reach a `restricted` web surface from the panel or the CLI, and the panel shows who holds a role but cannot reach the site. Before, a role made the panel say a user "can access" the plugin while Gatekeeper showed them the access-request page, and the only way to grant the site was the raw API.

### Added

- **Who may reach a restricted web surface**, on the plugin card's **Web surface** section: the grants on its site (users and Lamaste groups, each revocable), a user or group picker to add one, and the members of the plugin's audience no grant admits, each with a one-click grant; the section's header counts them.
- **The gap made visible.** **People** marks each entitlement whose user, or whose group's members, no site grant admits ("no site access") with a one-click **Grant the site**, and giving roles grants the site too unless _Also grant the site_ is unticked. The **Gatekeeper → Grants** page creates `site` grants among the sites plugins own (each named with its plugin), shows a site grant as its hostname and plugin, filters _Sites_, says "holds roles on" for an entitlement instead of "can access", and marks an entitlement whose principal cannot reach its plugin's restricted site, with the same one-click grant.
- **`GET /api/plugins/:name/web-surface`** lists `site.grants` (`{ grantId, principalType, principalId, createdAt }`) and `site.membersWithoutGrant` (`{ userId, username }`, always `[]` on an `authenticated` site), both `null` when Gatekeeper could not be read. Core types `SiteGrantView`.
- **CLI:** `lamaste-server plugins web-surface <name> grants | grant --user <u> | --group <g> | revoke --user <u> | --group <g>`, with `--json`; the web surface's status prints the grants and the members without one.
- **Audit:** `plugin.web-surface.grant.created` and `plugin.web-surface.grant.revoked` for site grants given or revoked through the Gatekeeper proxy, one by one or with all of a principal's grants (`siteId`, `grantId`, the user's directory id or the group's name). An audit that fails is logged; it never fails a change Gatekeeper took.

### Changed

- **The Gatekeeper proxy checks a site grant**: `resourceId` must be a site (`400`, `code: "unknown_site"`) that a plugin owns (`400`, `code: "site_not_grantable"` — a static site's access is its allowed users, never a grant). Gatekeeper's authorization rules are unchanged.
- **A site with no access mode is shown as `restricted`** on the plugin card, as Gatekeeper reads it (it was shown as `authenticated`).
- **Desktop:** `admin_create_gatekeeper_grant` and `admin_revoke_gatekeeper_grant` reject with the panel's refusal (`status`, `code`), as the web client does, so a refused grant is explained the same way in both.

### Fixed

- **The desktop app polled every query every five seconds** — a default meant for its own screens that reached every server page it renders — so a page of plugin cards went past the panel's rate limit (100 requests a minute) and its sections turned into errors. Nothing polls by default any more (each query that should poll says so, as in the web panel), and window focus no longer refetches everything.
- **A refresh that fails no longer hides a section.** The Plugins page, a plugin's People, Web surface and Settings keep what they showed, with a note ("the panel is limiting requests; this refreshes again shortly"); only a section that never loaded shows the error. A query is not retried after a refusal or the rate limit, which a retry only spends more of (`retryQuery`, shared by both hosts).
- **A plugin card's operations** are polled every 30 s while none runs (15 s before), every 2 s while one does.

## [4.10.0] - 2026-11-04

Page language: each of the relay's domains may carry a language — English or Turkish — that every page a person meets on it speaks: Authelia's sign-in, second-factor, settings and consent pages, the invitation page, the inviter's page of delegated invitations, Gatekeeper's access-request and refusal pages, and the "not available" page of a plugin's site. A domain without one keeps 4.9's pages: Lamaste's in English, Authelia's following the visitor's browser. Design: `packages/core/docs/page-language-design.md`; reference: `04-api-reference/domains.md#page-language`.

### Upgrade notes

- **Nothing changes until a language is set.** `state.db` migration `0021` adds `domains.language`, unset for every domain. The stock pages are rewritten at the first start (their words now travel as a data block; the English text is the same), every brand is rendered again once, and every `auth.<domain>` vhost is rewritten by the start's reconcile because the invitation pages' CSP hashes change with their script. Not-served web-surface vhosts gain the "not available" page (`error_page 503`), and the panel writes its stock copy to `/var/www/lamaste/unavailable/index.html` at start.
- **`lamaste-priv` needs no change**: it already accepts the new vhost lines (the quoted regex location, `sub_filter` with character references, the `error_page 503` locations). The IP panel vhost does not change.
- **`@lamalibre/lamaste-gatekeeper` and the panel ship together**, in either order: the projection's `language` is optional both ways, and a 4.9 Gatekeeper ignores it.
- **The running Authelia's version is now read from its binary** and recorded in each rendering. A relay running another Authelia than the pinned 4.39.28 (create-lamaste keeps a newer one) is audited `authelia.version.unpinned` and its administrators notified once per version; on a domain with a language, strings that Authelia added since the pin stay English.
- **Gatekeeper's `GET /access-request` is removed.** Nothing linked to it; it rendered the access-request page outside every domain, unbranded, from an unsigned `Remote-User`. The access-request page is served where it always was, inline on a refused host.
- **A downgrade to 4.9** ignores the column, renders every domain again with 4.9's pages and puts them back in English.

### Added

- **A domain's page language** — `PUT /api/domains/:name/language` `{ language: "en" | "tr" | null }` (400 `invalid_language`, 404 `domain_not_found`, `warnings` `gatekeeper|render|vhost`), audited `domain.language.updated`. `GET /api/domains` lists each domain's `language` and `rendering` (`rendered`, `current`, `renderFailing`, `vhostPending`) and the relay's `authelia` (`running`, `pinned`). Set, every page on the domain speaks it, whatever the browser prefers; `Accept-Language` plays no part.
- **Authelia in the domain's language** without touching Authelia: the rendering holds one file per namespace — Authelia's translation, Lamaste's supplement of the strings it lacks (84 for Turkish in 4.39.28) and a few corrections — which the auth vhost serves for every locale path the portal asks for; the index page's `lang` and `<noscript>` sentence are rewritten and the language menu is hidden. Proven in a real browser against Authelia 4.39.28 for browsers asking German (Austria), US English, Arabic and a stored French choice.
- **Lamaste's pages in the domain's language**: the invitation page and the inviter's page carry their words as a JSON data block — one script and style for every language and brand, one CSP hash pair per release —, format dates and plurals in the page's language and validate forms in their own words. Gatekeeper's access-request page (its message templates too) and domain refusal page follow the language of the host's domain, read from the `domains.json` projection.
- **A "not available" page** on a plugin's site whose web surface is not served, in the domain's language and brand, instead of nginx's English 503; Gatekeeper's other refusals there (not a web surface, not served, names that disagree) answer a "not allowed" page instead of an empty 403.
- **Refusal codes** on the invitation APIs, which the pages translate: `invitation_not_found`, `invitation_used`, `invitation_expired`, `invitation_closed` and `username_unavailable` on `/api/invite/*`, `not_found` on `/api/delegated-invitations/*`. The `error` texts stay English; the pages never show them.
- **Core `@lamalibre/lamaste/page-messages`**, browser-safe: the page languages, the typed English and Turkish catalogue (a missing translation fails the build), one-pass formatting and plurals.
- **Panel:** each domain card gains a **Language** section (Not set, English, Türkçe; the rendering's state); the Domains page warns when Authelia is not the pinned release; the branding preview shows the sign-in's title and footer in the domain's language. **CLI:** `lamaste-server domains language <domain> [en|tr|--unset]`; `domains list` names a set language. **Desktop:** `admin_set_domain_language`. `AdminClient.setDomainLanguage`.

### Changed

- **`GET /api/domains/:name/branding/preview`** answers in the domain's language (`locale` `tr` with Turkish title and footer) and with the domain's stylesheet.
- **Gatekeeper's copy buttons** keep their words in `data-` attributes and copy the template's own element, so the access-request page's script is one text for every language.
- **Gatekeeper's refusal for a host under none of the relay's domains** says the address is not available and asks the administrator to make it work ("{host} is not available", "Tell … if this address should work"), instead of "Not allowed on {host}" and asking to be added — nobody can be added to a host no domain holds. A static site's refusal names the site, not its domain, in its title, and the pages' headings balance their lines.

### Removed

- Gatekeeper's `GET /access-request` (see the upgrade notes).

## [4.9.0] - 2026-11-02

Delegated invitations: a person holding a plugin role the manifest marks as inviting invites colleagues into that plugin, with a role that role may give, without the relay's administrator. Each invitee becomes an external member of the plugin's domain, with the role and the grant on the plugin's own site, and reaches nothing else. Corral is the pilot. Design: `packages/core/docs/delegated-invitations-design.md`; reference: `04-api-reference/invitations.md`.

### Upgrade notes

- **Invitations move to `state.db`** (migration `0020`). `invitations.json` is imported once, at the first start, its tokens hashed, and deleted; pending invitations keep working. A file that comes back afterwards, from a backup, is deleted unread. A **downgrade to 4.8 loses every invitation pending at the upgrade**.
- **Invitation links are `https://auth.<domain>/invite#<token>`**: the token is in the fragment, which no server log keeps. A link made before the update (`/invite/<token>`) still opens the page. The public API's path-token routes are gone: `GET /api/invite/:token` and `POST /api/invite/:token/accept` become `POST /api/invite/lookup` and `POST /api/invite/accept`, with the token in the body. The stock pages are rewritten at start.
- **The IP panel vhost needs a redeploy** to write its own `Host` on `/api/invite/`: the panel rewrites `panel.<domain>` and every `auth.<domain>` at start, the vhost on 9292 changes only through the panel's Update action or `create-lamaste --yes`. Until then a delegated token can be used on 9292 by whoever holds it.
- **Every branded domain is rendered again once at the first start**: `rendered.json` now records which release's pages it holds, since nginx sends that release's CSP hashes.
- **A username an open invitation names can no longer be created any other way** (409 `username_invited`): revoke the invitation, or wait for it to expire. Two open invitations for one username, should an old file hold them, keep the newest.
- **`@lamalibre/lamaste-gatekeeper` and the panel ship together**: the inviter's relay assertion and Gatekeeper's new routes need both.
- **A plugin declaring `identity.roles[].invites` needs a 4.9 relay**: the identity block is strict, and an older one refuses it.

### Added

- **Inviting roles.** Manifest `identity.roles[].invites`: the roles of the same block a holder may give by invitation. In the approval digest where declared, so every earlier digest is unchanged. An update that adds an inviting role, or lets a role give one more, waits for an administrator as `identity.changed` and is never auto-approved; the approval preview says what a role may newly invite.
- **The installation's policy** — `GET|PUT /api/plugins/:name/invitation-policy`: off until an administrator enables it; the e-mail domains invitees' addresses must be under (required to enable); open invitations per inviter (1–100, default 10), people by invitation (1–500, default 50), lifetime (1–30 days, default 7). Enabling needs an approved inviting role and the plugin's own `restricted`, served web surface. A change revokes what no longer fits.
- **The inviter's page**, `auth.<domain>/invitations/<route>`, a Lamaste page per domain brand, which the plugin only links to, with `GET|POST /api/delegated-invitations/<route>` and `DELETE /api/delegated-invitations/<route>/<id>`. Gatekeeper authenticates the session on the new `/authz/delegated-invitations/:domain` and signs a relay assertion of a target kind of its own; the plugin's code cannot make, see or accept an invitation.
- **Delegated acceptance.** The invitee picks a username on the invitation page; one anything already names — a directory row of any status, an open invitation, a Gatekeeper grant or group, a site's list, a desktop grant, an OIDC identifier — is refused with one answer, so nobody inherits anything. Five refused acceptances lock a link. A crash or a Gatekeeper failure midway is recovered from what exists; one link never makes two accounts, and a repair only creates what is missing.
- **Oversight.** `GET /api/invitations` lists both kinds with the inviter, plugin, role, status and reason, filtered by `plugin`, `inviter` and `kind`. `POST /api/invitations/disable-invitees` disables everyone a person invited, optionally transitively. An inviter disabled, removed or no longer able to give the role loses their open invitations; the people they invited keep their access. Every invitation and acceptance is audited (`invitation.created|accepted|revoked|policy.updated|invitees.disabled`); admins are notified of every delegated acceptance.
- **Panel:** Users → Invitations shows the kind, inviter, role, status and reason, with filters; a plugin with an inviting role gains an **Invitations** section (policy, invitations, people by inviter, Disable invitees). **CLI:** `lamaste-server invitations list|revoke|disable-invitees`, `plugins invitations <name> [set …]`. **Desktop:** the same through `admin_*` commands. Gatekeeper `POST /api/principals/user/inspect`, `GET /api/grants/capacity`; core `@lamalibre/lamaste/invitation-limits`, browser-safe.

### Changed

- **Tokens are stored only as their SHA-256** and shown once, for administrators' invitations too; an acceptance claims its invitation atomically, closing the race two acceptances of one link ran.
- **`DELETE /api/invitations/:id`** revokes a pending invitation (kept, with its reason) and deletes one that ended; one being accepted is marked and ends revoked (`202`, `action: "marked"`), and an account made by then is disabled; one that made an account stays on record (`409 invitation_has_user`).
- **`GET /api/invitations`** answers the newest 500 (`limit`, at most 2000) and `truncated`.
- **The invitation page** gets its QR code from the panel (`totpQr`) instead of `cdn.jsdelivr.net`, and carries a CSP by hash, `frame-ancestors 'none'`, `X-Frame-Options`, Cross-Origin-Opener-Policy and `no-store`. Its inline script and style are one for every brand; a brand's colours are in `brand.css`.
- **Invitations that ended without making an account are deleted after 90 days**; an accepted invitation's copies of the address and name go at acceptance.

### Fixed

- **A reconcile could make an invited external member a full member.** A crash or failed read right after `users.yml` was written let the next reconcile adopt the user with the relay's default membership, `member` on a one-domain relay, also for an administrator's invitation naming `external`. It takes the invitation's memberships now.
- **Non-primary sign-in hosts were never rewritten at start** when a vhost's `auth_request` presence changed: the portals' reconcile compares them whole now.

### Tests

- Rodeo specs for delegated invitations: three-VM 53, 54 and 55, single-VM 38, and the upgrade suite's `01` with a pending invitation and a branded domain of the previous release. On fresh VMs: three-VM 55 of 55 (2928 assertions), single-VM 37 of 37 (1764), upgrade 88 of 88 from the npmjs 4.8.0 tarballs.

## [4.8.0] - 2026-10-27

All lockstep packages, the desktop crate and its Tauri config move to 4.8.0; internal `@lamalibre/*` ranges become `^4.8.0`. Per-domain branding of the auth pages: each of the relay's domains may carry its own name, logo, favicon, theme and colours on its sign-in, its invitation page and Gatekeeper's refusal pages; a domain without a brand keeps the stock page. Design: `packages/core/docs/auth-branding-design.md`.

### Upgrade notes

- **Authelia's configuration gains `server.asset_path: /etc/authelia/assets` and an explicit `theme: light`**, and the panel writes Lamaste's logo as `/etc/authelia/assets/logo.png` (0640, group `lamaste-authelia`): what the branded sign-in needs from Authelia whether any domain has a brand. The panel adds them at its first start after the upgrade through `rewriteAutheliaConfig` — **one Authelia restart, once**, audited `authelia.restarted` with reason `branding-base`; a configuration that has them restarts nothing. `state.db` migration `0019` adds `domain_branding`. Agents need nothing.
- **nginx must be built with the HTTP sub module** (`--with-http_sub_module` in `nginx -V`, compiled in — Ubuntu 24.04's `nginx` package is; a reduced build such as Debian's `nginx-light` is not): every `auth.<domain>` vhost now rewrites Authelia's index HTML with `sub_filter`. `create-lamaste` checks it before it changes anything — on a fresh install right after nginx is installed, on a redeploy first, while the running panel is untouched — and stops with the package to install. **`lamaste-priv` must be this release's** before the panel starts: it allows `sub_filter` and `sub_filter_once` in a `location`. The panel rewrites every auth vhost at its first start (the startup vhost reconcile), so the brand-override locations and the index rewrite reach existing relays without an operator step.
- **The stock invitation page is rewritten at every start.** `/var/www/lamaste/invite/index.html` — what `auth.<domain>/invite/<token>` serves for a domain without a brand — is now rendered by `@lamalibre/lamaste/server` (`renderInvitePage(null)`) and written by the panel at every start once onboarding is complete, compared first (an identical file is left alone; only a write is logged), not only at provisioning: a change to the page reaches an existing relay at its update. The page's script and its `/api/invite/` calls are unchanged. Every `auth.<domain>` vhost's `/invite/` location is rewritten at the first start (the startup vhost reconcile): the domain's rendering first (`root /var/www/lamaste/auth/<domain>; try_files /invite/index.html @invite`), the stock page as the `@invite` fallback — `lamaste-priv` already allows both.
- **The panel vhosts gain a site upload location.** The panel rewrites `panel.<domain>` at start as usual; the IP panel vhost on 9292 changes only through `create-lamaste`'s redeploy (`Refreshing the IP panel vhost`), so upgrade the relay with the panel's Update action or a `create-lamaste --yes` redeploy, not by restarting the panel alone.

### Added

- **Per-domain branding of the auth pages** (`packages/core/docs/auth-branding-design.md`, all five waves). A domain's brand — `name`, `tagline`, `theme`, `accent`, `supportEmail`, `supportUrl`, a PNG logo (≤ 512 KiB, ≤ 1024 a side) and an ICO or PNG favicon (≤ 64 KiB) — in `state.db` (`domain_branding`), with `GET/PUT/DELETE /api/domains/:name/branding`, `PUT/DELETE …/branding/logo|favicon` (base64 in JSON; 400 `invalid_image` with `reason`, 413 `asset_too_large`), `GET …/branding/preview`, an optional `ifRevision` (409 `revision_mismatch`), audit `domain.branding.*` by field names and asset digests. Validation and the image checks live in `@lamalibre/lamaste` (`validateBrandFields`, `inspectBrandLogo`, `inspectBrandFavicon`, browser-safe); the brand is **rendered** under `/var/www/lamaste/auth/` (one directory per rendering under `.renders/`, `<domain>` a symbolic link to the one that serves, switched in one rename) at every change and reconciled at start and every minute (`@lamalibre/lamaste/server` `renderAuthBranding`, `fetchAutheliaLocales`, `ensureAutheliaBrandingBase`): every locale file Authelia 4.39.28 lists with the brand name in place of `{{authelia}}` ("Giriş - Code Lama"), a generated `brand.css` on Authelia's theme contract (pinned by a unit test against its `tailwind-themes.css`), `brand.json` and `rendered.json`. A removed domain takes its brand and directory with it. `AdminClient` gains the eight branding methods (web and desktop clients, desktop `admin_*domain_branding*` commands). **The `auth.<domain>` vhost serves it** (wave 2): the three routes Authelia lets a file override — `/favicon.ico`, `/static/media/logo.png`, `/locales/…` — and `/brand.css` are answered from the domain's rendered directory when the file is there and by Authelia otherwise (`try_files $uri @authelia`, `nosniff`, `Cache-Control: public, max-age=0, must-revalidate`), and Authelia's index HTML is rewritten on its way through (`ngx_http_sub_module`, `text/html` only, `Accept-Encoding` cleared towards Authelia): `data-theme` becomes the brand's theme, `data-logooverride` is `"true"` only for a domain with a logo, and the stylesheet link is added before `</head>`. A domain without a brand gets `data-logooverride="false"` and no stylesheet — exactly the stock page. The panel rewrites the vhost when the theme or the logo switch changes (after the record is committed and the directory rendered; a change to anything else leaves nginx alone), answers a refused rewrite with a `vhost` warning, audits it once per streak (`domain.branding.vhost.failed` / `.recovered`), notifies the administrators and retries every minute; activation of a domain branded while pending writes the vhost branded; the startup vhost reconcile renders every auth vhost from its record (`authVhostBranding`). `renderAuthVhost` / `writeAuthVhost` take `branding: { theme, logo } | null`. `lamaste-priv` allows `sub_filter` (two literal strings of 1–512 bytes, no variable) and `sub_filter_once` in a `location`; `create-lamaste` refuses an nginx without the sub module (`lib/nginx-modules.js`). **Lamaste's own pages carry the brand** (wave 3): the **invitation page** is rendered per domain into its rendering (`invite/index.html`, `@lamalibre/lamaste/server` `renderInvitePage(brand)`: the name in the title and a header, the tagline, the logo from the same origin when set, the accent — checked against `#rrggbb` again — for the button and focus ring, the light palette for theme `light`, every other theme the stock page's dark look; name and tagline HTML-escaped; the same script and API calls) and served by the auth vhost's `/invite/` location before the stock page; **Gatekeeper's access-request and refusal pages** (restricted tunnel without a grant, external member not granted, signed-in non-member, static site's `/authz/refusal/:fqdn`) read the host's domain's `brand.json` (`@lamalibre/lamaste-gatekeeper` `createBrandReader`: through the rendering's link, ≤ 64 KiB, parsed with core's new `BrandJsonSchema` — which never echoes a value — and only when it names the domain; cached 5 s per domain; **fail open** to the stock page, transitions logged once without content) and show the name, the tagline, the logo from `https://auth.<domain>/static/media/logo.png` (the domain's own sign-in host — a host under no domain gets none), the accent, the brand's `supportEmail` as the `Admin:` contact in place of the settings' `adminEmail`, and its `supportUrl` as a `Help:` link (`https:`, checked again, `rel="noopener"`); the message templates stay addressed to `adminName`. `TemplateOptions.brand`, `PageBrand`. **The operator surfaces** (wave 4): the Domains page gains a **Branding** section on each domain's card — the fields validated in the browser with core's rules through the new browser-safe subpath `@lamalibre/lamaste/branding` (a refusal beside its field, never a value), the logo and favicon as file inputs checked against the limits first, a remove confirm, and a preview of the sign-in card (theme, accent with a readable text, title, hidden footer, the logo from `auth.<domain>` only where the page would show it); the CLI `lamaste-server domains branding <domain> [set … | logo <file> | favicon <file> | remove | preview]` (`set` merges over the brand read with `ifRevision`; files checked against the limit before the request and sent as base64 on curl's stdin; refusals in words, never a value). Both admin clients, `parsePanelResponse` and the desktop's Rust refusal keep a brand refusal's `errors` list and a refused image's `reason`; the panel's toast gains a warning variant; the desktop webview's CSP allows `https:` images (the preview's logo). **E2E coverage** (wave 5, run on rodeo 2026-10-27 — three-VM 52: 140 of 140, single-VM 37: 95 of 95, upgrade 01 from the npmjs 4.7.0 release: 55 of 55): three-VM spec 52 (A and B branded differently, C stock — the sign-in pages' theme, logo switch and stylesheet with Authelia's CSP untouched, `brand.css`, the logos and favicons by digest under the extension's content type, the locale files in English and Turkish, the branded and stock invitation pages with the same script, Gatekeeper's branded refusal and access-request pages and C's stock one, a theme change reaching the vhost, a logo and a brand removed, the audit by field names and digests), single-VM spec 37 (every refusal by field or reason without a value, 413 at the limit, 404 before a brand, 409 on a stale revision, 403 for an agent certificate; the rendering back after a deleted link and a panel restart and after a tampered `rendered.json`; the auth vhost's override locations accepted by `lamaste-priv`; `lamaste-server domains branding` show, set, logo, preview, remove; Authelia's base with no further restart), and the upgrade suite's `01-panel-update` (after the update: the override locations and `data-logooverride="false"` in the auth vhost, the stock sign-in page with no stylesheet, `theme` and `server.asset_path` in Authelia's configuration with exactly one `branding-base` restart audited, no brand, `--with-http_sub_module`, the stock invitation page rewritten).

### Fixed

- **Static site uploads over 1 MiB failed with 413.** The panel vhosts (`lamalibre-lamaste-panel-ip` on 9292, `lamalibre-lamaste-panel-domain`) set no `client_max_body_size`, so nginx's built-in 1 MiB refused every larger `POST /api/sites/:id/files`, while the documentation and the panel's multipart parser allowed 50 MB a file. Both vhosts now have a location for the upload route alone, `~ ^/api/sites/[^/]+/files$`, with the `/api` location's certificate check and headers and a request limit of 64 MiB; every other `/api` request keeps nginx's 1 MiB. The limits are in `@lamalibre/lamaste`: `SITE_UPLOAD_MAX_FILE_BYTES` (50 MiB, the multipart parser's) and `SITE_UPLOAD_MAX_REQUEST_MIB` (64, the vhosts'), with `planSiteUploadBatches(files)` splitting files in order into requests within the request limit and `oversizedSiteUploads(files)`.
- **Uploaders send at most one request's worth at a time.** `lamaste-agent deploy` sent a directory's files ten to a request, whatever their size; it now batches by size, and refuses a file over 50 MiB before it clears the site's files — a deploy that cannot finish no longer leaves the site empty. The panel's file browser (web and desktop) sent a whole selection in one request; it now sends it in as many as the limit needs, one after another, answers them as one upload, and refuses a file over 50 MiB before sending anything.
- **A file over 50 MiB was saved cut off.** The multipart parser stops a file at its size limit and ends the stream normally; the upload route saved the first 50 MiB as the file and answered `400` only at the next part. `saveUploadedFile` now refuses a truncated stream (`UploadTooLargeError` from `@lamalibre/lamaste/server`) and keeps nothing of it, and the route answers `413` with the files of the request saved before it.

## [4.7.0] - 2026-10-26

All lockstep packages, the desktop crate and its Tauri config move to 4.7.0; internal `@lamalibre/*` ranges become `^4.7.0`. Multi-domain relay: one relay serves several base domains — one user directory, a sign-in page (`auth.<domain>`) and an explicit member list per domain. A person has one account and reaches a domain's protected hosts only as its member — or, as an **external member**, only what names them. The entries for it are the "— multi-domain relay" sections below; slice 7's follow them. Design: `packages/core/docs/multi-domain-relay-design.md`, `packages/core/docs/external-members-design.md`.

### Upgrade notes

**Only the relay is upgraded** (the panel's Update action or a `create-lamaste@4.7.0 --yes` redeploy); agents need nothing — chisel and the enrolled `tunnel.<primary>` do not change.

1. `state.db` migration `0016` adds `domains`, `domain_members` and `plugins.domain`. At the first start the primary domain (panel.json `domain`) is recorded and **every user becomes its member**, so a single-domain relay admits exactly whom it did.
2. **`lamaste-priv` must be this release's** before the panel starts: vhost files are now named by full hostname (`lamalibre-lamaste-app-<fqdn>`, `lamalibre-lamaste-agent-panel-<fqdn>`, `lamalibre-lamaste-auth-<domain>`), and the panel renames the existing ones at start (one `nginx -t` and reload, restored on failure).
3. `state.db` migration `0017` adds the kind of a membership; every membership is `member`.
4. Authelia now **watches `users.yml`** (`authentication_backend.file.watch: true`, `refresh_interval: always`, and its own **password change and reset disabled** — they could not work on a relay, whose notifier is a file; added to an existing configuration at the first rendering — one restart, at the update). `state.db` migration `0018` gives every domain a random group key and records removed domains. Who may reach what is written into `users.yml` as groups Lamaste owns (`lamaste:m:<key>`, `lamaste:x:<key>`, `lamaste:s:<site id>`, external members' granted hostnames, `lamaste:oidc@<client>` — no group names a domain or a site); `access_control` names those groups, with `default_policy: deny`, and one OIDC authorization policy per user-facing client replaces the per-domain ones. Gatekeeper reads the new `/etc/lamalibre/lamaste/domains.json` (version 2, written by the panel) and refuses when it is missing.
5. **Authelia group names** an administrator assigns are letters, digits, `-` and `_` from now on; a name with `.`, `:` or `@` is refused (`reserved_group`) unless the user holds it already. A group named like a hostname under one of the relay's domains is Lamaste's and is removed at the first rendering.
6. **Plugin authors**: a manifest whose OIDC clients declare the `refresh_token` grant or the `offline` / `offline_access` scope is refused at install and update from now on; a plugin installed before keeps its clients, served without them. Users of such a client sign in again when its access token expires.

### Added

- **Domains** (`/api/domains`, admin): add (`pending`), `verify-dns` (does `auth.<domain>` resolve here; is a wildcard in place), `activate` (certificate, auth vhost, session cookie, members rendered — one operation with rollback), remove (refused for the primary and while used: 409 `domain_in_use` with `usedBy`), members (`PUT`/`DELETE /api/domains/:name/members/:user`, by directory id or username). `GET /api/domains` answers `newUsersNeedDomains`; `verify-dns` lists the records the domain needs with what each resolves to. Domains never overlap. Audit `domain.*`, `directory.membership.*` (by `userId`).
- **Membership enforced twice**: rendered into Authelia (one `session.cookies` entry per domain, `access_control` with every site rule narrowed to members, one OIDC authorization policy per user-facing client `lamaste_client_<id>`) and checked again by Gatekeeper from `domains.json`. A signed-in non-member gets a "not a member of this domain" page (JSON `not_a_member` on user surfaces; `/authz/refusal/:fqdn` for static sites) instead of a sign-in loop.
- **New users**: while there is one domain every new user joins it; with two or more, users and invitations name their `domains`, never none (400 `domains_required`). `PUT /api/users/:username` takes `domains`: the memberships afterwards, set in one change. Plugin views name the domain a plugin belongs to (the primary's name too). Delete ends memberships; disable keeps them but admits nowhere.
- **External members** — a membership is `member` or `external` (`PUT /api/domains/:name/members/:user { kind }`, `{ name, kind }` in users' and invitations' `domains`; a bare name is a member). An external member reaches only what names them: `restricted` tunnels, user surfaces and web surfaces with a Gatekeeper grant (to them or a Lamaste group), static sites whose `allowedUsers` lists them, and OIDC clients granted to them (Gatekeeper grants with `resourceType: "oidc-client"`; `GET /api/plugins/:name/oidc-clients` lists them). Enforced by Authelia (a host's group for the external members granted it, `domain_regex` with `(?P<Group>…)`) and again by Gatekeeper (access-request page on `authenticated` tunnels and web-surface shells, 403 `forbidden` on `authenticated` user surfaces). External members hold no Authelia groups (`external_member_groups`); plugin audiences count them when entitled. Audit `directory.membership.changed`. Panel: an external badge on users, invitations, domain members and plugin audiences, the kind in the membership editor (on a one-domain relay: **External member**), **Make external** on a domain's members, a plugin card's **OIDC sign-in** grants. CLI: `domains members <d> add <user> --external`, `domains members <d> kind <user> member|external`, `plugins oidc-clients <name> grant|revoke <clientId> --user|--group`, kinds in `users list`.
- **`domain`** on tunnel and managed-site creation (default: the primary); hostnames unique as a whole — the same subdomain may serve on two domains; reserved labels on every domain.
- **A plugin belongs to one domain** (`PUT /api/plugins/:name/domain`; 409 `surface_bound` while a surface is served): its OIDC clients' `{domain}` and sign-in policy, its user and web surfaces, its audience (entitled ∩ members).
- **One OIDC issuer per domain**; the registry credential's `auth.issuerDomain` names the one the registry trusts (`--issuer-domain`). Losing what reaches the registry's sign-in (a membership of its domains, an external member's client grant) revokes a user's registry tokens. User-facing OIDC clients' access and ID tokens live 15 minutes.
- **Panel**: a Domains page (DNS records to create, activate, members, removal with what uses the domain), domain pickers on tunnels and sites (shown once there are two active domains), domain chips and editing on Users, domains on invitations, a plugin's domain on its card; desktop `admin_*` domain commands. **CLI**: `lamaste-server domains list|add|verify-dns|activate|remove|members`, `--domain` on `tunnels create` and `sites create`, `plugins domain`, `registry-credential set --issuer-domain`, domains in `status`; `lamaste-agent status` prints each tunnel's hostname.

### Changed

- Managed sites refuse `agent-` names; custom sites and aliases refuse the relay's own hosts on any domain (`panel.`, `auth.`, `tunnel.`, `agent-*`); a domain's apex may now be an alias. Signing in on a hostname under none of the relay's domains is refused (`NOT_UNDER_DOMAIN`).
- **No Authelia restart per person**: creating, inviting, disabling or deleting a user, a membership, its kind, a grant and a site's allowed users are `users.yml` changes, applied at the user's next request without ending anyone's session (the panel writes the file again 0.6 s later, as Authelia skips a reload within 0.5 s of the previous one). Authelia restarts only when its configuration changes: a domain or a protected static site added or removed, the OIDC clients changed.
- Groups Lamaste owns are never shown as groups (users and identity APIs) and never reach a backend (Gatekeeper strips them from `Remote-Groups` and relay assertions).
- `authenticated` and `restricted` tunnels share one vhost; Gatekeeper decides by the access mode.
- A user surface answers a refused request with its refusal as JSON — `{ "error": "not_a_member" }` for a user who is not a member of the host's domain, `{ "error": "forbidden" }` otherwise — instead of nginx's 403 page: Gatekeeper names the refusal in `X-Lamalibre-Refusal`, nginx answers with one of those two bodies.
- Starting or restarting Authelia waits until it serves requests (its health endpoint answers), not a fixed 2 s: everywhere the relay starts or restarts it — the panel's rendering, the Services page, a redeploy.

### Fixed

- **A release installs its own libraries.** create-lamaste vendored serverd, the server CLI and Gatekeeper with caret ranges on `@lamalibre/*`, so installing or redeploying release X after X+1 shipped resolved X+1's core library. Each vendored manifest now pins this monorepo's packages to the exact versions of the release (create-lamaste `scripts/pin-release.js`).
- **Relay-internal `./server` changes (breaking for a caller outside the relay; no plugin in the lamalibre repositories uses them).** Removed `updateAutheliaAccessControl` and `syncAllAccessControl` (with their `AccessControl*` types) — `updateAutheliaDomainAccess` renders access control with membership. `buildOidcProviderSection` and `updateAutheliaOidcProvider` take the domains (`AutheliaDomain[]`) instead of one domain; `renderOidcClient` no longer takes a domain; `lamasteServerOidcClient` takes the issuer domain and `loginToRegistry` the issuer (before `fetchImpl`). A relay's panel and core come from one release (create-lamaste pins them, above), so a relay never mixes them. `packages/core/lib/public-api.json` now holds every name each subpath exports, types included, and a test fails when a build lacks one, so a future removal is a decision.
- **Gatekeeper grants no longer vanish after 90 days.** Tunnel, site and agent-side plugin grants were created consumed, and the retention sweep deleted consumed grants 90 days after they were made — access ended silently, with no audit entry. Only a local plugin grant (consumed by its desktop enrolment) is consumable and swept now; every other grant is kept until revoked, and Gatekeeper's migration `0004` restores the grants already marked consumed. The panel's user-plugin-access grants (`user-plugin-access.json`) had the same defect: an agent-side grant is now created unconsumed, is never consumed or swept, and one stored consumed is read as unconsumed.
- **The root build follows the workspaces' dependencies** (`scripts/build-workspaces.mjs`): a clean checkout built the desktop app before the core library it now needs.

### Security

From the review of external members (`external-members-design.md`, Security review):

- Authelia's device-code flow checks a session's groups as they were last read: a change that takes a device-code OIDC client away from someone (`feria login`) restarts Authelia; every narrowing is audited (`directory.access.narrowed`) and followed by registry revocation, which counts only the registry's own sign-in clients (fail closed).
- Authelia's own password change and reset are disabled (they would write `users.yml` from an older copy); the users-file settings are checked, and Authelia restarted after a change while they are not in place.
- Lamaste's groups are opaque (a random key per domain, a site's id): an OIDC client asking for `groups` learns no domain or site name.
- `users.yml` writes add Lamaste's groups only to users the last rendering knew (a deleted user's username taken again inherits nothing), only narrow after a failed rendering, never drop a user they were not told to delete, and are touched with the groups re-applied 0.6 s later, at start and every minute; unreadable grants give external members no granted host or client (fail closed); look-alike group spellings (`ſ`, the Kelvin sign, NFKC forms) and hostnames under removed domains are Lamaste's.
- Gatekeeper compares its management secret in constant time (OIDC-client grants, like every access grant, are never consumed or swept — see Fixed); answers an external member Authelia refused with the access-request page.
- Uninstalling a plugin revokes the grants on its OIDC clients; a disabled or mode-less tunnel's grants follow Gatekeeper's reading; a grant change whose rendering failed answers `warnings` and is rendered again within seconds; desktop user access requires a member (not external) of the primary domain; the CLI revokes every grant naming the principal.

From the review of the multi-domain relay (its design doc, Security review):

- A protected static site under none of the relay's domains is closed (`403`) — never rewritten without authentication on an edit or DNS check; edits that keep it protected are refused (`NOT_UNDER_DOMAIN`), and the start notifies the administrators of such sites.
- An OIDC client is a service (`client_credentials` alone) or user-facing, never both — a mixed client skipped the domain's member policy.
- Plugin OIDC clients get no refresh tokens: a manifest declaring the `refresh_token` grant or the `offline` / `offline_access` scope is refused at install and update, and a plugin installed before is served without them. Authelia checks membership of the client's domain only when a user authorizes a client, so a removed member could otherwise keep refreshing; now an access token, until it expires, is the most one keeps.
- Domains may not share a registrable domain (Public Suffix List; `same_registrable_domain`) and a public suffix is never a domain (`public_suffix`): sibling domains could set each other's cookies. Adds the dependency `tldts` 7.4.18 to `@lamalibre/lamaste` (server path only). The rodeo test domains are now `lamaste-second.local`, `lamaste-third.local`.
- `auth.<domain>` passes Authelia its own name as `X-Forwarded-Host` / `-Proto`, never the client's.
- Rendering always tries both Gatekeeper's projection and Authelia; a failing rendering is audited (`domain.render.failed` / `domain.render.recovered`) and raised to the administrators. Gatekeeper re-reads `domains.json` on every cache bust and every minute.
- Adding, activating and removing a domain hold the tunnel and sites locks under which tunnels, sites, plugin moves and the registry credential resolve their domain (one refusal, `unknown_domain`). The relay hostnames of a pending domain stay free, and adding or activating a domain is refused while something holds one (`relay_host_taken`). An invitation grants only the domains it names that existed when it was made; its link uses the first active one.
- Registry tokens follow the registry's domains (its issuer domain, the domain its host is under): a user who is a member of none of them loses theirs, and a credential change revokes those of everyone outside the new ones.
- An interrupted vhost rename is finished on the next start; only the primary's tunnels take legacy files, and only files serving their hostname.
- The identity tick re-syncs the OIDC provider (a plugin move whose sync failed heals within a minute).
- A request path with a `.`/`..` segment is refused by the CLI and the web client and encoded by the desktop; the refusal page of a host under no domain links to no sign-in; render errors never carry a username. The identity tick computes no client-secret PBKDF2 on a steady relay (digests memoized, computed off the event loop).

## [4.6.0] - 2026-10-25

All lockstep packages, the desktop crate and its Tauri config move to 4.6.0; internal `@lamalibre/*` ranges become `^4.6.0`. Plugins' web surfaces (slice 7): an agent-hosted plugin's users open the application its server package ships, served by the relay on a site the plugin owns, beside its user surface's API — one host, one Authelia session, no tunnel or web server of the plugin's own.

### Upgrade notes

**Only the relay is upgraded**: the panel's Update action (`create-lamaste@4.6.0 --yes`) or a `create-lamaste@4.6.0 --yes` redeploy. No agent upgrade and no agent half rebuild is needed; a plugin gets a web surface by shipping a version whose server package declares `userSurface.web`.

1. `state.db` migration `0015` adds `plugins.user_surface` and `plugins.web_tree_sha256`. No plugin installed today declares a web surface, so every approval digest stays as it is.
2. **`lamaste-priv` must be this release's** before a web surface's vhost can be written: it now accepts a server-level `auth_request`, named locations (`location @name`), a named location as `try_files`' last argument and a `types` block in a location (`media/type ext…` entries only). The Update action and the redeploy install it.
3. Web trees live under `/var/www/lamaste/apps/<route>/`; they are copies of approved package contents and are made again at start when missing — nothing to back up.

### Added

- **Manifest `userSurface.web`** (agent-hosted plugins that declare `identity`): `{ defaultSubdomain, accessMode?: "authenticated" | "restricted", root?: "web" }` — `userSurface` is validated now instead of being stripped. The files under `root` in the server package are the plugin's **web tree**: regular files only, safe path segments, an extension allowlist (no `.wasm`: the shell's policy does not let it compile; each extension served under its own content type, core `WEB_TREE_CONTENT_TYPES`), at most 2,000 files, 8 MB a file and 32 MB in all, `index.html` at the top. Its digest (core `webTreeManifest`, `webTreeDigest`) enters the approval digest as `web: { treeSha256 }` only when declared — every existing digest is unchanged. It is read at install (`400 invalid_web_tree` for a tree that breaks a rule) and from the registry tarball when an update is staged; `pendingUpdate.web` shows `{ before, after: { sha256, files, totalBytes }, changes }` — `changes` the paths added, removed and changed, and those to look at closely (another page, an SVG, a manifest), shown under the approval — `GET /api/plugins/:name/hooks` the installed tree as `web: { declared, approved, treeSha256, surface }`, and `digest.unapproved` names the web surface. **Auto-approve never covers a changed web tree** (`web.changed` in `autoApproveWithheld` and `hooks.auto-approve.withheld`).
- **The relay serves only the approved tree.** While the plugin owns a site and its installed version is approved (the site's creation or move, every update — its last step, `serve the new web tree`, once every stage passed, so a tree that cannot be served reverts the update and one a failed stage reverted is never served — a revert, an approval, a hosting, the panel's start) its tree is copied out of the package into `/var/www/lamaste/apps/<route>/<sha256>/`, the copy checked against the approved digest, and `current` switched to it by a rename; `previous` keeps the tree before, so a page still running the old shell loads its lazy files. Going back to the tree `previous` names (a revert) abandons the outgoing tree: `previous` goes with it. A plugin without a site has no store; a deleted store stays deleted. Audit `plugin.web-tree.switched`. Core `@lamalibre/lamaste/server`: `stageWebTree`, `switchWebTree`, `readWebTreeStore`, `removeWebTreeStore`, `webTreeStoreDir`, `webTreeManifestOfTarball`, `webTreeManifestOfDirectory`, `readTarballTree`.
- **Plugin-owned sites.** `GET /api/plugins/:name/web-surface` (what is declared, the site, served and why not — `not_installed`, `no_identity`, `no_web_surface`, `not_owner`, `not_approved`, `not_hosted`, `tree_not_current` — the trees, the tunnel bound as its user surface, enabled or not, and the subdomain offered), `POST /api/plugins/:name/web-surface { subdomain?, accessMode? }` (certificate, site, vhost; audit `plugin.web-surface.created`), `DELETE /api/plugins/:name/web-surface` (vhost, site, trees and the site's grants — also once the plugin is uninstalled, and from the Sites page; `grantsNotRevoked` names what Gatekeeper kept; `.deleted`). A site records the package it was created for (`owner: { plugin, package }`): another package installed later under the same route is not served from it (`not_owner`). The site's vhost serves the shell — `GET`/`HEAD` from `current`; a script, style sheet, font or image `current` lacks from `previous`, else `404`; any other unknown path the current `index.html`; never a service worker's script (`404`); each file under its own content type; with a strict `Content-Security-Policy` (no inline scripts, nothing from another origin), `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-cache` — and the user surface's `/api/<route>/app*` as a bound tunnel does, and answers `503` while the surface is not served (with `Clear-Site-Data: "storage"` once the plugin is uninstalled). Every shell request asks Gatekeeper. The user surface's API refuses a request loading code (`Sec-Fetch-Dest` a script, style sheet, worker or worklet — `403`): the shell's policy allows code from its own host, the API's paths included.
- **Moving from a bound tunnel in one reload.** `POST /api/plugins/:name/web-surface/move { tunnelId }` creates the site on the tunnel's hostname (its certificate kept), disables and unbinds the tunnel in the same state change, hands the hostname from the tunnel's vhost to the site's in one nginx reload, and only then withdraws the tunnel's port grant — for new sessions, without restarting chisel, so the plugin's internal tunnel stays up; the site takes the tunnel's access mode (a tunnel without a known one is restricted, as everywhere else) and a restricted tunnel's grants are copied to it; every step from the grants to the handover is undone in reverse order on a failure, and a move the panel stopped before its handover is finished at the next start. The tunnel stays, disabled and unbound, its vhost installed but unlinked, for a rollback by hand (delete the web surface, enable the tunnel). Audit `plugin.web-surface.moved`.
- **Gatekeeper** reads `sites.json` beside `tunnels.json`. `GET /authz/user-surface/:fqdn` serves a plugin-owned site's API as a bound tunnel's (a restricted site needs a `site` grant), and the new `GET /authz/user-surface-shell/:fqdn` authorizes the shell: a session, membership of the plugin's audience (an entitlement with roles, directly or through a group) and, on a restricted site, the site's grant — the access-request page otherwise. Grants gain the `site` resource type. Core `userSurfaceHosts`, `userSurfaceHostByFqdn`, `userSurfaceHostServing`, `siteUserSurfaceRoute`: the panel and Gatekeeper read both host kinds alike, and a route two hosts would serve is served by neither.

### Changed

- **Site and tunnel names are checked under the tunnel lock.** A tunnel is refused — at creation and now also when it is enabled — while a static site answers on its hostname, checked inside the tunnel lock instead of before it; every change of `sites.json` runs under a sites lock, taken after the tunnel lock when it gives a site a hostname.
- The sites API refuses to manage a plugin-owned site (`409`, `details.code: "plugin_owned_site"`) — and so does `lamaste-agent deploy`; binding a tunnel as the user surface of a plugin that owns a site is refused.
- Uninstalling a plugin keeps the site it owns, answering `503`, until it is deleted.

### Fixed

- **An upload no longer undoes other site changes.** The size recorded after an upload or a file deletion was written into a copy of `sites.json` read before the upload, overwriting whatever changed meanwhile; it is now written from the file as it is then, under the sites lock.

## [4.5.0] - 2026-10-22

All lockstep packages, the desktop crate and its Tauri config move to 4.5.0; internal `@lamalibre/*` ranges become `^4.5.0`. Users of agent-hosted plugins (slice 6) — a user directory with stable user ids, plugin roles and audiences, the identity feed into agent halves, and the user surface through which users reach an agent half with a signed identity.

### Upgrade notes

**Only the relay is upgraded**: the panel's Update action (`create-lamaste@4.5.0 --yes`) or a `create-lamaste@4.5.0 --yes` redeploy. No agent upgrade and no agent half rebuild is needed.

1. On its first start the panel applies `state.db` migration `0013` (the user directory, plugin audiences, the identity feed's state, erasures, `plugins.identity`), then reads `users.yml` — never writing it — and gives every user a `userId`. From now on `state.db` holds the only mapping from usernames to user ids: keep it in every backup (losing it re-keys every user; [Backup and Restore](packages/core/docs/05-operations/backup-and-restore.md)).
2. **The redeploy now touches the IP panel vhost.** It refreshes `lamalibre-lamaste-panel-ip`, which the installer writes and the panel cannot, when its text differs (`nginx -t`, put back on failure, its `sites-enabled` link left alone) — new step `Refreshing the IP panel vhost`. The panel rewrites the domain panel, auth portal and tunnel vhosts at start, as before.
3. Agent halves built on `@lamalibre/lamaste` 4.4 keep working and never receive a user caller: the panel sends one only to a plugin whose installed, approved version declares `identity` and whose half has completed a sync of the identity feed up to its head for that version. A plugin gets users by shipping a version that declares `identity`, with a half built on 4.5 — an update that waits for approval — and by binding its user surface to a tunnel.
4. A registry credential must carry the `read` scope as well as `admin` (see Fixed): check Feria's `workloads` rule for `lamaste-server` before you next set the credential.
5. **The redeploy first installs an nginx map** — `/etc/nginx/conf.d/lamalibre-lamaste-backend-cookie.conf`, which keeps Authelia's session cookie from every tunnel and agent backend (see Security) — new first step `Keeping Authelia's session cookie from tunnel backends`, before the running panel is stopped: a relay whose `nginx -t` refuses it keeps the version it runs. The panel then rewrites every tunnel and agent-panel vhost at start. An application behind a tunnel no longer receives the `authelia_session` cookie; its own cookies still reach it.
6. **Desktop users sign in again once.** Their user-access sessions are now bound to the directory's `userId`; sessions issued before 4.5 carry none and are refused. `panel.json`'s `userEpochs` were keyed by username: the panel drops those keys at start (they guarded only such sessions) and keys new ones by `userId`.
7. `state.db` migration `0014` adds to `retained_agent_data` the position an agent half's identity projection had reached when its data was retained (`identity_directory_id`, `identity_cursor`).
8. **A username that ever signed in to an OpenID Connect relying party cannot be given to a new user** (`409 username_has_oidc_identity`) — Authelia keeps its opaque identifier and cannot delete it. Creating a user now runs Authelia's CLI through `lamaste-priv` (redeployed with the release): check that `sudo lamaste-priv authelia-user has-oidc-identifier <user>` answers.
9. **A user surface is served only from a tunnel its plugin's hosting agent carries.** A binding to a tunnel another agent carries is kept but serves nothing (`userSurfaceStatus` reason `not_hosting_agent`); move the tunnel to the hosting agent, or bind one that agent carries.

### Added

- **The user directory.** Authelia's `users.yml` stays its credential file; the panel's `state.db` keeps a directory beside it: every user gets a stable `userId` (UUID v4) the moment their username appears, `active`, `disabled` or `removed`, with a store-wide sequence and a `directoryId`. Every Lamaste write of `users.yml` — creating, updating, deleting users, accepting an invitation — goes through one lock that reconciles the directory **before** Authelia restarts; the panel also reconciles it at start, after onboarding and every minute, read only, adopting changes made outside Lamaste (Authelia's own password reset rewrites the file): a new username gets a new `userId`, a changed name, address or `disabled` is taken over, and a username gone from two reads in a row becomes a tombstone (`deleted-outside`). A re-created username is a new user with a new `userId`. Audit entries name users by `userId` only (`directory.user.created`, `.updated`, `.removed`, `.erased`, `.principal-cleared`); `users.yml`'s content never reaches a log, even when it does not parse. `GET /api/users` carries `userId`, `status` and `disabled`.
- **Disable, delete, erase.** `PUT /api/users/:username { disabled: true | false }` disables a user — Authelia's `disabled`, every plugin audience shows them disabled, the user surface refuses them at once, their desktop sessions and registry tokens end — or enables them again; the last enabled member of `admins` cannot be disabled (`400`, `code: "last_admin"`). `DELETE /api/users/:username` keeps a **tombstone** (the `userId` and the last known name and address) so plugins' history stays readable, and answers `{ userId, principalCleared, warnings? }`; `?erase=true` erases it at once (`erased`). `POST /api/identity/directory/:userId/erase` erases a removed user: Gatekeeper's access-request log rows and the user's invitations from before the removal are purged, the row is scrubbed to the bare `userId`, and every plugin that had the user is sent `remove/erased` (refusals `user_not_found`, `user_not_removed`, `already_erased`, `gatekeeper_unavailable`). `GET /api/identity/directory` lists every user the directory knows — tombstones, erasures and the plugins that have not yet acknowledged one.
- **A deleted username inherits nothing.** Gatekeeper keys users by username, so a deleted user's **principal** — every grant naming the username, of any resource type, and its membership of every Lamaste group — is removed in one Gatekeeper transaction (Gatekeeper `POST /api/principals/user/remove { username }`), tracked on the tombstone and retried every minute while Gatekeeper cannot; until it is done the username holds no role in any plugin, and no user, grant or group membership is created under it (`503 gatekeeper_unavailable`).
- **The manifest's `identity` block** (agent-hosted plugins with an agent half): `{ roles: [{ id, label, description? }] (1–32), attributes?: subset of ["displayName", "email"] (default ["displayName"]) }`, stored normalized (`plugins.identity`). It enters the approval digest only when present — every existing digest is unchanged — so hosting, the audience and the user surface wait for its approval. An update that adds or removes a role or widens the attributes waits for an administrator with the reason `identity.changed`, which auto-approve never covers (narrowing and label edits only change the digest); `pendingUpdate.identity` carries `{ before, after, rolesAdded, rolesRemoved, attributesAdded, attributesRemoved, labelsChanged }`, and `GET /api/plugins/:name/hooks` the block as `identity: { declared, approved, block }`.
- **Entitlements and audiences.** An entitlement is a Gatekeeper plugin grant (`resourceId` = the route) to a user or a Lamaste group with a non-empty `context.roles`, checked against the manifest wherever it is created (the Gatekeeper proxy included: `400 unknown_roles` / `no_identity`); roleless and legacy grants never count. Each plugin's **audience** — the users holding at least one of its roles, with only the declared attributes, their roles and status — is materialized in `state.db`, recomputed after every panel-side change, every minute and at start, and only changed rows are written. A user who leaves is a removal: `unentitled` or `deleted` with what the plugin last received, `erased` with nothing. Routes: `GET /api/plugins/:name/identity` (declared block, approval, readiness with its reason — `not_installed`, `no_identity`, `not_approved`, `not_hosted`, `not_answered` — the feed's state, audience counts, pending erasures), `GET /api/plugins/:name/audience`, `GET|PUT|DELETE /api/plugins/:name/entitlements` (audited `plugin.entitlement.set` / `.removed`), `POST /api/plugins/:name/identity/sync { reconcile? }`.
- **The identity feed.** The panel pushes each plugin's audience to its agent half through the internal tunnel — `POST /admin/identity/notify { protocol: 1, directoryId, seq }`, then `POST /admin/identity/changes` in batches of at most 500 changes and 1 MiB, each change the member's full state or a removal; a `409 cursor_mismatch` continues from the half's cursor. A replay from 0 under one `pass` is the snapshot — for a half that follows another directory or none, a cursor ahead of the head, a first sync, a replay cut short, and daily as a reconcile whose mismatches are recorded and audited (`identity.reconcile.mismatches`). It runs after audience changes, when the half comes up, after hosting, updates and approval, at start, every minute for a plugin that is behind, and on demand. Lamaste's own calls (caller `lamaste`, body hash bound, responder over the body), the batches' changes sealed to the request; nothing identity is ever sent to a plugin that does not declare `identity`, and users reach a plugin only after its half has applied the feed up to the head (after a complete replay) for the installed version.
- `@lamalibre/lamaste/agent`: **`createIdentityProjection({ db, onUpsert?, onRemove?, onErase? })`** — the agent half's projection over `node:sqlite` (`lamaste_users`, `lamaste_identity_cursor`; never touches `user_version`), a batch and its cursor in one transaction, removed users kept with their last known attributes, erased ones scrubbed with the plugin's `onErase` in the same transaction — and **`createIdentityHandlers({ verifier, projection, logger? })`** for the two feed routes (caller `lamaste` only, body hash required). `@lamalibre/lamaste`: the identity contract (`IdentityBlockSchema`, `normalizeIdentityBlock`, `identityDiff`, `identityChangeNeedsApproval`, `AudienceMemberSchema`, `AudienceChangeSchema`, the notify/changes schemas and parsers, `IDENTITY_PROTOCOL_VERSION`, the batch limits), `RELAY_PANEL_AUDIENCE`, `RELAY_PANEL_PORT` and the user-surface path rules (`isUserSurfaceUrl`, `isAgentHalfAppPath`, `hasUnsafePathSegments`, `tunnelUserSurfaceRoutes`); `@lamalibre/lamaste/server`: `userSurfacePlugin`, `bindUserSurface`, `unbindUserSurface`, `releaseUserSurfaceRoute`.
- **The user surface.** A tunnel can be bound as an agent-hosted plugin's user surface (`PUT /api/tunnels/:id/user-surface { route }`, `DELETE /api/tunnels/:id/user-surface/:route`; an enabled, agent-owned app tunnel with `authenticated` or `restricted` access; a route on one host at most, 16 routes per host; a bound tunnel cannot be made public; audited `tunnel.user-surface.bound` / `.unbound`). Its vhost serves `/api/<route>/app[/…]` while the plugin's installed, approved version declares identity — before that the requests go down the tunnel, so a plugin switches over with a plain update. nginx asks Gatekeeper's new `GET /authz/user-surface/:fqdn`, which checks the host, the raw path (no dot segments, encoded separators or backslashes), the Authelia session and, on a restricted tunnel, the grant, then **attests the username alone** to the panel: an Ed25519 relay assertion for `@panel` bound to the method and the exact path, single use (no session: a JSON `401`, never a redirect). The panel serves `/api/:route/app*` in a context of its own — no mTLS or 2FA, the assertion instead, its own rate limit (1200/min per client and route) — maps the username to its directory user and forwards to the half's `/app/*` with **`{ type: "user", userId, username, roles }`** in the caller assertion (still v1), through the forwarder's pipeline and the plugin's request hooks on `/app` routes. Disabled, removed and unentitled users get `403`, a half not yet ready `503`, and a request with a body needs the bound host's `Origin` (CSRF). Tunnel listings carry `userSurface` and `userSurfaceStatus` (`served`, or `not_installed`, `no_identity`, `not_approved`, `not_hosting_agent`). Bindings follow the plugin's install, approval, update, hosting and uninstall.
- **Panel UI and desktop.** The Users page shows each user's status and copyable `userId`, Disable / Enable (the last-admin refusal explained), Delete with "also erase personal data", and a **Deleted users** section from the directory with Erase, pending Gatekeeper cleanups and each plugin's pending erasures. An agent-hosted plugin that declares identity gets a **People** panel on its card: roles and attributes with approval and readiness, entitlements by user or group with a checkbox per role, the audience with its tombstones, the feed's state with **Sync now** and **Reconcile**, and pending erasures. Lifecycle hooks shows the identity block in the approval preview, an update's identity diff and the `identity.changed` reason. The Tunnels page binds and unbinds a plugin's user surface on eligible tunnels and shows each route's status; Gatekeeper Grants shows `context.roles` and points role grants to the plugin's People panel. `AdminClient` gains `disableUser`, `enableUser`, `deleteUser(username, { erase })`, `getUserDirectory`, `eraseDirectoryUser`, `getPluginIdentity`, `getPluginAudience`, `getPluginEntitlements`, `setPluginEntitlement`, `removePluginEntitlement`, `syncPluginIdentity`, `bindTunnelUserSurface` and `unbindTunnelUserSurface` (desktop: the matching `admin_*` Tauri commands), and the web client implements the Gatekeeper methods it lacked.
- **CLI.** `lamaste-server users list|disable <username>|enable <username>|delete <username> [--erase]|erase <userId>|directory`; `lamaste-server plugins identity|audience <name>`, `plugins entitlements <name> [--user <u>|--group <g> --roles a,b] [--revoke --user <u>|--group <g>]`, `plugins identity-sync <name> [--reconcile]`; `lamaste-server tunnels bind-user-surface|unbind-user-surface <tunnel> <plugin>`. `plugins hooks` and `plugins update` print the identity block, an update's identity diff and the `identity.changed` reason.
- Gatekeeper: `POST /api/access-log/purge { username, before? }` purges one user's rows (and those still queued for the log) and answers `removed`; the panel proxies it as `POST /api/gatekeeper/access-log/purge`. `DELETE /api/access-log` clears the whole log and refuses a query.
- `lamaste-priv authelia-user purge-second-factors <username>` (Authelia's `storage user totp delete` and `webauthn delete --all`, as the Authelia account) and `authelia-user has-oidc-identifier <username>` (the opaque identifiers exported to a root/Authelia-only `/run` directory, checked, shredded; prints `yes`/`no`).
- Audit: `user.password.set`, `user.groups.changed` (`added`, `removed`) and `user.totp.reset`, by `userId` alone; `plugin.entitlement.roles-removed` when an approved version drops roles from the grants that held them.

### Changed

- **The admin forwarder no longer reaches an agent half's `/admin/app` or anything under it**: on the panel `/api/<route>/app*` is the user surface, whose static routes win over the forwarder's wildcard. Agent halves keep no admin routes there. The forwarder also reserves `/admin/identity*` (`404`), as it reserves `/admin/hooks*` and `/admin/settings*`.
- **The caller assertion's paths are a boundary between callers:** a `user` caller is valid only under `/app`, and every other caller — administrator, agent, Lamaste — never for a path a router could take for `/app`; signing refuses either mistake and verifying answers `wrong_request`.
- **The hook preview's `inactiveRoutes` is now `userSurfaceRoutes`:** a request hook's `/app` routes run for user-surface requests of a plugin that declares identity.
- **User writes now serialize through one lock** — creating, updating, disabling, deleting users and accepting invitations run one after the other — and the invitation routes rewrite `invitations.json` under its own lock.
- Deleting a user keeps a tombstone in the directory and removes the username's grants and group memberships in Gatekeeper (before, its grants were deleted once, with no retry when Gatekeeper was unreachable, and its group memberships were left behind).
- Every vhost that proxies a browser to the panel — the domain panel, the auth portal, the agent panel's subrequest, the IP panel — clears a client-sent `X-Lamalibre-Relay-Assertion`, as do public and app tunnel vhosts; the panel's startup reconcile also renders the domain panel vhost.
- The approval digest covers the identity block when the plugin declares one; `digestUnapprovedReason` names it.

### Fixed

- **The web panel's body-less actions reach their routes.** The web admin client sent `Content-Type: application/json` with an empty body on every POST without data — enabling or disabling a plugin, resetting a user's TOTP, rotating the mTLS certificate or a hosting secret, renewing a certificate, verifying a site's DNS, setting up 2FA — and Fastify answered `400` ("Body cannot be empty when content-type is set to 'application/json'"). It now sends no content type without a body, as `lamaste-server` and the desktop app do.
- **A registry credential must carry `read` as well as `admin`.** Since 4.4.1 the panel's own installs, update staging and agent-half pinning read from the registry with its service token, but setting the credential checked only the `admin` scope the broker needs — a Feria `workloads` rule granting `admin` alone was accepted and every install from a closed scope then failed with `403`. `PUT /api/registry-credential` now requires both scopes and names the missing one, and the OIDC hint asks for both. The rodeo stand-in Feria now grants the documented workload rule (read + admin), requires `read` for packuments and tarballs, and spec 27 proves an admin-only rule is refused and leaves nothing behind.

### Security

- **Users reach agent halves with an identity no one can forge.** Gatekeeper attests the session (an Ed25519 relay assertion for the panel, the username alone, bound to the method and the raw path, single use); the panel issues the identity (the directory's `userId`, username and roles in the HMAC caller assertion); the agent half signs its answer. A user-surface location passes the panel the assertion and nothing else of the browser's credentials (`Cookie`, `Authorization`, `Remote-*`, `X-SSL-Client-*`, `X-Forwarded-Host` cleared), with the request target unchanged so the panel checks it byte for byte; one path rule — no `.` or `..` segment, no backslash, no percent-encoded `.`, `/` or `\` — applies at Gatekeeper, the panel and the agent half. Requests that may change something need the bound host's `Origin`. Plugins receive only the attributes they declare; widening them waits for an administrator. Plain `authenticated` and `restricted` app tunnels still pass unsigned `Remote-*` headers. Reference: `packages/core/docs/01-concepts/security-model.md` (5f).
- **A re-created username never inherits the previous person's access**, and an erased user's personal data leaves the relay's directory, invitations and Gatekeeper's log and is anonymised in every agent half that had them (Authelia's own logs stay outside Lamaste's reach).
- **Erasure is sticky in the agent half.** Once a projection row is erased, no later `upsert` or `remove/deleted|unentitled` — what a relay restored from an older backup would replay — writes a username, name or address into it again; a reconcile counts such a change as a mismatch (audited). Restoring the relay: erase again whoever was erased after the backup (rotating the `directoryId` on restore is future work).
- **Erasure obligations outlive a plugin's feed.** A plugin's audience is its ledger of whom its halves received: it is no longer dropped when the plugin is uninstalled or stops declaring identity, only when no agent keeps its data (uninstall with purge, retained data purged or forgotten). Erasing a user rewrites their row in every plugin — inactive ones included — so a plugin that comes back replays the erasure; pending erasures list inactive plugins with retained data, marked as such (`pendingErasuresInactive`).
- **Reused usernames inherit nothing, really.** At every creation under a username a removed user held, Gatekeeper's principal is removed (not only when a cleanup was pending — a restored `gatekeeper.db` or a racing grant brought grants back) and Authelia's TOTP configuration and WebAuthn credentials are deleted (also at deletion and erasure); a username a deleted user held and nobody holds takes no grant or group membership (`409 username_deleted`); entitlement grants are created under the users lock, so none races a deletion; a username Authelia holds an OpenID Connect opaque identifier for is never given to a new user (`409 username_has_oidc_identity`): every relying party would take the new person for the old.
- **One offboarding**, keyed by `userId`, for every disable and removal — through the users API or adopted from `users.yml` by the reconcile (an out-of-band disable or deletion was not offboarded at all before): desktop sessions end (epochs keyed by `userId`, sessions bound to it), registry tokens are revoked, Gatekeeper drops its cached sessions, and on removal legacy plugin-access grants, the Gatekeeper principal and Authelia's second factors go.
- **A disable must persist.** After Authelia restarts the panel reads `users.yml` again and checks the change (Authelia's own password reset can rewrite the file over it); it makes the change once more, and when that does not stick either the answer says `ok: false`, `persisted: false` with a `persist` warning instead of reporting success.
- **Roles removed from a manifest stay removed:** once the version that drops them is installed and approved, they are taken out of every grant (a grant left without roles is revoked), audited; an uninstall with purge revokes the plugin's role grants; the approval preview counts the grants an identity change affects (`grantsAffected`).
- **The identity feed's changes travel sealed:** AES-256-GCM under a key derived from the installation secret (domain-separated from the settings secrets'), bound to the caller assertion's nonce and the batch envelope — the chisel server and whatever holds a loopback end of the internal tunnel never see a member in clear. Protocol 1 still (unreleased).
- **Readiness only after a complete sync:** users reach an agent half only once it has applied the feed up to the head after a complete replay, not as soon as it answers the notification.
- **Logs without personal data.** The panel and Gatekeeper no longer use Fastify's request logging (every URL with its query, every client address): one metadata line per request — method, route pattern, status, duration, certificate role; the client address only for certificate holders. The panel's log lines name users by `userId`; Gatekeeper's principal removal and access-log purge take the username in a body, never a URL. Operations guidance on journald, nginx and Authelia log retention: `packages/core/docs/05-operations/monitoring.md`.
- **Authelia's session cookie never reaches a tunnel or agent backend** (present since tunnels had authentication). nginx forwarded the browser's `Cookie` unchanged, and the `authelia_session` cookie is scoped to the base domain: any application on any agent — or whatever took a tunnel port on the relay — could harvest every visitor's session and replay it on every authenticated host and user surface. Every location proxying to a backend now sends `Cookie: $lamaste_backend_cookie` — the browser's cookies with every `authelia_session` pair removed by an http-level map create-lamaste installs (core `renderBackendCookieMap`, the cookie name Authelia is configured with), up to four pairs, and no `Cookie` at all past that.
- **Gatekeeper reads the session cookie alone.** It sends Authelia `authelia_session=<value>` and nothing else of the browser's cookies, refuses a request carrying two session cookies (`401`), keys its session cache by the cookie value and the tunnel host (a session Authelia accepted for one host was taken for every other), rate-limits per client address and host instead of one bucket shared by every visitor, and logs refusals with the tunnel and a reason, never the username.
- **The user surface, hardened.** A request another site started (`Sec-Fetch-Site` other than `same-origin` or `none`) is refused whatever its method; every answer carries `Cross-Origin-Resource-Policy: same-origin`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`, and no `Access-Control-*`; the relay's own errors are fixed texts; nothing is forwarded while the plugin's hosting is down (`503` — no user's request reaches a relay-loopback squatter once the health monitor has noticed; the admin API likewise answers `502` with the reason, or the plugin's `tunnel:down` fallback, without connecting to the port); a response still open when its user is disabled, loses the entitlement or other roles, or the host stops serving the route is ended within 5 seconds, and none lives longer than an hour (nginx's timeouts on these locations likewise). A binding is accepted, and served, only from a tunnel the plugin's hosting agent carries; a move, a revocation or a re-hosting re-renders the vhost, and an uninstall also releases bindings a racing bind left behind.
- **Paths and headers no framework can misread.** The shared path rule also refuses an encoded `%` (`%25`, which a router decoding twice reads as `%2e`); every caller assertion names an origin-form path (one leading `/`, no `//`, no scheme or host), for every caller kind. No agent half's answer passes `X-Accel-*` to nginx (which obeyed `X-Accel-Redirect` from the panel's port), on the admin API and the user surface alike, and no request reaches an agent half with a method or URL override header (`X-HTTP-Method-Override`, `X-Original-URL`, `X-Forwarded-Prefix`, …) — nor may a request hook set one.

## [4.4.1] - 2026-10-19

All lockstep packages, the desktop crate and its Tauri config move to 4.4.1; internal `@lamalibre/*` ranges become `^4.4.1`. A fix release: no migration, no agent change — upgrade the relay with the panel's Update action (`create-lamaste@4.4.1 --yes`) or a `create-lamaste@4.4.1 --yes` redeploy; agents on 4.4.0 keep working.

### Fixed

- **The panel installed plugins without its registry credential.** `POST /api/plugins/install`, the `npm pack` that stages an update, the install that applies an approved one and the `npm view` that pins an agent half ran npm as the machine configures it, so a package published only on a closed-scope registry — the first agent-hosted app plugin, `@lamalibre/market-indicators-server`, on Feria — failed with `Failed to install` while the panel held a credential for that very registry (it used it only to broker agents' tokens). Every npm call of the panel's own now runs with npm routed to the credential's registry for its scope and authenticated with the panel's service token, through a throw-away userconfig (0600 in a private temporary directory, `npm_config_userconfig`, removed once npm has run; the token is in no argument, environment variable or `.npmrc`). A `401` obtains the token again once and retries; a token still refused, or a `403`, fails naming the registry and the status, never the token. Without a credential nothing changes. `@lamalibre/lamaste/server`: `withRegistryUserconfig`, `npmRegistryStatus`, `NPM_USERCONFIG_ENV`, `npmNerfDart`; the agent's `withInstallNpmrc`, `renderInstallNpmrc` and `npmNerfDart` now live in core's shared `npm-userconfig` module (still exported from `@lamalibre/lamaste/agent`). The three-VM app-plugin harness no longer writes a `.npmrc` with the stand-in Feria's admin token into the panel's state directory, and spec 34 checks in the stand-in's record that the panel read both packuments and pulled the server package as `ci:<issuer host>/lamaste-server`. Reference: `packages/core/docs/04-api-reference/registry-and-oidc.md`.

## [4.4.0] - 2026-10-18

All lockstep packages, the desktop crate and its Tauri config move to 4.4.0; internal `@lamalibre/*` ranges become `^4.4.0`.

### Upgrade notes

**Upgrade the relay first, then the agents, then rebuild the agent halves.** A 4.4 relay believes an agent half's answers only when they carry its responder signature, and offers an agent for hosting only once its app host helper speaks protocol 2.

1. **The relay**: the panel's Update action (`create-lamaste@4.4.0 --yes` in a transient unit) or a `create-lamaste@4.4.0 --yes` redeploy. On its first start the panel applies migration `0012` (the settings cache and agent presence); the redeploy rewrites its secret holders' units so they dump no core (see Security).
2. **Every agent**: `sudo npm install -g @lamalibre/lamaste-agent@4.4.0`, then `lamaste-agent update` as the agent's user.
3. **On every agent that hosts app plugins' agent halves, run `sudo lamaste-agent apphost enable` again after upgrading lamaste-agent.** The helper it installs root-owned (`/usr/local/sbin/lamaste-apphost`) is not replaced by an upgrade of the package, and the 4.4 helper speaks app host protocol 2: it holds each agent half's port in a socket unit (see Security). Until it is installed, the agent refuses to install agent halves (`the app host helper speaks protocol 1; this agent needs 2`) and the relay does not offer that agent for hosting; agent halves already installed keep running under their 4.3 units until their next update.
4. **Agent halves built against 4.3 must be rebuilt** against this version of `@lamalibre/lamaste` (agent halves bundle it): the relay now believes an agent half's answers only when they carry its responder signature, and sends settings secrets sealed (see Security). An agent half that does not sign its answers is down (`app`) to the health monitor, its pages and API answer `502`, and its settings and hook calls fail as `unauthenticated`. Core's handlers now return the answer serialized — send `status`, `headers` and `bodyText` (byte for byte), and pass the request body as received. An agent half Lamaste installs must also listen via `agentHalfListenTarget()` — systemd holds its port; one that binds the port itself fails with `EADDRINUSE`. No production agent half exists yet; the rodeo fixtures are rebuilt.

### Added

- **Settings and secrets of agent-hosted plugins (slice 4).** A manifest with an `agent` block may declare `settings: { schemaVersion, fields[] }` — up to 50 fields of type `string`, `secret`, `integer`, `number`, `boolean` or `enum`, each with a key, a label and optional description, `required`, `default` (never on a secret, itself checked), `maxLength` (at most 4096, default 1024), `min`/`max`, `options` and a `pattern` that the form and the agent half test but the panel never runs. The **agent half is the system of record**: `GET /api/plugins/:name/settings` reads them from it through the internal tunnel while the hosting is up, and from the relay's cache otherwise — each non-secret field's effective value, each secret only as `{ set, setAt }`; `PUT /api/plugins/:name/settings { revision, values?, secrets? }` checks a partial change (no message ever repeats a value) and sends it to the agent half (`PUT /admin/settings`, caller `lamaste`), answering with its verdict: `400` and `422` with a message per field, `409` while an operation runs (`operation_running`), on a stale revision (`revision_mismatch`, with the current one) or before both sides run the same schema (`schema_mismatch`), `503 hosting_offline`, `502 settings_unsupported` for an agent half that predates settings. The relay's cache — non-secret values, when each secret was set, whether the plugin still needs configuration — is refreshed after hosting, after an update, when the plugin comes up, once when the panel starts and on every read, pruned of values whose field changed type when an update changes the schema, and dropped on unhost and uninstall. The plugin list carries `settings: { configured, missing, syncedAt }`; an update's preview `pendingUpdate.settings` — `{ added: [{ key, type }], removed: [{ key, type }], retyped: [{ key, from, to }], newRequired, secretToPlain }`, a retyped field's values dropped on both sides, never converted — outside the approval digest; relay hook inputs the effective non-secret values. Changes are audited as `plugin.settings.updated`, by key name. On the Plugins page, a plugin's card gains a Settings section — a form generated from the fields, secrets as masked inputs that say when they were set, with Replace and Clear, and a hint under a plain field whose name looks like a credential; read-only, with the reason, while the hosting is not active or is down — and a **Needs configuration** badge; the host dialog lists the fields a plugin declares, with their types, and an update's approval shows why it waits, the schema diff and what auto-approve did not cover. Settings live in the agent half's data directory, so they stay with its retained data, and a purge deletes them. Reference: `packages/core/docs/04-api-reference/agent-hosted-plugins.md` (Settings).
- `@lamalibre/lamaste/agent`: `settingsFromManifest`, `createSettingsStore` — `settings.json` and `secrets.json` in the agent half's data directory (0600, atomic, links refused), reconciled with the agent half's own schema on load (unknown and retyped values dropped, never converted; `settings.json` then records that schema's version), changes serialized with their schema version and revision checked — and `createSettingsHandler` (`GET`/`PUT /admin/settings`, `POST /admin/settings/reload`; caller `lamaste` only). `@lamalibre/lamaste`: `SettingsBlockSchema`, `SettingsFieldSchema`, `validateSettingsUpdate`, `settingsStatus`, `effectiveSettingsValues`, `settingsSchemaDiff`, the wire contract (`parseAgentHalfSettingsState`, `parseAgentHalfSettingsUpdate`, `AGENT_HALF_SETTINGS_PATH`, `AGENT_HALF_SETTINGS_RELOAD_PATH`, `AGENT_HALF_SETTINGS_MAX_BYTES`), the `SETTINGS_*` limits, and `callAgentHalf` — Lamaste's own call to an agent half's `/admin/*` through the tunnel (also from `@lamalibre/lamaste/server`), whose request `callAgentHalfHook` now shares. `@lamalibre/lamaste/server`: `isAgentHalfReservedPath`. `atomicWriteJSON` takes `refuseSymlink`.
- Authentication between the relay and an agent half (see Security). `@lamalibre/lamaste`: `RESPONDER_HEADER`, `signResponder`, `verifyResponder`, `bodySha256Hex`, `generateCallerAssertionNonce`, `encryptSettingsSecret`, `decryptSettingsSecret`, `SETTINGS_SECRET_ENCRYPTION_VERSION`, `normalizeSettingsErrorMessage`, `AGENT_HALF_HEALTH_PATH`; `signCallerAssertion` takes `nonce` and `bodySha256`, and a verifier's `verify(headers, method, path, { body, requireBodyHash })` answers with `responder(status, body?)` and `decryptSettingsSecret(key, baseRevision, sealed)` — closures over the secret that verified the request, which never leaves the verifier. `@lamalibre/lamaste/agent`: `createHealthHandler({ verifier, check? })` (`GET /admin/health`), `responderHeaderFor(verified, status)` for an agent half's own routes, and `agentHalfListenTarget({ port? })` — `{ fd: 3, host: '127.0.0.1' }` when systemd passed exactly one socket (`LISTEN_PID`/`LISTEN_FDS`, cleared from `process.env` on reading), else `{ host: '127.0.0.1', port }` for an agent half installed by hand; pass it to `server.listen()` or Fastify's `app.listen()`. `@lamalibre/lamaste/server`: `isServiceWorkerRequest`. `lamaste-apphost status` reports each agent half's `socket` state.
- **Settings changed outside Lamaste are reported.** Only Lamaste writes a plugin's settings, so the relay remembers the agent half's revision it last wrote or adopted; a read at any other revision — a change made with the installation secret on the agent, or files restored there — records `plugin.settings.changed-outside-lamaste` in the audit log (actor `lamaste`; the names of the settings that differ, `fromRevision`, `revision`, the agent — never a value), warns the administrators, and adopts it, so each change is reported once. A change whose answer was lost (a timeout) is remembered by its key names and, when a later read finds it stored, audited then as the administrator's (`plugin.settings.updated`, `confirmedLater: true`). The panel reads every reachable hosting's settings once when it starts, so a change made while it was down is seen too.
- `lamaste-server plugins settings <name> [--json]` — each field's value (a secret only as set or not), what is missing, where the values were read from, and the hosting in the panel's words — and `lamaste-server plugins configure <name> [--set key=value]... [--clear key]... [--secrets-stdin]`: one change from one read, `--set` parsed by the field's type and refused for a secret, which comes only from stdin (`{ "key": "value" | null }`) or, in a terminal without flags, from a masked prompt — the interactive mode asks field by field and confirms which keys change. The panel's refusals are explained: each field's message, a stale revision, an offline hosting.
- `AdminClient` gains `getPluginSettings` and `updatePluginSettings` (desktop commands `admin_get_plugin_settings` and `admin_update_plugin_settings`, the body on curl's stdin), so the Settings section works in the desktop app's server mode; the desktop's refusals of settings changes and plugin operations carry the panel's `status`, `code` and per-field `errors`, as the web client's do.
- **Hosting-agent presence and offline state.** The relay records each agent's last contact — any agent-certificate call of `GET /api/tunnels/agent-config`, its sync every 30 s — in memory and, at most once a minute per agent, in `state.db`: `lastSeenAt` on `GET /api/certs/agent`, `agentLastSeenAt` on hostings and on the settings view; revoking the agent forgets it. While an agent-hosted plugin's hosting is down, its panel pages say "Hosting agent <label> is offline since … — last sync …" (the tunnel) or "The agent half is not responding since …" (the application) instead of fetching the bundle, check again every 10 s and open once it is up; the sidebar marks them, the plugin's card shows the outage, and `lamaste-server plugins settings` prints it.
- serverd migration `0012_plugin_settings_and_presence.sql` (`plugins.settings`, `plugin_settings`, `agent_presence`).
- E2E three-VM `37-app-plugin-settings` (configuring through the API and through the CLI with `--secrets-stdin`; the agent half proves by digest that it holds the secret, which is in no relay file, journal, API response, audit entry or process argument; reading returns `{ set: true }`; refusals and the `/admin/settings` reservation; the agent's files 0600 and the account's; an update that retypes a field and adds a required one; unhost keeps the settings, rehost restores them, purge removes them) and `38-app-plugin-offline` (the agent VM stopped: `down`/`tunnel`, presence frozen, settings read from the cache, changes refused with `503`; the agent back: changes accepted), single-VM `31-plugin-settings` (manifest refusals, the panel's checks without values, the round trip on loopback, a stopped agent half; a squatter on the half's port receiving a sealed secret and the relay answering `unauthenticated`), with the socket-activation, squatter and approval-gate checks added to 29 and 34–37 — green on fresh VMs (2026-10-17): the full three-VM suite 38/38 (37 159/159, 38 56/56, 34 211/211, 35 100/100, 36 83/83) and the single-VM suite (1–30 in one run; 31 152/152 on a fresh host after a fix to its own scan).

### Changed

- The app host protocol is 2 (`APPHOST_PROTOCOL_VERSION`, the helper's `status`): a socket unit holds each agent half's port, its unit restarts always and dumps no core. An agent refuses to install agent halves through a protocol 1 helper, and the relay's host eligibility refuses its agent, both naming `sudo lamaste-agent apphost enable`.
- Besides `/admin/hooks*`, the forwarder never forwards `/admin/settings*` (`404`): Lamaste writes a plugin's settings there after its own checks. A path is reserved when its segment after `/admin` — percent-decoded until it is stable (at most three rounds; one that still decodes, or does not decode, is reserved), lower-cased and stripped of everything but `a-z0-9` — starts with `hooks` or `settings`, so `/admin/Settings`, `/admin/%2573ettings`, `/admin/settings.json` and `/admin/hooks-v2` are reserved alike; an agent half's own admin routes cannot be named so.
- `createAgentHookHandler` and `createSettingsHandler` take the request body as received (a `Buffer` or a string; a parsed object is `400` "The body must be passed as received") and return `{ status, body, bodyText, headers }`: send `headers` and `bodyText`, byte for byte. `callAgentHalf`'s `body` may be a function of the assertion's nonce, and its failures include `unauthenticated`. `settingsSchemaDiff` is typed — `added`/`removed` `[{ key, type }]`, `retyped` `[{ key, from, to }]`, `newRequired`, and `secretToPlain`. The audit entry `hooks.auto-approve.withheld` carries a stable code per reason (`codes`: `agent-half.added`, `agent-half.package`, `agent-half.system-packages`, `agent-half.entry`, `agent-half.memory-max`, `settings.secret-to-plain`) beside the sentences. A settings change is accepted while the hosting's health is `unknown` (right after hosting) in the panel's form too, as the API and the CLI already did: writable while the hosting is active and not `down`.
- An administrator's approval of a pending update is audited when the update starts under it — after the version is fetched again and found to be what was shown — not when it is requested, so a refused approval leaves no `hooks.approved` entry; an update's `hooks.approved` (by an administrator or auto-approve) names what it covered (`codes`).
- `lamaste-server plugins hooks` and `plugins update` print why a pending update waits (`approvalRequired`, a secret turned plain in red), its settings schema diff — types, retypes `from → to`, newly required fields, a warning for secrets that become plain values — what auto-approve did not cover beyond that, and an `approve-hooks` command that names the update's version (`--digest <sha256> --version <v>`, `--version <v>` alone for an update without a digest); `plugins configure` counts names the schema does not know (`2 unknown settings`) instead of naming them, explains an answer that did not authenticate itself, and strips control and bidirectional characters from everything a manifest, an agent half or the panel supplies before printing it.
- A relay hook's lifecycle input carries the plugin's effective non-secret settings in `settings`, which was always `{}`; agent hooks still get `{}`. `pendingUpdate` is `{ version, digest, stagedAt, relay, agentHalf, settings, autoApproveWithheld }`.
- An agent-hosted plugin's panel pages no longer fetch the plugin's bundle while its hosting is down, missing, or being set up or removed — they showed `Failed to load plugin panel`, after up to 30 s when the agent half hung — but say why and open once the hosting is up (see Added).
- The panel's sidebar reads the plugin list through the query the Plugins page and the plugin pages read, so it follows installs and hostings as they change, without a list request of its own.
- `atomicWriteJSON` creates its temporary file exclusively (`wx`), never through a file or link already there, and on failure removes only a temporary file it created.
- `lamaste-server` needs Node.js 20.12 or later and depends on `@clack/prompts` (the interactive `plugins configure`). The relay's installer already requires 22.13.

### Fixed

- **An agent enrolled again on its label could not host a plugin for up to a day.** The agent's sync reported its host facts only when they changed since its own last report, or a day after it. Enrolling it again on the same label (`lamaste-agent setup`: a new certificate and a new record on the relay) or restoring the relay from a backup left the relay with no host facts, or old ones, while the agent believed them reported — so hosting failed ("the app host helper is not enabled") until the next day's report. `GET /api/tunnels/agent-config` now tells an agent the hash of the host facts the relay stores for it (`hostFactsHash`, `null` when none; never in an administrator's `?agent=` answer), and the sync reports them whenever that is not the hash of its own: the relay has them again after one sync. `hostFactsHash` moved to the root `@lamalibre/lamaste`, which the relay computes it with (`@lamalibre/lamaste/agent` still exports it). Behind a relay without the field the agent reports as before.

### Security

- **Whatever takes an internal tunnel's loopback port gets nothing and serves nothing.** The internal tunnel ends on loopback ports every local process can reach — and take: on the relay while the hosting agent is offline, on the agent while the agent half restarts. A process holding one received Lamaste's calls in clear and could answer them as the agent half: pass the health probe, take a settings change with its secrets, replay a caller assertion with another body, serve the plugin's `panel.js` into the panel's own document. All three directions are now keyed with the installation secret. **Assertions bind the body:** Lamaste's calls with a body sign the SHA-256 of the exact bytes (`bodySha256`), which the agent half's hook and settings handlers require — another body is `wrong_body`. **Answers authenticate themselves:** every answer an agent half gives a verified request carries `X-Lamalibre-Responder`, `base64url(HMAC-SHA256(secret, "lamaste.responder.v1\n" + nonce + "\n" + status + "\n" + (bodySha256 | "-")))` over the request's nonce, the status and — for Lamaste's own, buffered calls — the exact answer body (`-` for forwarded answers, which stream); **every `/admin/*` response of an agent half must carry it**, and core's handlers, `createHealthHandler` and `responderHeaderFor` produce it. Without it a settings or hook call fails (`unauthenticated`; a settings change answers `502 unauthenticated`), the health probe counts the application as down, and the forwarder answers `502` (`reason: "app"`) before a status, header or byte reaches the client; the header is never passed on. **Secrets travel sealed:** each secret of a settings change crosses the tunnel as `{ v: 1, iv, ct }` — AES-256-GCM under a key derived with HKDF-SHA256 from the installation secret per plugin, bound to the plugin, the call's nonce, the field and the revision — which the agent half opens with the secret that verified the call (`422` "Could not be decrypted" otherwise). The forwarder also strips `Service-Worker-Allowed`, `Clear-Site-Data` and every `X-Lamalibre-*` header from answers and refuses a request for a service worker's script (`Service-Worker`, `403`), so an answer cannot install a service worker over the panel or wipe its storage. Plugin admin bundles still share the panel's document — a documented boundary until plugin UIs are isolated in sandboxed frames — and the hosting agent's account and the agent half's own account hold the installation secret, so they stay able to read secrets in transit; changes they make to the settings are reported (see Added). Reference: `packages/core/docs/04-api-reference/agent-hosted-plugins.md` (Authentication between the relay and the agent half), `01-concepts/security-model.md` (5e).
- **An agent half's port is held by systemd.** Beside each agent half's unit, `lamaste-apphost` writes a socket unit `lamalibre-app-<route>.socket` (root 0644; `ListenStream=127.0.0.1:<port>` from the plugin config; `Accept=no`), which the unit requires. systemd passes the listening socket as descriptor 3 on every start, so the port stays bound while the agent half restarts, is updated or is stopped — no other local process can take it in between, on every distribution, and the agent half's UDP is untouched. A new port stops the agent half and the old socket before the new one listens; a rotated secret changes and restarts nothing. Removing an agent half stops, disables and deletes both units. Agent half units also get `LimitCORE=0` and `Restart=always` (a stopped agent half whose socket still listens would otherwise be started by each connection until systemd's start limit failed the socket and released the port).
- **No core dumps of the relay's secret holders.** The units of the panel (CA key, installation secrets, settings secrets in transit), Gatekeeper (its API secret, Authelia sessions) and the hook runner (the application data a hook inspects) set `LimitCORE=0`, soft and hard.
- **The relay ran a manifest's regular expression at every start.** The manifest schema tested a settings field's default against its own `pattern`, and the relay validates manifests at install, at update and on every start — so a catastrophic pattern with a default it does not match stalled the panel each time it started. The relay now only compiles a pattern; the agent half tests the default against it when it reads its own manifest (`settingsFromManifest`). Further settings hardening from the same review: names the schema does not know are counted (`2 unknown settings`) and never repeated — by the panel, the agent half and `lamaste-server` alike — since a token pasted where a key belongs must not come back; the agent half's per-field messages reach an administrator only when they are messages Lamaste's own validation produces, under keys of the installed schema (`normalizeSettingsErrorMessage`; anything else reads `Invalid value`); a secret's `setAt` must be an ISO 8601 UTC timestamp; labels, descriptions, options, string defaults and patterns refuse control and bidirectional-override characters; settings bodies are bounded at 2 MiB (the largest valid change, sealed secrets included, with a margin).
- **Settings secrets stay out of browsers' password managers.** The panel's form took a secret in a password input, which browsers offer to save — and sync — whatever its `autocomplete` says (`new-password` only stops autofill). It is now an uncontrolled text input masked with `-webkit-text-security: disc` (Chrome, Edge, Safari; Firefox since 114), with no form history, no copying out, read once on submit and emptied; a browser that cannot mask it says the value shows as it is typed.
- **An update that turns a secret setting into a plain one always waits for an administrator's approval** (`settings.secret-to-plain`): the secret is dropped, but whatever is typed into the field next is kept on the relay and shown in clear, which a plugin release must not decide on its own. Settings stay outside the approval digest — this is a gate of its own on that one schema change — so the update waits even when its digest is the one already approved, when the plugin declares neither relay hooks nor an agent half Lamaste installs, and whether or not auto-approve is on; before, only auto-approve was withheld for it, and an update that needed no approval applied at once. It waits as an update with a changed digest does — the same pending update in `GET /api/plugins/:name/hooks` and the update response, now saying why it waits (`pendingUpdate.approvalRequired: [{ code, reason }]`, `digest.unapproved` and `settings.secret-to-plain`) — and one approval covers both: `POST /api/plugins/:name/hooks/approve` with the digest it shows, or `{ digest, version }` (`{ version }` alone when it has no digest; `lamaste-server plugins approve-hooks <name> --version <v>`). Approved, the version is fetched again and must turn no other secret plain than those shown (`409` otherwise). It is audited (`plugin.update.awaiting-approval` with the `codes` it waits for; with auto-approve on, `hooks.auto-approve.withheld` as before) and notified with its reasons, and the panel and the CLI show why it waits and warn about it in its preview. When an update changes the settings schema, the relay's cache is pruned in the transaction that installs the new schema, so a value whose field became a secret is never shown beside it and a secret whose field became a plain value is no longer reported set.
- **App plugins' secrets never rest on the relay.** A plugin's secret settings travel from an administrator's request — the panel's form, `lamaste-server plugins configure` (masked prompt or stdin, never an argument; a secret given with `--set` is refused, with the advice to rotate it) or the desktop app (curl's stdin) — through the internal tunnel, sealed, to the agent half, which alone stores them (`secrets.json`, 0600, its own account's). The relay keeps the non-secret values and when each secret was set, in a table with no column for a value; no log line, error, API response, audit entry, notification, process argument or relay file carries one, and an agent half's per-field messages are normalized before they are passed on. Only Lamaste reads and writes settings: the forwarder reserves `/admin/settings*` in every spelling, and the agent half's handler answers only the caller `lamaste`. A manifest's `pattern` runs in the browser and the agent half, never in the panel process or as root. Reference: `packages/core/docs/01-concepts/security-model.md` (5e).

## [4.3.1] - 2026-10-18

All lockstep packages, the desktop crate and its Tauri config move to 4.3.1; internal `@lamalibre/*` ranges become `^4.3.1` — lamaste-agent and lamaste-agentd call `sweepStaleCurlConfigs`, new in `@lamalibre/lamaste` 4.3.1, and a redeploy that keeps an older lockfile must not pair them with core 4.3.0.

### Upgrade notes

The relay and the agents can be upgraded in either order: nothing in 4.3.1 changes what they say to each other.

1. **The relay**: the panel's Update action (`create-lamaste@4.3.1 --yes` in a transient unit) or a `create-lamaste@4.3.1 --yes` redeploy. It brings the server CLI's panel verification (see Security) and a production build of the panel (see Fixed). `lamaste-server`'s panel-backed commands now refuse while panel 2FA is on, saying why — they never worked then.
2. **Every agent**: `sudo npm install -g @lamalibre/lamaste-agent@4.3.1`, then `lamaste-agent update` as the agent's user.
3. **Desktop app: a server added before this version has its panel's TLS key pinned on its first connection** (see Security). Compare the pin its card on the Servers page shows with `sudo lamaste-server panel-pin` on the relay. After reinstalling a relay or replacing its IP certificate, use **Re-pin** on the card (and `lamaste-agent panel reset-pin` on its agents).

### Fixed

- **create-lamaste up to 4.2 vendored a development build of the panel**: built in a shell that exported `NODE_ENV=development`, Vite emitted React's development build — slower, and carrying the absolute path of every source file on the machine that built it. (4.3.0 was published from production builds.) `vite build` is now a production build whatever `NODE_ENV` the shell exports (the panel, the agent panel, the desktop app), and packing refuses a development bundle: create-lamaste's vendoring, lamaste-agent-ui, and lamaste-agentd — whose `panel-dist/` its prepack now rebuilds from lamaste-agent-ui's `npm run build` output, emptied first, where a hand-run copy used to leave stale assets (the root `build:agent-panel-web` script is gone). create-lamaste's vendoring also refuses to pack without Gatekeeper's build instead of skipping it.
- The panel's sidebar showed `v0.1.0` whatever version was installed, and the agent panel's and desktop app's Settings page said "Lamaste Desktop v0.1.0" — in the agent panel too. Both now show the installed version, read from their package at build time; the agent panel names itself.
- **The agent's programs swept every curl config file in its directory when they started**, including one another process had just written and not yet handed to curl — another `lamaste-agent`, the agent daemon (each time it created a panel client, so also its own requests in flight) or the desktop app, which now writes one for every panel call. A request whose config vanished failed. Only files older than five minutes are removed now (`sweepStaleCurlConfigs` in `@lamalibre/lamaste/agent`).

### Security

- **`lamaste-server` sent its panel requests to whatever listened on `127.0.0.1:9292`, without verifying it.** The CLI runs as root and reaches the panel through nginx's IP vhost on loopback, with curl's `-k`. Port 9292 is not privileged, and nginx does not always hold it — panel 2FA switches the IP vhost off, and nginx may be stopped — so any local user could listen there and receive the CLI's requests: the registry token of `registry-credential set`, plugin settings and secrets, every other body, and the admin client certificate's handshake. The CLI now refuses before connecting when panel 2FA is on or the IP vhost is not enabled, and verifies the listener against the vhost's own certificate, read from disk as root (`/etc/lamalibre/lamaste/pki/self-signed.pem`, curl `--cacert` for the address it names, connected to `127.0.0.1`), never with `-k`. It offers forward-secret TLS 1.2 suites only, so an impostor — even one presenting the public certificate — fails the handshake before the client certificate is presented; curl reads no `.curlrc` and uses no proxy. A failed verification says that nothing was sent. With panel 2FA on, the panel-backed commands (tunnels, sites, plugins, registry credential, push install, audit, chisel) did not work before either — nothing listened, and the panel requires a 2FA session the CLI cannot hold — and now say why. New: `lamaste-server panel-pin` prints the pin of the panel's IP certificate, to compare with what agents and the desktop app pinned.
- **The desktop app called panels without verifying them (`-k`).** A machine on the path to a panel reached at its IP address could answer in its place and receive what the app sends — TOTP codes and the 2FA session cookie, new users' passwords, the storage keys it pushes, the admin client certificate's handshake — and the hardware-bound upgrade (`create-lamaste-admin`, also run by hand) installed whatever CA such an impostor answered with as **trusted in the login keychain**. A panel reached at its domain is now verified by its Let's Encrypt certificate; a panel at its IP address, whose certificate is self-signed, by the pin of its public key, per server (`panelServerPubkeySha256` in `servers.json`, the form agents keep): read from the server over SSH by cloud provisioning and the admin recovery (lamaste-cloud), reported by `create-lamaste --json` (or read from the certificate file) for a local install, taken from the agent's config when the registry is migrated, otherwise from the first connection. The Servers page shows it on the server's card; only **Re-pin** there replaces it, after showing the key the panel presents now. Every call — admin requests, 2FA, health checks, the panel update, file transfers — carries the pin, and a different key ends the connection before anything is sent; calls with an agent certificate use the agent's own pin, and an IP panel without a pin is refused, never reached unverified. `create-lamaste-admin` takes `--panel-pin` (the app passes it) and, run by hand against an IP address, shows the key the panel presents before the operator confirms. The user-access client lost its branch that skipped verification for a host given as an IP address (it only ever calls `panel.<domain>`).
- **The server CLI and the desktop app put request bodies in curl's arguments**, which other local users can read (`ps`, `/proc/<pid>/cmdline` on Linux). `lamaste-server registry-credential set --token-stdin` read the registry token from stdin or `LAMASTE_REGISTRY_TOKEN` and then passed it to curl as `-d '{"auth":{"kind":"token","token":…}}'` — and when curl failed, the error the CLI printed repeated that command line, token included. The desktop app did the same with every admin request — 2FA codes, new users' passwords, the storage keys it pushes to a panel — and passed the panel's 2FA session cookie as `-b lamaste_2fa_session=…`. Both now hand curl the body on stdin (`--data-binary @-`). The desktop puts the 2FA cookie in the private 0600 curl config file (`-K`) that holds the client certificate's password, refusing a value with a line break; its calls to lamaste-agentd pass the body with the token, in one curl config on stdin (`-K -`). The server CLI wrote the P12 password's config file under a random name in the shared `/tmp` without `O_EXCL`; it is now created exclusively (0600) in a private `mkdtemp` directory (0700) that is removed on every path. `lamaste-agent setup` sent the one-time enrollment token in curl's arguments too, `LAMALIBRE_LAMASTE_ENROLLMENT_TOKEN` notwithstanding; that body goes on stdin as well. The server CLI also removes that directory when it is interrupted or terminated mid-request (SIGINT, SIGTERM), then ends by the signal as before; the desktop refuses any curl argument that could make curl read stdin in any spelling curl accepts (`-K-`, `-T-`, `-b-`, `-sK-`, `-d@-`, `--data-binary=@-`, `--config=-`, `files=@-`, `name=<-`).

## [4.3.0] - 2026-10-17

All lockstep packages, the desktop crate and its Tauri config move to 4.3.0; internal `@lamalibre/*` ranges become `^4.3.0` — Gatekeeper's and `lamaste-cloud`'s too, which accepted any version of `@lamalibre/lamaste` (see Fixed).

### Upgrade notes

**Upgrade the relay first, then the agents.** lamaste-agentd 4.3 accepts a request from the relay only with a relay assertion, which a 4.3 relay sends and an older one does not: a 4.3 agent behind an older relay refuses its agent-panel and plugin-tunnel requests (401) until the relay is upgraded. A 4.3 relay still sends the `X-SSL-Client-*` headers older daemons read, so their panels keep working — with the flaw described under Security — until they are upgraded. This reverses the agents-first order of 4.0, whose Chisel change no 4.2 agent needs.

1. **The relay**: the panel's Update action (`create-lamaste@4.3.0 --yes` in a transient unit) or a `create-lamaste@4.3.0 --yes` redeploy. The redeploy upgrades Node.js from NodeSource when it is older than 22.13 (the hook runner's permission model), installs the hook runner units and `lamaste-priv hooks`, and redeploys Gatekeeper with core 4.3 (see Fixed). On its first start the panel applies migrations `0006`–`0011`, creates its relay signing key (`/etc/lamalibre/lamaste/relay-signing-key.json`, 0600) and rewrites existing tunnel, static site and auth portal vhosts (see Security). Plugins installed before keep working as they did; hosting one on an agent is a new, explicit step.
2. **Check the panel's startup log** (`journalctl -u lamalibre-lamaste-serverd`) for `Left tunnel vhosts as they are`, `Left site vhosts as they are` and `Failed to rewrite … vhost`. A tunnel vhost the panel could not rewrite answers 403 to everyone until it is (Gatekeeper refuses its old subrequest); a static site vhost it could not rewrite still names the client's `Host` to Authelia (see Security). Fix what the log names and restart the panel. Note the key id of `Relay assertion signing key ready` for step 4.
3. **Every agent**: `sudo npm install -g @lamalibre/lamaste-agent@4.3.0`, then `lamaste-agent update` as the agent's user. On Linux agents with the agent panel, `update` also rewrites the panel's user unit so it starts at boot (see Fixed); `lamaste-agent panel --enable` does the same.
4. **Agents that are to host app plugins' agent halves** (Linux, systemd) need `lamaste-agent` installed root-owned — the `sudo npm install -g` of step 3, never a user-owned prefix — and the app host helper enabled once: `sudo lamaste-agent apphost enable` (`--user root` when the agent runs as root). It pins the relay's signing key; compare the key id it prints with the one from step 2. **After replacing the relay's signing key**, run `sudo lamaste-agent apphost pin` on each such agent — until then its helper refuses the relay's app jobs.

Also:

- **Push-install windows opened before this version were never stored** (see Fixed): open them again. A stored default push-install policy whose actions were never edited now also allows `uninstall`; an edited one stays as it is — add `uninstall` to let it remove agent halves.
- Two installed plugins whose names share a route (`fx` and `fx-server`) keep it for the one installed first; the other can be uninstalled but not hosted until it is reinstalled under a route of its own (migration `0010`).

### Added

- **Agent-hosted plugins with an agent half (slice 2a of `plugin-development/design/agent-hosted-app-plugins.md`).** A manifest may add an `agent` block to `"hosting": "agent"` (`agent.requires`: `node`, `os`, `systemPackages` — validated now, checked by the install flow of a later slice); such a plugin may declare panel pages. **Hosting** it on an agent (`POST /api/plugins/:name/hosting {agentLabel}`; `GET`/`DELETE` the same path; the Plugins page; `lamaste-server plugins host|unhost|hosting`) creates, as one operation that rolls back on failure: an **internal plugin tunnel** (`exposure: "internal"` — the chisel grant on a relay-loopback port assigned from the new range **21000–21999**, no hostname, certificate or access mode; listed by `GET /api/tunnels` with `subdomain: null`; not changeable through the tunnels API), a 32-byte **installation secret**, and the implicit capability `plugin:<route>:host` on the hosting agent's certificate. The panel then **forwards** `/api/<route>/*` to the agent half's `/admin/*` over the tunnel — streaming both ways, the tunnel's body limit, a 30 s headers timeout, server-sent events unbuffered, the caller's cookies and `Authorization` never passed, `Set-Cookie` never returned, a clean `502` when the agent half is unreachable — with a signed **caller assertion** (`X-Lamalibre-Caller`: plugin, caller, method, path, 60 s validity, nonce) the agent half verifies with `createCallerAssertionVerifier` from `@lamalibre/lamaste/agent`. The hosting agent's `lamaste-agent sync` fetches the secret (`GET /api/agents/me/plugin-config/:route`, hosting agent only), writes `agents/<label>/app-plugins/<route>.json` (0600) and acknowledges it; **rotation** (`POST /api/plugins/:name/hosting/rotate-secret`, `lamaste-server plugins rotate-hosting-secret`) keeps the previous secret in use until the agent acknowledges the new one. A **health monitor** probes every hosting every 10 s and tells a tunnel that is down from an application that is down (3 failures down, 2 successes up), shown on the Plugins page, `GET /api/plugins/:name/hosting` and `lamaste-server plugins list`. Uninstalling a hosted plugin removes tunnel, secret and capability. Reference: `packages/core/docs/04-api-reference/agent-hosted-plugins.md`.
- **Lifecycle hooks for agent-hosted plugins (slice 2b).** A manifest with an agent half may declare `hooks`: **relay hooks** (install, uninstall, request and tunnel-state stages) that Lamaste runs in a sandboxed per-plugin runner — never in the panel — and **agent hooks** the agent half answers at `POST /admin/hooks/<stage>`. Every Lamaste step is wrapped _relay pre → agent pre → Lamaste → agent post → relay post_: hosting a plugin (`POST /api/plugins/:name/hosting`) and removing it now run its **install / uninstall pipelines** as **operations** (`202 { operation }`, followed at `GET /api/plugins/:name/operations[/:id]`, in the panel and by `lamaste-server plugins host|unhost`); a failing pre stage leaves nothing, a failing post stage rolls back. The installation secret reaches the agent before the tunnel is granted and leaves after it is removed, so the agent's own pre-tunnel and post-teardown stages run on its loopback, delivered as **agent jobs** in `agent-config` and reported to `POST /api/agents/me/jobs/:id/result`. **Request hooks** run in the forwarder on the routes they name (`createHookedForwarder`): `pre-forward` validates and rejects before anything enters the tunnel, `post-forward` passes, replaces or blocks the response; buffering is bounded, fail closed by default (fail-open allowed and shown). **Tunnel-state hooks** follow the health monitor: `tunnel:down` may return the response the forwarder serves while the plugin is down; the agent half is told by its agent's sync from the relay's view. Effects (`audit`, `notify-admins`, `log`) are performed by Lamaste, declared and rate-limited. Reference: `packages/core/docs/04-api-reference/lifecycle-hooks.md`.
- **Approval of relay code.** Relay hooks run only after an administrator approves their **digest** (declarations + the module's SHA-256): `GET /api/plugins/:name/hooks`, `POST …/hooks/approve`, per-plugin **auto-approve** for later changes (off by default, `PUT …/hooks/auto-approve`), the Plugins page's Lifecycle hooks panel and `lamaste-server plugins hooks|approve-hooks|auto-approve`. Every approval is audited with the certificate serial.
- **Shared hook `lamaste:secret-scan`** — scans responses on the routes a plugin names for private keys and provider tokens (`credentials`, `jwt`, `assignments` rule packs), redacting (`[REDACTED:<rule>]`, JSON-safe, no re-serialisation) or blocking; rules are versioned per pack and ride Lamaste releases (`hooks.rules-updated` audited).
- **Updating an agent-hosted plugin in place**: `POST /api/plugins/:name/update {version?}` reads the new version without installing it; a changed relay hook set waits for approval (the installed version stays live) unless auto-approved; the install pipeline runs with `phase: "upgrade"` and a failure restores the previous version. `lamaste-server plugins update|discard-update`, the panel's Update button.
- **Audit log and panel notifications**: `GET /api/audit`, `GET /api/notifications`, `POST /api/notifications/read`, the panel's Audit page, `lamaste-server audit`. Installs, uninstalls, hostings, updates, approvals and plugin hook effects are recorded (metadata only).
- `@lamalibre/lamaste/hooks` (new subpath): the hook contract, `defineRelayHooks`, `defineAgentHooks`, route patterns, the runner protocol and the secret scanner; `@lamalibre/lamaste`: `HooksBlockSchema`, `relayHookSetOf`, `relayHookSetDigest`, `relayHookSetPreview`, `callAgentHalfHook`; `@lamalibre/lamaste/server`: `createHookedForwarder`, `callRelayHook`, `validateHookDecision`, `readTarballFiles`, hosting phases; `@lamalibre/lamaste/agent`: `runAgentJobs`, `syncAgentTunnelHooks`, `createAgentHookHandler`. Caller assertions gain the caller `{ type: 'lamaste' }` (Lamaste's own calls; the health probe uses it).
- create-lamaste: the hook runner units (`lamalibre-lamaste-hooks@.socket/.service`), `lamaste-priv hooks install|activate|restart|remove`, and a Node.js floor of 22.13 (the permission model) checked on install and redeploy.
- serverd migrations `0007_audit_and_notifications.sql`, `0008_plugin_hooks.sql`.
- `@lamalibre/lamaste`: `INTERNAL_PLUGIN_PORT_RANGE`, `isInternalPluginPort`, `pluginHostCapability`, `hasAgentHalf`, `AgentBlockSchema`, caller assertions (`signCallerAssertion`, `verifyCallerAssertion`, `NonceStore`, `generateHostingSecret`); `@lamalibre/lamaste/server`: `createTunnel({ exposure: 'internal' })`, `assignInternalPluginPort`, the plugin hosting store, `agentForwarderPlugin`, `startPluginHealthMonitor`; `@lamalibre/lamaste/agent`: `syncAppPluginConfigs`, `createCallerAssertionVerifier`, the app-plugin config file helpers; `GET /api/tunnels/agent-config` gains `appPlugins`.
- serverd migration `0006_plugin_agent.sql` (`plugins.agent`).
- E2E: single-VM `29-agent-hosted-plugin-forwarding` and three-VM `31-agent-hosted-plugin-tunnel` (asynchronous hosting); single-VM `30-lifecycle-hooks` (approval, the hook runner's sandbox, request hooks, secret-scan redaction, fail-closed timeouts, tunnel fallback, updates and auto-approve, rollback) and three-VM `33-lifecycle-hooks-agent` (agent jobs before the tunnel and after it, tunnel:down/up on both machines, rollback on failing agent stages) — all green on fresh VMs.
- **App plugins' agent halves installed onto an agent from the panel (slice 3).** A manifest's `agent` block may name the agent half's package and how it runs: `agent.package` (an `@lamalibre/` package published at the plugin's version, one bundled tarball) and `agent.service` (`entry`, optional `memoryMax`). Installing such a plugin — or staging an update — pins the package's tarball integrity from the registry (`npm view … dist.integrity`, SHA-512 only), and the approval digest covers it with the service and the system packages (`agent.requires.systemPackages`). **Hosting** it then installs the agent half as a step of the install pipeline, after the reservation and before the agent's `install:pre-tunnel`, as an `app-install` agent job: the agent's sync fetches exactly the pinned tarball (`npm pack --ignore-scripts` with a panel-brokered registry token), checks its SHA-512 and hands it to the agent's root helper, which installs and starts it as a hardened systemd service under an account of its own. **Unhosting** and **uninstalling** remove it (`app-remove`; data and account kept unless `?purge=true`, `--purge`, or the panel's purge option); an **update** installs and activates the new agent half before the relay package and activates the previous version on failure (`app-activate`); a rollback removes it again. Each is a **push**: the agent must be eligible — `GET /api/plugins/:name/hosting/eligibility`, `lamaste-server plugins eligibility`, the host dialog; `409 agent_not_eligible` with the reasons — and the push-install gates must allow `install`, `update` or `uninstall` of the agent package (`push_install_refused`). Auto-approve covers a new version of the same agent half but is withheld for one that changes what runs as root (a new agent half, another package, added system packages, another service entry or memory limit; `hooks.auto-approve.withheld`). New audit actions `plugin.agent-half.installed|activated|removed|purged|retained-data.forgotten`. A manifest without `agent.package` is hosted as before, its agent half installed by hand. Reference: `packages/core/docs/04-api-reference/agent-hosted-plugins.md` (Hosting with an agent half) and the new `app-host.md`.
- **`lamaste-apphost`, the app host helper** (shipped in `@lamalibre/lamaste-agent`): a root-owned Node.js program using built-ins only, installed with one sudoers rule (`env_reset`, Node.js variables deleted, validated with `visudo -c`) by `sudo lamaste-agent apphost enable` — only from a root-owned install — with `pin`, `status`, `relay-keys`, `remove` (as the operator, for an agent its relay cannot reach) and `disable`. It validates every argument, derives every path, takes content on stdin and never echoes it; checks and unpacks the tarball itself (POSIX ustar, only regular files and directories under `package/`, no links or devices), enforces the bundled rule (no dependencies, no install scripts, no `binding.gyp`) and installs every file root-owned 0644. It creates the account `lamaste-app-<route>` (`lamaste-app-<2 characters>-<16 hex of SHA-256>` for routes over 18 characters; its route in the comment), `/opt/lamalibre/apps/<route>/<version>` with `current` and `previous`, `/var/lib/lamalibre/apps/<route>` (0700), `/etc/lamalibre/apps/<route>/plugin-config.json` (0600), a root-owned owner record per route, installs approved system packages with `apt-get --no-install-recommends` (Debian and Ubuntu), and writes `lamalibre-app-<route>.service` from a fixed template: no capabilities, `NoNewPrivileges`, `ProtectSystem=strict` with only the data directory writable and `/run` read-only (strict leaves it writable; `/run/lock` is world-writable), private `/tmp`, devices and IPC, an empty `/dev/shm` it cannot write, `ProtectProc=invisible`, the kernel, clock and hostname protections, `@system-service` system calls (`EPERM` otherwise), IP and Unix sockets only, `UMask=0077`, `MemoryMax`. At most 50 agent halves per machine, with a free-space check; a failed install restores the version before. Converge hands a fetched plugin config to the service before acknowledging it, so a rotation needs no restart. Exit status 0–5 (2 refused, 3 not installed, 4 another agent's or package's route, 5 not signed by the relay).
- **Host facts**: each agent's sync reports its OS, distribution (`/etc/os-release`), architecture, Node.js, whether systemd runs and its app host helper (protocol, Node.js, the id of the pinned relay key) to `PUT /api/agents/me/host-facts` when they change and once a day; kept on the agent's record (`hostFacts`, `hostFactsAt` on `GET /api/certs/agent`), shown on the Certificates page and in the host dialog, and checked against `agent.requires`.
- **Retained data**: an agent half removed without purge leaves its data directory and account on the agent, and the relay keeps a record by the plugin's name (`retainedData` on `GET /api/plugins`, `GET /api/plugins/:name/retained-data`; each record names the `dataDir` and `serviceUser` a purge deletes). `DELETE /api/plugins/:name/retained-data?agentLabel=<label>` purges it through the agent (an operation, push-gated as `uninstall`); `&forget=true` drops only the record. Hosting the same agent package there again takes the data back; another package is refused (`409 retained_data_conflict`).
- **Retained data in the panel, the server CLI and the desktop app.** The Plugins page lists the records under **Retained data** on a plugin's card and, for uninstalled plugins, in a section of its own, each with **Purge** — an operation the page follows like the others; its confirmation names the agent, the route, the data directory (`/var/lib/lamalibre/apps/<route>`) and the account — and **Forget**, whose confirmation says the data stays on the machine and how to remove it there. `lamaste-server plugins retained-data [<name>] [--json]`, `purge-data <name> --agent <label>` (says what it deletes, follows the operation) and `forget-data <name> --agent <label>`. `AdminClient` gains `getPluginRetainedData`, `purgePluginRetainedData` and `forgetPluginRetainedData` (desktop commands `admin_get_plugin_retained_data`, `admin_purge_plugin_retained_data`, `admin_forget_plugin_retained_data`), and `getPlugins` declares the top-level `retainedData`; `@lamalibre/lamaste` exports the `RetainedAgentData` type, `@lamalibre/lamaste/agent` `agentsRegistryPathIn`.
- An update in place that adds a confidential OIDC client shows the new client's secret once, on the finished operation: `oidcClients` on the first read of `GET /api/plugins/:name/operations/:id` after it ended, which `lamaste-server plugins update` (and `approve-hooks`, when approving starts the update) prints. **The panel's Plugins page and the desktop app show these secrets too** — those an install or enable answers with, and those of a finished update — in a dialog with copy and a stored confirmation, carried from the response to the dialog and never into the page's query cache, the browser's storage or a log (before, the panel dropped them and the client's secret could only be rotated). `GET /api/plugins/:name/operations` marks an operation whose secrets still wait (`revealPending`); one started elsewhere — the CLI, another panel — is offered rather than read, so its own follower keeps its one read.
- `lamaste-server push-install status|on|off|default-policy|open|close` — the switch, the policies and every agent's window, and opening a window (`--minutes`, default 30) — and a Push install section on the panel's Plugins page, which the host dialog links to. `GET /api/plugins/push-install/config` reports the window bounds (`windowMinutes`, 5–480), which opening a window enforces; a push that passes the gates is logged with its operation.
- `@lamalibre/lamaste`: `AgentBlockSchema` `package`/`service`, `agentHalfOf`, `agentHalfPreview`, `APPHOST_PATHS`, `APPHOST_PROTOCOL_VERSION`, `appServiceUser`, `appUnitName`, `HostFactsSchema`, `hostEligibility`, `approvalDigest`, `AGENT_APP_JOB_TIMEOUTS`, `AgentJobResultSchema`, `parseRelayKeysResponse`, and relay-signed app jobs (`signAppJob`, `verifyAppJobSignature`, `decodeAppJobSignature`, `appJobEnvelopeMatches`, `canonicalJson`); `@lamalibre/lamaste/agent`: `runAppHost`, `appHostStatus`, `readRelayPin`, `gatherHostFacts`, `syncHostFacts`, the `apphost-state.json` record, app job handlers for `runAgentJobs`. serverd migrations `0009_plugin_agent_half.sql`, `0010_plugin_routes_and_retained_data.sql`, `0011_agent_job_signature.sql`.
- E2E three-VM `34-app-plugin-install` (the plugin hosted from the panel with only the operator's `apphost enable` on the VM: refusals before approval, without the helper, with push install off and the window closed; the installer contract's paths, owners, modes and hardening on the VM; a stand-in Feria logging the agent's pull; purge leaves nothing), `35-app-plugin-operate` (rotation reaching the service, a reboot, an update and a failed update restoring the previous version) and `36-app-plugin-removal` (unhost keeps data; a wrong integrity, a package with `dependencies` and a closed window refused) — three specs because rodeo stops a spec after ten minutes. Green on fresh VMs (2026-10-16), with the full three-VM suite (36/36) and the full single-VM suite (29/29).
- **Relay assertions** (see Security). `@lamalibre/lamaste`: `signRelayAssertion`, `verifyRelayAssertion`, `createRelaySigner` (the key file: created exclusively, re-read on a content or permission change, refused when other users can read it), `parseRelayVerifyKey`, `relayVerifyKeyOf`, `relayKeyId`, `urlIsUnderRoute`, `RELAY_ASSERTION_HEADER`, `RELAY_SIGNING_KEY_FILE` and the payload types; `@lamalibre/lamaste/server`: `authorizeAgentPanelRequest`, `findAgentPanelTunnel`. serverd: `GET /api/agents/me/relay-keys` (the public key and the label the relay knows the calling agent by), `GET /api/agent-panel/authz/:label` (the agent-panel vhost's `auth_request` target), and a startup reconcile of tunnel, static site and auth portal vhosts with the generators. `startPanelServer(label, { port, panelApi })` takes a stand-in panel client for tests. Tests for lamaste-agentd's authentication against its real route table, Gatekeeper (`npm test` there and in `@lamalibre/lamaste-agent`, new), the authz route, the vhosts and the reconcile; E2E three-VM `32-agent-panel-relay-auth` and updated specs 15, 19 and single-VM 23, 24 — green on fresh VMs (2026-10-16). Reference: `packages/core/docs/01-concepts/security-model.md` (5c).

### Changed

- `POST`/`DELETE /api/plugins/:name/hosting` answer `202 { operation }` (they run the plugin's install / uninstall pipelines); `DELETE /api/plugins/:name` does the same for a hosted plugin. Both accept `?force=true` to pass failing pre-teardown hooks.
- The forwarder refuses a path segment with an encoded `/` or `\` (400) and never forwards `/admin/hooks/*` (404).
- `audit` and `notifications` are reserved API prefixes (plugin names).
- Installing a plugin by a pinned spec (`@lamalibre/x@1.2.3`) records the bare package name (the manifest is resolved by it); a manifest naming a plugin already installed by another package is refused before the registry write.
- `isTunnelPortAllowed` and the tunnel routes refuse ports 21000–21999 for tunnels created by hand; a tunnel already on such a port keeps it. `TunnelEntry.subdomain` and `fqdn` may be `null` (internal tunnels); Gatekeeper and site validation skip them.
- **Plugin routes are unique.** A plugin's route (its name without `-server` or `-agent`) keys its API, capabilities, OIDC client ids, hosting and agent half, so installing a plugin whose route another installed plugin holds is refused (`409`, `code: "route_taken"`, with `route` and `owner`; migration `0010`). A plugin with an `agent` block is named exactly its route (`400` otherwise); one that shares a route from before can be uninstalled but not hosted (`route_conflict`). Every hosting record names the plugin that owns it, and no operation acts on another plugin's hosting (`hosting_owner_mismatch`).
- The approval digest covers what Lamaste installs on the agent as well as the relay hooks (`approvalDigest`, version 2: `{ relay, agentHalf }`); `GET /api/plugins/:name/hooks` returns `agentHalf` (package, version, integrity, entry, memory limit, system packages, account, unit, data directory) and `approval.digest`, and `pendingUpdate` is `{ version, digest, stagedAt, relay, agentHalf, autoApproveWithheld }`. `lamaste-server plugins hooks` prints them.
- `GET /api/certs/agent` entries carry `status` (`active`, `expiring-soon`, `expired`, `revoked`), `hostFacts` and `hostFactsAt`.
- Agent jobs carry kinds besides `hook` — `app-install`, `app-activate`, `app-remove` — with their parameters and the relay's signature (`agent-config.agentJobs`); `POST /api/agents/me/jobs/:id/result` takes `{ ok: true, app: { version, unit } }` for them, from the agent the job is for.
- The default push-install policy allows `uninstall` (removing an agent half is a push).
- `lamaste-agent uninstall` refuses while the app host helper runs agent halves for the agents it would remove; unhost them on the panel, or `sudo lamaste-agent apphost disable --force` (their data is kept).
- The agent's sync unit (Linux) allows a run 20 minutes (`TimeoutStartSec=20min`): it now also installs agent halves, which may take 10.
- The panel takes a client's address from `X-Forwarded-For` only when the connection is its local nginx's (one loopback hop) — the address push-install IP policies, rate limits and logs see.
- **App hosting serves one OS user per machine.** `sudo lamaste-agent apphost enable --user <name>` (or `--user root`) no longer silently replaces a sudoers rule that names another user — that user's agents could no longer install, update or remove their agent halves; it is refused, saying so, unless `--force`.
- `sudo lamaste-agent apphost enable|pin` pin a relay key only for a label the agent user's own agent registry lists — root reads `~/.lamalibre/lamaste/agents.json` in that user's home (from the user database) itself, only as a regular file that user owns, never through a link — and, for any user but root, never for a label root's own agents use (a pin is per label for the whole machine). They print each pinned key id, the one pinned before on a re-pin, and where to compare them with the relay's.
- The refusals that sent an administrator to the raw API for retained data — `retained_data_conflict`, `agent_not_enrolled` and the `400` of uninstalling an unhosted plugin with `purge` — name the panel's Retained data and `lamaste-server plugins purge-data|forget-data` instead.
- The legacy `POST /api/plugins/push-install/:label` says what it does: it records the command in the push-install log (`… recorded in the push-install log; nothing delivers it to the agent`), where it claimed to have sent it. Nothing ever delivered it; what Lamaste pushes to agents runs as plugin operations.
- `lamaste-agent` lists all `apphost` subcommands in its help (`relay-keys` and `remove` were missing).

### Fixed

- **Gatekeeper accepted any version of `@lamalibre/lamaste`** (`"*"`), and so did `@lamalibre/lamaste-cloud`. A redeploy keeps Gatekeeper's `node_modules` and lockfile, and `npm install` keeps an installed core that satisfies the range: a relay redeployed from 4.2 would have run Gatekeeper 4.3 on core 4.2, which lacks the relay assertion it imports, and Gatekeeper would not have started. Both now require `^4.3.0`, like every other package of the release.
- **Uninstalling a plugin did not revoke its capabilities from agents.** The sweep wrote the retired `pki/agents/registry.json`; agents live in `state.db` since 4.0, so a reinstalled plugin silently got the old grants back. It now edits the registry the panel reads.
- Hosting and uninstalling the same plugin could interleave; one operation per plugin now runs at a time.
- **Push-install windows were never stored, so every push was refused.** The registry code set an agent's `pushInstallEnabledUntil` and `pushInstallPolicy`, but the SQLite `agents` table (since 4.0) had no columns for them: opening a window answered success and the next read had none, so the window gate refused every push (`403`). Migration `0009` adds the columns; windows and policies persist.
- The push-install routes (`/api/plugins/push-install/enable/:label`, `/api/plugins/push-install/:label`) refused agent labels over 50 characters, which enrolment allows up to 63; they take every valid agent label now.
- **The agent panel did not start at boot on Linux.** Its systemd **user** unit was enabled into `multi-user.target`, a target only the system manager has: `systemctl --user enable` made a link nothing pulls in, so even with lingering the panel came back only when started by hand. New units name `default.target`; `lamaste-agent update` and `lamaste-agent panel --enable` rewrite an older unit and re-enable it when it was enabled.
- **An invalid plugin manifest was answered as "not found" at install and as a `500` at update.** serverd recognised a manifest error by zod's `ZodError` class, and the core library's copy of zod is another one, so its errors were never instances of it. `validateManifest` throws core's own `ManifestValidationError` (with the `issues`), and installing or updating with an invalid manifest answers `400` with what is wrong.
- **Registry credential `--oidc` named a Feria configuration that cannot exist.** When the registry refuses the panel, the error (and the API reference) told the operator to add a `rules` issuer for `https://auth.<domain>`. Feria keys trusted issuers by `iss` and refuses one listed twice, and the relay's users already log in through that issuer as a `groups` issuer — so the advice made Feria fail to start. It now points at a `workloads` rule on that `groups` issuer (Feria 0.3.2 or later) granting `admin` to `client_id` `lamaste-server`.

### Security

- **create-lamaste ran the NodeSource setup script as root from a fixed path in the shared `/tmp`** (`/tmp/nodesource_setup.sh`), where another local user could have put a file or a link first. It now downloads the script into a private temporary directory (`mkdtemp`, 0700) and removes the directory on every path.
- **lamaste-agentd trusted request headers for who was calling.** The agent daemon listens on `127.0.0.1:9393`. It took a request carrying `X-SSL-Client-Verify: SUCCESS` as coming through the relay's agent-panel vhost and read the caller from `X-SSL-Client-DN` — `CN=admin` meant full access, plugin install included (code execution as the agent's user) — and took `Remote-User` as an Authelia user on plugin routes. Any OS user on the agent machine, and any process on the relay (through the panel tunnel's port on the relay's loopback), could send those headers. The daemon now accepts the relay only with a **relay assertion**: `X-Lamalibre-Relay-Assertion`, an Ed25519 signature by the relay over the agent, the tunnel port, the caller, the method and target, the issue time and a nonce — valid 60 seconds, once. The panel signs it for the agent-panel vhost (an nginx `auth_request` per request, which also refuses a **revoked** certificate — the agent panel could not check revocation before) and Gatekeeper for Authelia users on plugin tunnels, with a key only the relay holds (`/etc/lamalibre/lamaste/relay-signing-key.json`, 0600); agents hold the public key, fetched over their pinned mTLS channel. `X-SSL-Client-*` and `Remote-*` are stripped from every request; `Remote-*` are set again only from a verified assertion, so plugins reading identity headers read the relay's word. The owner's Bearer token (`agentd.token`) is unchanged. A relay process that can forge the panel's own `X-SSL-Client-*` headers on `127.0.0.1:3100` can still obtain an assertion — the relay's loopback remains the relay's trust boundary, and with panel 2FA on such a process (or a stolen admin certificate) still reaches every agent panel, which panel 2FA never covered.
- **The desktop app put the agentd token in curl's arguments.** Its calls to lamaste-agentd passed `-H "Authorization: Bearer <token>"` on the command line, which other local users can read (`/proc/<pid>/cmdline` on Linux) — and the token is the daemon owner's full access. The token now reaches curl on stdin (`-H @-`).
- **Tunnel and static site authorization followed the client's `Host` header, not the hostname requested.** nginx selects a vhost from the request line when it is in absolute form (`GET https://a.example.com/ HTTP/1.1`) and from `Host` otherwise, but the Gatekeeper subrequest of `authenticated` and `restricted` tunnel vhosts (`/authz/check`) built `X-Original-URL` and `Host` from `$http_host` — the client's `Host` header. A request line for one tunnel sent with the `Host` of another was authorized for the other and served by the first: any Authelia user allowed on any tunnel — every user, on an `authenticated` one — reached every `restricted` tunnel, app or plugin, without a grant, and Authelia was asked about the other URL too. Authelia-protected static sites asked Authelia the same way, so any user reached a site restricted to other users (`allowedUsers`). Agent panels were not affected (mTLS, and the panel's check names the agent in its path). A tunnel vhost now names its tunnel in the subrequest's path, `/authz/tunnel/<fqdn>`, and every authorization subrequest — tunnels, static sites and, as hardening, the auth portal — writes the vhost's own hostname into `X-Original-URL` (and `Host`), as does a tunnel's login redirect; the client's `X-Forwarded-Host/-Proto/-Uri/-Method` are cleared there, and the generators refuse a hostname that is not a plain DNS name. Gatekeeper authorizes the tunnel in the path, refuses a check whose `X-Original-URL` or `Host` names another hostname or has no `Host`, and refuses `/authz/check` outright, so a vhost written before 4.3 closes its tunnel instead of opening it. The panel rewrites existing vhosts when it starts — tunnels once it listens, the auth portal and static sites before — on the certificate they name; a rewrite never links a vhost that is not linked and never adds or removes authentication (the agent-panel vhost, which gains the panel's `auth_request`, aside). The installer's nginx authorization cache snippet, which no vhost includes, keyed decisions on `$http_host` as well; its key is now `$server_name|$cookie_authelia_session`. nginx commands the panel runs (`lamaste-priv`, `nginx -t`, reload) time out after 60 seconds. Tests: the vhost text and its rollout (`nginx-vhosts`, `vhost-reconcile`), Gatekeeper's tunnel binding (`authz-host-binding`), and three-VM E2E `22-restricted-tunnel-grant` (written; needs the VMs), which also checks that an old-form vhost closes its tunnel and that the panel's rewrite reopens it.
- **Root on the agent only for what the relay signed.** Installing an agent half needs root on the agent, which `lamaste-agent` never had. The only new privilege is the app host helper: one root-owned program the agent's user may run through one sudoers rule its operator installs. It installs, switches or removes an agent half only for a job the relay signed with its Ed25519 relay key when it created it — over the agent's label, the route, the job id, the kind and the exact payload (package, version, tarball integrity, service, system packages; the version or the purge flag), valid at most an hour — verified against the key pinned for that agent by `sudo lamaste-agent apphost enable|pin` (fetched over the agent's pinned mTLS channel; trust on first use — compare the key id with the relay's), and runs each job once. A root-owned owner record keeps one relay's agent, or one package, off another's route and data; the account an agent half runs as names its route. Plugin code never runs as root: each agent half runs under its own account with no capabilities, its code root-owned and read-only, writing only its data directory. A compromised agent account can still rewrite the plugin configs it holds and choose when, or whether, a signed job runs; it cannot install, switch, remove or purge anything the relay did not sign. Reference: `packages/core/docs/01-concepts/security-model.md` (5d).
- **lamaste-agentd checked the URL, not the route, to decide whether a caller was needed.** The router decodes percent-escapes, so `/%61pi/status` and `/%61pi/config` were answered as `/api/...` and every route of a hosted plugin (`/%68erd/...`, also `/<plugin>` and `/<plugin>?...`) with no credential at all. Authentication now follows the matched route: every route needs a caller except those marked public (the health check, the plugin bundles, the SPA's files), and so does a path no route matches under an installed plugin's name, which a plugin's own not-found handler would answer.

## [4.2.0] - 2026-10-14

All lockstep packages move to 4.2.0; internal `@lamalibre/*` ranges become `^4.2.0`.

### Upgrade notes

- Update the server with Panel Update (or a `create-lamaste` redeploy), as for 4.1. Agents may stay on 4.1 for everything the relay does; a 4.2 agent also refuses to load an agent-hosted plugin installed on it locally, which a 4.1 agent would import.
- serverd adds the `plugins.hosting` column on start (migration `0005_plugin_hosting.sql`); every plugin installed before is a server plugin and behaves as before.
- **Install an agent-hosted plugin only on a 4.2 server.** Earlier servers drop the unknown `hosting` field and would import the package on enable — for `@lamalibre/feria-server` 0.3.1 that is the Feria CLI.
- `lamaste-server plugins` needs the panel to be running (it now goes through the panel's API).

### Added

- **Agent-hosted plugins, identity only.** A plugin manifest may say `"hosting": "agent"` (default `"server"`): the application runs on its own agent behind a Lamaste tunnel, and the relay needs only what the manifest declares. It installs like any plugin (`POST /api/plugins/install`, `npm install --ignore-scripts`, manifest from `<package>/lamaste-plugin.json`), but Lamaste never imports its package — neither the panel's plugin host nor an agent's — mounts nothing under its route (requests there answer 404), serves no panel bundle and binds no storage to it (400). Its `oidcClients` are written to Authelia on enable and removed on disable or uninstall, and its `capabilities` are registered, exactly as for a server plugin. A `panel` declaration on an agent-hosted plugin is a manifest error. The panel's and the agent's plugin lists and `lamaste-server plugins list` show the hosting. First consumer: Feria (`@lamalibre/feria-server`), whose `feria-cli` client the relay serves without running any Feria code.
- `@lamalibre/lamaste`: `PLUGIN_HOSTINGS`, `DEFAULT_PLUGIN_HOSTING`, `isAgentHostedPlugin`, type `PluginHosting`; `hosting` on `ManifestSchema`, `PluginManifest` and `PluginRegistryEntry`.
- E2E (single VM): `28-agent-hosted-plugin` — a fixture whose main module throws if imported is installed and enabled, its client reaches Authelia, discovery and JWKS answer, its route 404s after a panel restart, the panel stays healthy, a variant declaring panel pages is refused, and disabling removes the client.

### Changed

- `lamaste-server plugins list` reads the plugin registry from the running panel (`GET /api/plugins`) instead of `plugins.json`, which the panel has not read since its registry moved to SQLite.
- `lamaste-server plugins install|enable|disable|uninstall` go through the running panel (`/api/plugins/*`, admin certificate) and need it to be up; they no longer re-run themselves as `lamaste` (the panel runs npm as that account). A plugin that fails to load is skipped by the plugin host, so the panel stays reachable to disable it. The panel is restarted after enabling or disabling a server-hosted plugin only; install and uninstall need no restart. Secrets of confidential OIDC clients created by an install or enable are printed once.

### Fixed

- The npm pages of `@lamalibre/lamaste-agent-ui` linked to the repository's pre-transfer address; `lamaste-agent-ui` and `lamaste-server-ui` now name `github.com/lamalibre/lamaste`.
- `lamaste-server plugins install|enable|disable|uninstall` changed nothing the panel serves: they wrote `plugins.json` through the core library, while the panel has read its plugin registry from SQLite (`state.db`) since 2.0, and they never synced OIDC clients to Authelia. A plugin installed with the CLI was invisible to the panel and its clients never reached Authelia. E2E spec 28 now runs the whole lifecycle through the CLI as well.
- A multi-page plugin manifest (`panel.pages`) lost its pages on the panel: the manifest schema tried the single-page panel shape first, which matched and stripped `pages`, so the panel's sidebar never showed them and `apiPrefix` was never checked. The multi-page shape is now tried first.

## [4.1.0] - 2026-10-13

All lockstep packages move to 4.1.0; internal `@lamalibre/*` ranges become `^4.1.0`.

### Upgrade notes

- **Upgrade the server with `create-lamaste` (redeploy), not only the npm packages.** The redeploy generates the OpenID Connect issuer key `/etc/authelia/oidc-issuer.pem`, enables Authelia's `template` configuration filter, and rewrites the panel unit with the `HOME` and npm cache that panel-side plugin installs need. A panel updated without the redeploy cannot serve plugin OIDC clients.
- Agents and server can be upgraded in either order. A 4.1 agent treats a 4.0 server's missing `/api/agents/me/registry-credential` as "no brokered credential"; a 4.0 agent never calls it and installs plugins as before.

### Added

- **Authelia is the relay's OpenID Connect provider.** A plugin manifest may declare OIDC clients (`oidcClients`): public clients for the device-code and authorization-code flows, and confidential clients (`confidential: true`) for the client-credentials grant. The panel writes them into `identity_providers.oidc` when the plugin is enabled and removes them when it is disabled or uninstalled; Authelia restarts only when the section changed. Access tokens are RS256 JWTs (RFC 9068) a resource server verifies against `https://auth.<domain>/jwks.json`; `accessTokenClaims` (`groups`, `preferred_username`, `name`, `email`, each requiring its scope) renders a per-client claims policy so those claims are in the token, not only in UserInfo. First consumer: Feria's `feria-cli`, so `feria login` authenticates through the relay and Feria maps the `groups` claim to registry scopes.
- **Confidential client secrets are generated by the panel.** Minted when the client first appears (at install), stored at `/etc/lamalibre/lamaste/oidc-clients.json` (0600) and written to Authelia only as a pbkdf2-sha512 digest. Shown once — `oidcClients: [{ id, secret }]` on the install or enable response — and again by `POST /api/plugins/:name/oidc-clients/:clientId/rotate-secret`; `GET /api/plugins/:name/oidc-clients` lists metadata without secrets. CLI: `lamaste-server plugins oidc-clients <name>`, `lamaste-server plugins rotate-secret <name> <clientId>`. Uninstalling the plugin deletes the secret.
- **The panel brokers npm registry tokens for agents.** An admin stores one credential for the Lamalibre registry (Feria) with `PUT /api/registry-credential` or `lamaste-server registry-credential set --url <registry> (--oidc | --token-stdin)`; it is verified against the registry first and never echoed back. `GET /api/agents/me/registry-credential` (agent certificate, identity from the certificate) returns a one-hour read-only token owned by `agent:<label>`, which the agent daemon writes to a throw-away 0600 npm userconfig (`npm_config_userconfig`) for that one `npm install` and deletes afterwards — the service account's `~/.npmrc` is never touched. The token is cached per agent until five minutes before it expires; an agent is issued at most ten new tokens per hour (429 with `Retry-After`). Losing a `feria-*` group, or being deleted, revokes the user's registry tokens (best effort, reported as a warning).
- **The panel's own service principal (`--oidc`).** Instead of a pasted long-lived token, the panel can authenticate to the registry as a confidential OIDC client `lamaste-server` on the relay's Authelia (client-credentials grant, scope `lamaste.registry`, audience = the registry): it obtains a JWT from Authelia, exchanges it at the registry's login for a short-lived token, and caches that until five minutes before expiry. Setting the credential verifies the whole chain (Authelia → registry login → `whoami` with the `admin` scope) before storing it and, when the registry refuses, explains that its `auth.json` needs a `rules` issuer for `https://auth.<domain>` granting `admin` to `client_id` `lamaste-server`. Nothing long-lived is stored but the client secret the panel generated itself.
- `create-lamaste` generates the OpenID Connect issuer key `/etc/authelia/oidc-issuer.pem` (RSA 4096) on a fresh install and on every redeploy that finds it missing — as the `lamaste-authelia` account, mode 0600 — and runs Authelia with the `template` configuration filter (`X_AUTHELIA_CONFIG_FILTERS=template`, on the unit and on `lamaste-priv authelia-totp`).
- `@lamalibre/lamaste`: `OIDC_ACCESS_TOKEN_CLAIMS`; `@lamalibre/lamaste/server`: `oidc-clients` (secret store, `encodePbkdf2Sha512Digest`), `renderOidcClaimsPolicies`, `oidcIssuerKeyTemplateLine`, `sentinelizeAutheliaConfig`, `renderAutheliaConfigTemplate`, `lamasteServerOidcClient`, `requestClientCredentialsToken`, `loginToRegistry`, `RegistryServiceTokenCache`, `AgentTokenBroker`, `migrateRegistryCredentialConfig`.
- E2E (single VM): `26-oidc-provider` and `27-registry-credential-broker`, against a stand-in Feria and a fixture plugin that `helpers.sh` writes out.

### Security

- **The panel never holds the OIDC issuer key.** Authelia's configuration references `/etc/authelia/oidc-issuer.pem` with a template expression (`{{ secret "…" }}`) that Authelia expands at load time; the file is readable by the Authelia account only. The panel writes the configuration, so a key it generated or inlined would have been a key it could sign identities with. Because the configuration is now a Go template, the panel refuses to write any value containing `{{` or `}}`.
- Root never writes the issuer key through `/etc/authelia`, a directory the panel owns: the key is generated in the installer and written by a child process running as the Authelia account (`wx`, 0600, renamed into place); a symlink planted at the key's name is replaced, not followed.

### Changed

- `registry-credential.json` stores the credential as `auth: { kind: 'token', token } | { kind: 'oidc', clientId: 'lamaste-server' }`; a file written with the token at the top level is read as before. `PUT /api/registry-credential` takes `auth` (a top-level `token` is still accepted); `GET` reports `auth` and `clientId`.

### Fixed

- `lamaste-server registry-credential clear`, `tunnels delete` and `sites delete` were refused by the panel with 400 ("Body cannot be empty when content-type is set to 'application/json'"): the CLI's panel client sent a JSON content type on every request, body or not. The content type and body now travel together, and a non-2xx answer is reported with the panel's error message. Found by single-VM spec 27.
- **The agent panel stayed stopped after enabling or disabling a plugin.** `lamaste-agentd` restarted itself after a plugin enable or disable by unloading its own service and loading it again — on Linux `systemctl --user disable --now` stopped the daemon before the load ran, and on macOS `launchctl unload` of its own job had the same effect (an unloaded job is not resurrected by KeepAlive), so the response never arrived and the panel stayed down until someone ran `lamaste-agent panel --enable`. The daemon now sends the response first and then hands the restart to the service manager in a detached child (`systemctl --user restart`, or `launchctl kickstart -k`); clients re-poll `/api/health`. Found by the new three-VM spec 10.
- **Panel-side plugin installs failed on every 4.0 server.** `POST /api/plugins/install` ran `npm install` as the `lamaste` service account, which has no home directory (`useradd --no-create-home`) and whose unit hides `/home` (`ProtectHome=true`), so npm died with `EACCES … mkdir /home/lamaste/.npm/_cacache/tmp` before anything was installed. No E2E spec installed a real plugin through the panel until the new OIDC provider spec did. The panel's unit now sets `HOME` and `npm_config_cache` inside the state directory (`/etc/lamalibre/lamaste`, `/etc/lamalibre/lamaste/.npm`), as `lamaste-server plugins` already did; the unit is rewritten on every redeploy, so a 4.0 server gets the fix on upgrade.
- The desktop app showed no servers on a machine without an enrolled agent. It listed, activated and removed servers, and read and changed a server's mode and admin certificate, through the agent daemon — which only runs for an enrolled agent — while creating a server wrote the registry file directly. These commands now work on the registry file, like the ones that create servers, and the Servers page shows a load error instead of "No servers yet". Rewriting the registry also no longer drops fields the desktop does not know (`activeMode` was lost on every save).
- Desktop app started from Finder or the Dock could not run `node`, `npm` or any globally installed CLI: it inherited the session's minimal PATH instead of the user's shell PATH, so token validation, server creation and agent installs failed when Node.js came from Homebrew or a version manager. The app now adopts the login shell's PATH at startup.
- Creating a server failed at the droplet step with `422 … invalid key identifiers` (`lamaste-cloud`). The provisioning SSH key's numeric ID was sent as a string, which DigitalOcean reads as a fingerprint; it is now sent as a number, and the request is retried briefly when a key uploaded a moment earlier is not yet visible to the Droplet service.
- The Create Server wizard reported every token-validation failure as "Token rejected" with a list of scopes to select, hiding the actual error. It now shows the error and reserves the scope hint for tokens whose scopes are wrong.
- `@lamalibre/lamaste-serverd` published its tests and its development `panel.json`; the package now ships `src` only.

## [4.0.0] - 2026-09-30

All lockstep packages move to 4.0.0, the first release of the `lamaste` packages on npm (3.0.0 was published to the development registry only; the tree still said 2.0.0).

### Upgrade notes

- **Upgrade agents first, then the server.** Agents older than this release reject the new `chiselArgs` shape; a new agent works against an old server.
- **Install the agent globally:** `npm install -g @lamalibre/lamaste-agent`. `lamaste-agent setup` and `update` refuse to run from `npx`, because they install a sync timer that runs the installed program every 30 seconds. After upgrading an existing agent run `lamaste-agent update` once to install the timer.
- Re-run the server installer (`npx @lamalibre/create-lamaste`) to redeploy. It installs chisel 1.12.0 and Authelia 4.39.28 (pinned, digest-verified) with their units; creates the `lamaste-chisel` group and the `lamaste-authelia` account; hands `/etc/authelia` and `/var/www/lamaste` to the panel user and moves Authelia to its own account (Authelia is stopped for the handover and started again); replaces the lamaste-owned `/opt/lamalibre/lamaste` with a root-owned one (every component is redeployed into it); installs `lamaste-priv` and the new sudoers file; and adds the port-80 redirect. On its next start the panel rewrites the chisel authfile.

### Security

- **Tunnels belong to one agent, enforced by chisel.** Every tunnel now has an owning agent (`agentLabel`). The chisel authfile grants each `agent-<label>` user exactly the anchored reverse remotes (`^R:127\.0\.0\.1:<port>$`) of the enabled tunnels it owns. Previously every credential was granted `.*`, so any enrolled agent could bind any tunnel's port on the relay and take over its hostname. `GET /api/tunnels/agent-config` returns only the calling agent's tunnels, and agent certificates can only list, update and delete their own tunnels. A port claimed by two tunnels is granted to no one.
- **Tunnels can no longer reach the relay's own services.** Ports 3100, 9090, 9091, 9292 and 9294 (panel, chisel, Authelia, IP panel, Gatekeeper) are rejected as tunnel ports, in the schema, the tunnel workflow and the chisel grants. Tunnel vhosts also clear client-supplied `X-SSL-Client-Verify/DN/Serial` headers. Together these allowed an agent with `tunnels:write` to publish the panel API through a tunnel hostname and pass as an administrator by sending `X-SSL-Client-Verify: SUCCESS`.
- **Chisel never runs unauthenticated.** Chisel disables authentication when its authfile has no users, which made a freshly installed relay — or one whose agents were all revoked — an open reverse proxy. The authfile now always carries a grant-less `lamaste-no-grants` user (random password in `/etc/lamalibre/lamaste/chisel-sentinel`, 0600, never handed out).
- **The chisel authfile is no longer world-readable.** `/etc/lamalibre/lamaste/chisel-users` (every agent's tunnel password) is 0640, group `lamaste-chisel`; chisel runs as `nobody` with that group. The panel writes it directly (0600 temp file → group → mode → fsync → rename), so the file chisel reloads never has the wrong permissions; the sudo rules for it are gone.
- **Startup fails closed.** If the panel cannot bring the chisel unit and authfile in line with the tunnel state at startup, it stops and disables chisel — an authfile from an older version grants every agent every port, and a disabled unit keeps a reboot from starting it — and retries in the background (30 s, backing off to 10 min); once it succeeds chisel is enabled and started again.
- **The panel user can no longer become root.** The panel runs as `lamaste`; much of what sudoers let it do was root-equivalent, and all of it is closed:
  - No sudoers rule has a wildcard any more. A sudoers `*` matches spaces, so rules such as `mv /tmp/site-index-* /var/www/lamaste/*`, `find /var/www/lamaste/*`, `cat /etc/authelia/*`, `chown lamaste:lamaste /etc/lamalibre/lamaste/pki/*` and `openssl genrsa -out /etc/lamalibre/lamaste/pki/* *` accepted `-t /etc/sudoers.d`, `-exec`, `/etc/shadow` and `-engine <lib.so>`. The file is now fixed `systemctl` lines, `nginx -t`, and three root-owned programs that validate their arguments: `lamaste-certbot`, `lamaste-cert-info` and the new `/usr/local/sbin/lamaste-priv`.
  - **nginx vhosts are installed by `lamaste-priv`, which accepts only the panel's own site names and only vhosts built from an allow-list of directives.** nginx's master process opens the files a configuration names as root: a vhost with `access_log /etc/cron.d/x` and a crafted `log_format` was a root shell. `root`/`alias` must stay under `/var/www/lamaste`, certificates under `/etc/letsencrypt/live`, `include` is limited to Lamaste's snippets, `proxy_pass` to `127.0.0.1`, `listen` to 443.
  - **Self-update no longer runs a script the panel wrote.** The panel wrote `update-*.sh` into its own config directory and had root run it; `lamaste-priv self-update <version>` now takes only a version and starts `create-lamaste@<version>` itself.
  - **Authelia no longer runs as root.** It runs as the unprivileged `lamaste-authelia` account in a hardened unit; the panel, which writes its configuration, could previously have pointed a root process at any file. The panel reads and writes `/etc/authelia` directly (owned `lamaste:lamaste-authelia`), and stores TOTP secrets through `lamaste-priv`, secret on stdin — it used to be a sudo command-line argument, recorded in the sudo log.
  - **Binaries and units are installed by create-lamaste only.** The panel downloaded chisel and Authelia (Authelia unpinned and unverified, from GitHub's "latest") and wrote their systemd units — `ExecStart=` of its choosing, run by systemd. The installer now installs both pinned releases, verified against SHA-256 digests, and their units; onboarding only starts them.
  - **The code root runs is root-owned.** `/opt/lamalibre/lamaste` (panel, gatekeeper, and the `lamaste-server` CLI administrators run with sudo) belonged to `lamaste`, and the redeploy ran `npm install` as root inside it.
  - **Root never writes through a path the panel controls.** The redeploy, `lamaste-server reset-admin` and the installer write into the panel's directories only as fresh `O_EXCL|O_NOFOLLOW` files renamed into place (ownership set on the descriptor), or run the step as `lamaste`; `lamaste-server plugins install|enable|disable|uninstall` runs npm and the state writes as `lamaste`; temporary directories are unpredictable. A symlink planted by a compromised panel is no longer a way to make root overwrite or chown an arbitrary file.
  - The PKI, static sites and the invitation page need no privileges: the panel owns its CA (plugins receive the CA key's path) and `/var/www/lamaste` (`lamaste:www-data`, setgid directories 2750, files 0640 — nginx reads through the group). The `lamaste-sign-csr` and `lamaste-pki-rename` wrappers are gone; agent CSRs are still refused unless their CN is an agent label.
- **`lamaste-server reset-admin` revokes the old admin certificate again.** It recorded the revocation in `pki/revoked.json`, which nothing has read since revocation moved to the panel's `state.db`, so after a reset the previous admin certificate kept working. It now writes to `revoked_certs` (as the `lamaste` user) and fails loudly if it cannot.
- **Let's Encrypt operations go through root-owned wrappers.** The sudoers rules `certbot certonly --nginx -d * …`, `certbot renew --cert-name * …` and `openssl x509 … -in /etc/letsencrypt/live/*` also matched extra arguments (`--deploy-hook`, `--nginx-ctl`, `-engine`, path traversal) — root code execution for the `lamaste` user. They are replaced by `/usr/local/sbin/lamaste-certbot` and `/usr/local/sbin/lamaste-cert-info`, which validate every hostname and email and run certbot/openssl with a fixed argument vector.
- **Agents verify the relay's TLS certificate and only talk to the relay they enrolled with.** `chiselArgs` no longer contain `--tls-skip-verify` (discarded if an older panel sends it), and an agent refuses a chisel server other than `https://tunnel.<enrolled domain>:443` or a panel reporting another domain. The broken "chisel server cert pin" (`chiselServerCertSha256Hex`) is removed; the agent daemon no longer overwrites the enrolled domain from the panel.
- **The chisel credential is no longer a process argument.** Linux agents read it from a 0600 `EnvironmentFile` (`~/.lamalibre/lamaste/agents/<label>/chisel.env`); macOS agents from the 0600 LaunchAgent plist's environment. Because earlier versions exposed it in `ps` and in a world-readable unit file, an upgraded agent rotates its credential once on its first sync. Agent data directories are 0700.
- **Chisel is pinned.** Server and agents run chisel 1.12.0, downloaded from its fixed release URL and verified against a pinned SHA-256 before it is unpacked (previously: whatever GitHub reported as latest, unverified). Other installed versions are replaced automatically.
- **A revoked agent's tunnels are released.** Its app tunnels become unassigned and its `agent-<label>` panel tunnel is deleted, so a later enrollment that reuses the label inherits nothing.

### Added

- `@lamalibre/lamaste`: `AUTHELIA_RELEASE`, `autheliaAssetUrl`, and the verified-download helpers (`downloadVerifiedChisel`, `downloadVerifiedAuthelia`, `curlDownloadArgs`, `isPinnedChiselVersion`, `normaliseChiselVersion`, `normaliseAutheliaVersion`); `@lamalibre/lamaste/server`: `isAutheliaInstalled`.
- `npm test` runs the `lamaste-priv` allow-list tests and a check that every vhost the panel generates passes it.
- **`lamaste-agent sync` and the sync timer** (systemd user timer / LaunchAgent, every 30 s). Sync converges the local chisel client with the panel: new, deleted, disabled and reassigned tunnels apply within about 30 seconds without `lamaste-agent update`; a rotated chisel credential is fetched; the pinned chisel binary is installed; an agent with no tunnels keeps chisel stopped instead of crash-looping, and starts it once a tunnel is assigned. It logs only changes and new errors (`agents/<label>/logs/sync.log`) and records its last outcome for `lamaste-agent status`. This matters because chisel rejects a client's whole session when a single requested port is not granted: an agent that kept asking for a revoked tunnel lost all of its tunnels.
- Agent-side operations (sync, `update`, `setup`, the agent daemon's start/stop/update, config writes) serialize on a per-agent lock file, so the timer can neither restart a client the operator is stopping nor overwrite a concurrent config change.
- `POST /api/agents/me/chisel-credential/rotate` — an agent replaces its own chisel credential (refused with 429 while the current one is less than 10 minutes old). `GET /api/agents/me/chisel-credential` returns `createdAt`; `agent-config` returns `chiselCredentialIssuedAt`.
- Port 80 redirects to HTTPS: the installer adds a catch-all `lamalibre-lamaste-http-redirect` site (`301 https://$host$request_uri`). Certbot's nginx HTTP-01 challenge and renewals keep working with it (verified on Ubuntu 24.04 with nginx 1.24 and certbot 2.9).
- `PATCH /api/tunnels/:id` accepts `agentLabel` (admin only) to move a tunnel between agents, `accessMode` to change a tunnel's access mode in place, and `maxBodySizeMb`; all fields apply in one workflow.
- Per-tunnel request body limit `maxBodySizeMb` (1–10240 MiB, default 10; agents may set up to 100) rendered as `client_max_body_size`. Tunnels used to inherit nginx's 1 MiB default, rejecting ordinary uploads with 413.
- Static-site `aliases` for custom-domain sites: extra hostnames (typically `www.<domain>`) answered with a 301 to the primary host. One certificate lineage (`--cert-name <fqdn>`) covers every name; DNS verification and live alias changes require each alias to resolve to the server first.
- Admin UI: agent picker and body limit on tunnel creation, an **Agent** and **Body limit** column, an **Edit** dialog (agent, access mode, body limit), and redirect aliases on custom sites.
- `lamaste-server tunnels create --agent <label> [--max-body-mb <n>]`, `tunnels assign <id> --agent <label>`, `tunnels configure <id> [--access-mode] [--max-body-mb]`, `sites create --aliases a,b`, `sites aliases <id> --set a,b`.
- `lamaste-agent setup` and `status` report whether a Linux agent survives reboot (systemd user lingering) and print the fix; the JSON `complete` event carries `bootPersistence`. `status` shows the chisel version and the sync timer's state.
- Agent Setup guide for macOS and Linux (`02-guides/agent-setup.md`), replacing the manual-chisel Mac client guide.

### Changed

- **Onboarding DNS verification checks the names the relay serves.** `POST /api/onboarding/verify-dns` now requires `panel.`, `auth.` and `tunnel.<domain>` to resolve to the server — the names provisioning issues certificates for — instead of the base domain itself. A base domain that another host still serves no longer blocks onboarding; it and the wildcard are reported as optional. The response replaces `resolvedIps` with `records[]` (`name`, `resolvedIps`, `ok`), `apexOk` and `apexResolvedIps`. The cloud provisioner and the desktop wizard say that an existing base-domain record is left alone unless overridden, and what overriding does.

- **Breaking:** admin `POST /api/tunnels` requires `agentLabel` naming an enrolled, non-revoked agent. Agent certificates default to themselves and cannot name another agent; plugin-agent certificates cannot create tunnels (they hold no chisel credential).
- **Breaking:** `chiselArgs` are `['client', <serverUrl>, ...remotes]`. See the upgrade notes.
- **Breaking:** onboarding no longer installs chisel or Authelia; it expects create-lamaste to have installed them (a server that is missing either is told to re-run create-lamaste). Onboarding's first two steps are now titled "Starting Chisel" and "Configuring Authelia" (ids unchanged).
- The chisel server key is generated by the panel (`lamaste:lamaste-chisel`, 0640; earlier `nobody:nogroup` 0400). Startup reconciliation no longer installs chisel or rewrites its unit; it treats chisel as the panel's to run once onboarding is complete, and logs an error if the installed chisel is not the pinned release.
- `POST /api/system/update` answers 500 with the reason if the update cannot be started, instead of 202 followed by a silent failure.
- Invitation usernames must start with a lowercase letter or digit, like every other username.
- **Breaking:** admin `GET /api/tunnels/agent-config` returns only `{domain, chiselServerUrl}` unless `?agent=<label>` names the agent.
- **Breaking:** `lamaste-agent setup` and `update` require a global install (override for unmanaged installs: `LAMALIBRE_LAMASTE_AGENT_CLI_PATH`). `update` now means "converge now and (re)install the sync timer".
- Every tunnel mutation runs under one lock and validates against the state it reads inside it, so two concurrent creates can no longer both take a port. State is written before chisel is synced (the authfile is rendered from persisted state); a chisel failure on create rolls the state back and re-syncs the authfile.
- Chisel reloads its authfile on changes that only add (a new agent, a new grant) and is restarted only when something is revoked (a withdrawn grant, a removed or rotated credential) — `systemctl try-restart`, which leaves a deliberately stopped chisel stopped. Previously every change restarted it. The chisel client reconnects at most 30 s apart (`--max-retry-interval 30s`, down from chisel's 5 min).
- Startup reconciliation binds ownerless tunnels from earlier versions: an agent panel tunnel to the agent its `agent-<label>` hostname names (if active), other tunnels to the sole active agent; with several agents they stay unassigned, are logged, and show as **unassigned** in the panel until moved to an agent.
- Changing a live site's aliases issues its certificate for old and new names first and narrows it to exactly the new names after the vhost is saved, so renewal never has to validate a removed hostname; a failed narrowing is returned as `warning`.
- Agent daemon: stop is remembered and respected by the sync timer; start and restart converge with the panel.
- The chisel client service is generated in one place, `@lamalibre/lamaste/agent` (`chisel-service.ts`, `chisel-credential.ts`, `converge.ts`), for `lamaste-agent` and `lamaste-agentd`. The diverged copies are gone — including agentd's update path, which regenerated the service without the chisel credential.
- Panel-triggered certificate renewals skip certbot's random start delay (up to ~8 minutes).
- Onboarding validates the Let's Encrypt email with the rule the certbot wrapper enforces (`LETSENCRYPT_EMAIL_REGEX`), instead of accepting addresses issuance would later refuse.
- `agent-config` lists only the tunnels chisel grants the agent; a tunnel from older state on a reserved port, or sharing a port with another tunnel, is withheld from everyone and reported at startup instead of making chisel refuse the agent's whole session.
- The sync timer records a Node.js path that survives Node upgrades (e.g. `/opt/homebrew/bin/node`, not the versioned Cellar path), and `lamaste-agent status` flags a timer that has stopped running.
- `lamaste-server` CLI treats HTTP error responses from the panel as failures instead of results.
- A tunnel (and an agent panel tunnel) can no longer claim a hostname that a static site or site alias already serves.

### Removed

- `@lamalibre/lamaste/server`: `installChisel`, `buildChiselUnit`, `writeChiselService`, `ensureChiselService`, `isChiselProvisioned`, `CHISEL_UNIT_PATH`, `installAuthelia`, `writeAutheliaService`, `rotateClientCert` (admin certificates come from `lamaste-server reset-admin` only) and the types `ChiselInstallResult`, `AutheliaInstallResult`, `RotationResult`, `FilesExecFn`. Authelia config, users and static-site file functions no longer take an `exec` argument.
- The sudoers wrappers `lamaste-sign-csr` and `lamaste-pki-rename` (removed from the server on upgrade).

- `GET /api/tunnels/mac-plist`, the admin UI's Mac client plist download, `plist.js`, and the desktop `admin_get_mac_plist` command. The manual plist carried no chisel credential and could not connect since per-agent authentication.
- The unused `writeAppVhost` nginx writer.
- Every wildcard sudoers rule, `systemctl daemon-reload`, and the rules for certbot, Let's Encrypt `openssl` reads and the chisel authfile (see Security).

### Fixed

- The desktop app could not start `lamaste-cloud`, `create-lamaste` or `create-lamaste-admin`: their workspace paths predated the `packages/<group>/<name>` layout, and the fallback handed `node` a bare command name, which it resolves against the working directory instead of PATH. Creating a server, discovering servers and the admin certificate upgrade all failed. The paths are corrected and the fallback locates the globally installed command.

- The redeploy never updated the gatekeeper; it now redeploys it with the rest.
- Adding a site alias (or verifying a custom domain) whose DNS query is refused or fails answered 500; any resolver failure now means "does not resolve here" and gets the 400 with the A record to add.
- E2E: the single-VM suite is current again. Tests written before 2.0 expected panel-side admin certificate rotation and upgrade (refused since B9), `agent:pending` CSRs and un-namespaced plugin capabilities; they now check what the panel does. Fixed alongside: a gatekeeper test assigning bash's read-only `GROUPS`, `jq '.x // empty'` dropping `false`, assertions mistaking a needle that starts with `-` for a grep option, the certbot shim renewing lineages that do not exist, and redirect checks racing nginx's asynchronous reload.
- `create-lamaste` bundles its `vendor/` (panel, CLI, UI, docs, gatekeeper) on every `npm pack` (`prepack`), not only on publish — a locally packed installer, as E2E uses, carried whatever was bundled last.
- `POST /api/certs/agent/enroll-delegated` rejected every ticket scope: it only accepted a two-part `scope:action`, while ticket sub-scopes have been namespaced (`plugin:<name>:<action>`) since 2.0, so no agent could delegate a plugin-agent enrollment.
- E2E: tests that discarded a `multipass exec`'s output (`>/dev/null`) hung until the runner's 10-minute timeout whenever the remote command wrote after a delay — multipass 1.16 on macOS never exits with /dev/null as its stdout or stderr. The shared helpers now give every multipass client pipes.
- `create-lamaste --json --skip-harden` skipped installing nginx, certbot and openssl along with the hardening, so the install failed at "Configuring nginx"; `--skip-harden` now skips only the hardening in both output modes.
- `lamaste-server uninstall` left the chisel and Authelia units, the Authelia binary and log behind.
- `POST /api/services/{chisel,lamalibre-lamaste-serverd}/reload` answers 400 ("use restart"); neither unit supports reload, and the request used to fail inside sudo as a 500.

- Tunnel vhosts dropped `Host`, `X-Real-IP` and `X-Forwarded-*`: nginx ignores server-level `proxy_set_header` in a location that sets its own, and every tunnel location did. Apps saw `Host: 127.0.0.1:<port>`, which breaks absolute redirects and virtual hosting (e.g. GitLab). The headers are now set in each location.
- Rewriting a disabled tunnel's vhost (e.g. changing its body limit) could re-enable it when nginx rejected the new file; the previous file and enabled/disabled state are now restored together.
- The desktop app looked for agent services under the wrong names (`com.lamaste.chisel-<label>`, `lamaste-chisel-<label>`), so it misreported running state and left the tunnel service behind on uninstall. It now uses the names the agent writes and also removes the sync timer.
- The admin UI's tunnel Edit dialog no longer sends a body limit change for a tunnel created before the setting existed when the field was not touched.
- `GET /api/tunnels/agent-config?agent=<malformed>` answers 400, not 500.

## [3.0.0] - 2026-04-29

### Changed

- **Renamed product from Portlama to Lamaste.** v3.0.0 ships the rename across all product-scoped surfaces. The brand-split refactor that landed during the 2.0.0 work-in-progress made this tractable: helpers `productBundleId()` / `productUnit()` / `userProductRoot()` / `etcProductRoot()` (TS `branding.ts`, Rust `branding.rs`) now resolve `PROJECT = 'lamaste'`, cascading through every dynamically-derived identifier. The dated sections below describe work landed during the v3 cycle while the product was still called Portlama; identifiers there reflect the names as they were at the time. The mechanical translation to v3 names: `@lamalibre/portlama-*` → `@lamalibre/lamaste-*`, `com.lamalibre.portlama.*` → `com.lamalibre.lamaste.*`, `lamalibre-portlama-*` → `lamalibre-lamaste-*`, `/etc/lamalibre/portlama/` → `/etc/lamalibre/lamaste/`, `portlama:portlama` (unix user) → `lamaste:lamaste`, `product:portlama` → `product:lamaste`, `LAMALIBRE_PORTLAMA_*` → `LAMALIBRE_LAMASTE_*`, `portlama_2fa_session` → `lamaste_2fa_session`.
  - **NPM packages:** all 20 `@lamalibre/portlama-*` packages renamed to `@lamalibre/lamaste-*`. `@lamalibre/create-portlama{,-agent,-admin,-desktop,-e2e}` → `@lamalibre/create-lamaste-*`. `@lamalibre/portlama-local-plugin-hostd` → `@lamalibre/local-plugin-hostd` (drops product prefix per brand-split rule — the local plugin host is ecosystem-level). All packages aligned to **3.0.0**.
  - **CLI binaries:** `portlama-{agent,server,agentd,serverd,gatekeeper,cloud,reset-admin}` → `lamaste-*`; `portlama-local-plugin-hostd` → `lamalibre-local-plugin-hostd` (ecosystem). Sudoers wrappers `/usr/local/sbin/portlama-{sign-csr,pki-rename}` → `/usr/local/sbin/lamaste-*`.
  - **Unix user/group:** `portlama:portlama` → `lamaste:lamaste`. Sudoers rules, `useradd` arg, systemd `User=`/`Group=`, `chown` calls. `/etc/sudoers.d/portlama` → `/etc/sudoers.d/lamaste`; `/etc/fail2ban/jail.d/portlama.conf` → `/etc/fail2ban/jail.d/lamaste.conf`.
  - **launchd / systemd:** `com.lamalibre.portlama.*` → `com.lamalibre.lamaste.*`; `lamalibre-portlama-*` → `lamalibre-lamaste-*`. Ecosystem labels (`com.lamalibre.local-plugin-host`, `lamalibre-local-plugin-host`) unchanged.
  - **Filesystem paths:** `~/.lamalibre/portlama/` → `~/.lamalibre/lamaste/`; `/etc/lamalibre/portlama/` → `/etc/lamalibre/lamaste/`; `/opt/lamalibre/portlama/` → `/opt/lamalibre/lamaste/`; `/var/www/portlama/` → `/var/www/lamaste/`. Ecosystem paths (`~/.lamalibre/local/`, `/etc/lamalibre/`) unchanged.
  - **Environment variables:** `LAMALIBRE_PORTLAMA_*` (CONFIG, DATA*DIR, PKI_DIR, ENROLLMENT_TOKEN, P12_PASS, …) → `LAMALIBRE_LAMASTE*_`. Ecosystem vars (`LAMALIBRE*CLOUD_TOKEN`, `LAMALIBRE_FERIA_BIN`, `LAMALIBRE_SPACES*_`, `LAMALIBRE_ORG`, `LAMALIBRE_PROJECT`) unchanged.
  - **Tauri:** `productName "Portlama"` → `"Lamaste"`; window title likewise; identifier `com.lamalibre.portlama.desktop` → `com.lamalibre.lamaste.desktop`; cargo crate name `portlama-desktop` → `lamaste-desktop`; bumped to 3.0.0.
  - **2FA cookie:** `portlama_2fa_session` → `lamaste_2fa_session` (no installed base — 2.0.0 unshipped).
  - **DigitalOcean tag:** `product:portlama` → `product:lamaste`. `lamalibre:managed` (ecosystem) unchanged.
  - **DigitalOcean SSH key labels + systemd-run unit names:** `lamalibre-portlama-update-<hex>` → `lamalibre-lamaste-update-<hex>`.
  - **Deep-link query param:** `lamalibre://callback?product=portlama` → `?product=lamaste`. The `lamalibre://` scheme itself is ecosystem-wide; product-tagged callbacks are still single-product today (lamaste is the only product wired into the desktop dispatcher).
  - **nginx file objects:** `lamalibre-portlama-{panel-domain,panel-ip,auth,tunnel,app-<sub>,site-<id>,agent-panel-<sub>,mtls.conf,authz-cache.conf,authz-loc.conf}` → `lamalibre-lamaste-*`.
  - **Code identifiers:** `PORTLAMA_DIR` → `LAMASTE_DIR`; snake_case / camelCase / underscore-bounded `portlama` tokens (`install_portlama`, `portlamaExists`, `portlama_session`, `portlama_authz`, etc.) → `lamaste` equivalents.
  - **Vendor layout under `create-lamaste`:** `vendor/panel-server` → `vendor/serverd`; `vendor/portlama-server` → `vendor/server`; `vendor/portlama-server-ui` → `vendor/server-ui`. Install destinations on the VPS migrate from `/opt/lamalibre/portlama/{panel-server,portlama-server,portlama-server-ui}/` to `/opt/lamalibre/lamaste/{serverd,server,server-ui}/`.
  - **Repo path on GitHub** (`github.com/lamalibre/portlama`) is unchanged here. Renaming the GitHub repo is a separate coordinated action — clones, the desktop's Feria-sibling-discovery walker, and the `lamalibre/plugin-development` sibling repo will be updated together when that lands.
  - **Out of scope (intentionally unchanged):** `RESERVED_API_PREFIXES` (route names like `tunnels`, `agents`, `gatekeeper`); registry filenames (`agents.json`, `servers.json`, `storage-servers.json`); HTTP headers; Tauri event names; capability names — these are namespaced by the package they live in, not by reverse-DNS.

### 2026-04-28

### Changed

- Brand-split rename across all operational identifiers — ecosystem-level surfaces use `lamalibre.*`, product-level (Portlama-specific) surfaces use `lamalibre.portlama.*`. 2.0.0 has not shipped, so this is a breaking rename with zero installed-base impact. NPM package names (`@lamalibre/portlama-*`), reserved API prefixes, capability names, registry filenames (`agents.json`, `servers.json`, `storage-servers.json`), Tauri event names, and HTTP header conventions stay product-scoped and are unaffected.
  - **launchd labels:** `com.portlama.{cloud,storage,local-plugin-host}` → `com.lamalibre.*` (ecosystem); `com.portlama.{server,admin,agent,desktop,agentd,serverd,chisel-<label>,panel-<label>}` → `com.lamalibre.portlama.*` (product).
  - **systemd units:** `portlama-{agentd,serverd,gatekeeper,chisel-<label>,panel-<label>}` → `lamalibre-portlama-*`; `portlama-local-plugin-host` → `lamalibre-local-plugin-host` (ecosystem); legacy `portlama-panel` unit name retired in favour of `lamalibre-portlama-serverd` (matches the package name).
  - **nginx file objects:** `portlama-panel-domain`, `portlama-panel-ip`, `portlama-auth`, `portlama-tunnel`, `portlama-app-<subdomain>`, `portlama-site-<id>`, `portlama-agent-panel-<subdomain>`, `portlama-mtls.conf`, `portlama-authz-cache.conf`, `portlama-authz-loc.conf` → `lamalibre-portlama-*`.
  - **Filesystem paths:** `/etc/portlama/...` → `/etc/lamalibre/portlama/...`; `~/.lamalibre/.portlama/...` → `~/.lamalibre/portlama/...` (de-hide); `~/.lamalibre/.portlama/local/` → `~/.lamalibre/local/` (hoist to ecosystem); `/opt/portlama/` → `/opt/lamalibre/portlama/`; `/etc/portlama/portlama-update-*.sh` → `/etc/lamalibre/portlama/update-*.sh`.
  - **Environment variables:** `PORTLAMA_{CLOUD_TOKEN,SPACES_ACCESS_KEY,SPACES_SECRET_KEY,NODE_BIN,NPM_BIN,FERIA_BIN}` → `LAMALIBRE_*` (ecosystem); `PORTLAMA_{CONFIG,DATA_DIR,PKI_DIR,STATE_DIR,CHISEL_AUTHFILE,CHISEL_KEYFILE,AGENTD_PATH,ENROLLMENT_TOKEN,P12_PASS}` → `LAMALIBRE_PORTLAMA_*` (product).
  - **Deep links:** `portlama://callback?token=…&domain=…` → `lamalibre://callback?product=portlama#token=…&domain=…&nonce=…` — scheme is ecosystem-wide; product is selected by query string and OAuth-style fragment carries the volatile parts.
  - **Cloud tags:** `portlama:managed` (single tag) → `lamalibre:managed` plus `product:portlama` (both required) — disambiguates resources owned by other Lamalibre products on the same DigitalOcean account.
  - **Sudoers temp prefixes:** `/tmp/portlama-authelia-*`, `/tmp/portlama-curl-*`, `/tmp/chisel-*`, `/tmp/portlama-portlama-server-ui-build` → `/tmp/lamalibre-portlama-*` — keeps sudoers `mv` rules narrowly scoped to the new prefix.
  - **Browser globals:** `window.__portlamaPlugins` → `window.__lamalibrePlugins`; `localStorage["portlama-cloud-disclaimer-dismissed"]` → `localStorage["lamalibre.cloud.disclaimer-dismissed"]`.
  - **DigitalOcean SSH key labels:** `portlama-update-<hex>` → `lamalibre-portlama-update-<hex>`.

### 2026-04-04

### Added

- Add Gatekeeper authorization service — generic principal-to-resource grant model with Portlama groups, nginx auth_request integration, and inline access-request pages on 403 (`portlama-gatekeeper` 0.1.0)
- Add three tunnel access modes: `public` (no auth), `authenticated` (Authelia login), `restricted` (Authelia + grant check) — configurable per tunnel at creation time (`panel-server`, `portlama-gatekeeper`)
- Add Gatekeeper admin panel — Dashboard, Groups, Grants, Access Requests, and Settings pages with full CRUD (`portlama-admin-panel`, `portlama-desktop`)
- Add Gatekeeper installer task — deploys package, creates state files, writes systemd service and nginx cache config (`create-portlama`)
- Add Gatekeeper CLI for local group, grant, and access management (`portlama-gatekeeper`)
- Add migration from legacy `user-plugin-access.json` grants to Gatekeeper's generic grant model (`portlama-gatekeeper`)
- Add Gatekeeper concept and API reference documentation (`panel-client`)
- Add server discovery — find existing Portlama-managed DigitalOcean droplets with DNS domain resolution and panel URL detection (`portlama-cloud`, `portlama-desktop`)
- Add SSH-based admin recovery — recover admin access when P12 certificate is lost via ephemeral SSH key pair and `portlama-reset-admin` (`portlama-cloud`, `portlama-desktop`)
- Add Discover Server wizard — desktop UI for discovering existing servers, registering them, and recovering admin certificates via SSH (`portlama-desktop`)
- Add `--json` non-interactive mode to admin certificate upgrade CLI with NDJSON progress output for desktop integration (`install-portlama-admin`)
- Add step-by-step progress reporting to agent uninstall with per-step status (complete/skipped/warning/failed) (`portlama-desktop`)
- Add type-to-confirm safety dialog for agent uninstall requiring the agent label to be typed (`portlama-agent-panel`)
- Add gatekeeper design document for future tunnel access control system (`panel-client`)

### Changed

- Rewrite desktop admin certificate upgrade as thin shell-out to `install-portlama-admin --json` replacing ~250 lines of Rust reimplementation (`portlama-desktop`)
- Move agent uninstall from `commands.rs` to `agents.rs` with per-agent scoping instead of removing the entire `~/.portlama` directory (`portlama-desktop`)

### Fixed

- Fix Keychain identity invisible after admin certificate upgrade — trust the Portlama CA in the login keychain via `security add-trusted-cert` (`install-portlama-admin`)
- Fix macOS curl unable to use Keychain identities — create a P12 file with the upgraded certificate for curl-based tools alongside the non-extractable Keychain import (`install-portlama-admin`)
- Fix `portlama-reset-admin` not restarting panel-server after config change — cached `adminAuthMode` prevented the reset from taking effect (`panel-server`)
- Fix Tauri error messages not displayed in admin and agent panel toasts — normalize plain string errors from `invoke()` via `errorMessage()` helper (`portlama-admin-panel`, `portlama-agent-panel`)
- Fix agent uninstall not navigating back to agent list after completion (`portlama-agent-panel`, `portlama-desktop`)
- Fix domain detection only matching 2-part TLDs — use DigitalOcean zone names for base domain identification (`portlama-cloud`)

### Removed

- Remove `access-control-sync.js` — Authelia access control rule sync replaced by Gatekeeper authorization (`panel-server`)

### Security

- Add shared API secret for Gatekeeper localhost management routes — prevents unsandboxed plugins from manipulating grants directly (`portlama-gatekeeper`, `panel-server`)
- Add fail-closed authorization — Gatekeeper denies access when tunnel is not found or `X-Original-URL` is missing, preventing bypass on empty cache (`portlama-gatekeeper`)
- Add admin-only enforcement for non-restricted tunnel access modes — agents cannot create `public` or `authenticated` tunnels (`panel-server`)
- Add session cache hard cap (10k entries) and Authelia-cookie-only cache key to prevent memory exhaustion and cache pollution on 512MB droplets (`portlama-gatekeeper`)
- Add group member cap (1000 per group) to prevent disk/memory exhaustion via unbounded membership (`portlama-gatekeeper`)
- Add admin role guard to all Gatekeeper proxy routes (`panel-server`)
- Add symlink attack protection to server directory cleanup on server removal (`portlama-desktop`)
- Add path traversal protection to SSH recovery cleanup — canonicalize paths before validation and use canonical path for operations (`portlama-cloud`, `portlama-desktop`)
- Fix TOCTOU in recovery cleanup — pass canonicalized directory path to Node.js CLI instead of original user input (`portlama-desktop`)

### 2026-04-02

### Added

- Add agent-side user plugin access — non-admin Authelia users can access agent-hosted plugins via dedicated tunneled subdomains with per-user access control (`panel-server`, `portlama-agent`, `portlama-desktop`, `portlama-admin-panel`)
- Add `target` field to grants — `'local'` for desktop install (existing), `'agent:<label>'` for browser access to a specific agent's plugin (`panel-server`)
- Add `plugin` tunnel type — Authelia-protected subdomain with nginx path rewriting to route traffic to the correct plugin on an agent's panel server (`panel-server`)
- Add `syncAllAccessControl()` — unified Authelia access control rule builder that merges site rules with plugin tunnel grant rules (`panel-server`)
- Add `Remote-User` header authentication to agent panel server — enables Authelia-authenticated users to access plugin routes via tunneled subdomains (`portlama-agent`)
- Add target selector (Local/Agent) to admin grant creation modal and target column to grant table (`portlama-admin-panel`)
- Add "Open in Browser" button for agent-side grants in desktop My Plugins page (`portlama-desktop`)
- Add user-access grant methods and agents endpoint to web admin client (`panel-client`)

### Security

- Restrict Authelia-authenticated users to plugin routes only — block `/api/*` management endpoints on agent panel server (`portlama-agent`)
- Add `Remote-User` header format validation to prevent header injection attacks (`portlama-agent`)
- Tighten `pluginName` regex to `^@lamalibre\/[a-z0-9][a-z0-9._-]*$` to prevent nginx config injection via crafted package names (`panel-server`)
- Add `pathPrefix` validation in `writeAppVhost()` as defense-in-depth against nginx directive injection (`panel-server`)
- Add admin-only restriction for plugin tunnel creation — agents with `tunnels:write` cannot create plugin tunnels (`panel-server`)
- Add `restrictAccess` flag for plugin tunnel Authelia rules — deny all non-admin access when no grants exist (admins-only by default) (`panel-server`)
- Add Authelia config backup/rollback on restart failure — prevents bricked authentication on config errors (`panel-server`)
- Add hard cap of 200 active grants to prevent Authelia config DoS via unbounded rule growth (`panel-server`)
- Add reserved route prefix validation — block plugin tunnels that would collide with `api`, `plugin-bundles`, or `internal` paths (`panel-server`)
- Return error to admin when Authelia access control sync fails on grant create/revoke instead of silent success (`panel-server`)
- Expand auth requirement to all `/{pluginName}/` routes (not just `/api/` paths) to prevent authentication bypass on non-API plugin routes (`portlama-agent`)

- Add Feria dev registry — local npm registry for `@lamalibre/*` packages with release artifact storage and GitHub Actions workflow runner (`feria`)
- Add Feria-first download fallback to desktop installer — checks local registry before GitHub Releases (`install-portlama-desktop`)
- Add plugin sidebar injection to desktop app — multi-page plugins replace agent tabs with plugin-specific navigation (`portlama-desktop`, `portlama-agent-panel`)
- Export `AgentPluginPanel` component for standalone plugin embedding with `onPagesDiscovered` callback (`portlama-agent-panel`)
- Add Plugins tab to desktop agent mode (`portlama-desktop`)

### Security

- Fix shell injection in desktop installer — replace `execSync` string interpolation with `execFileSync` array arguments in `installMacOS()` (`install-portlama-desktop`)
- Fix path traversal in Feria package store — validate scoped package names and apply `path.basename()` to prevent directory escape (`feria`)
- Fix path traversal in Feria release store — sanitize `tag` and `filename` parameters with `path.basename()` (`feria`)
- Fix host header poisoning in Feria — hardcode `registryUrl` from server config instead of deriving from `Host` header (`feria`)
- Fix over-broad URL decoding in Feria — `rewriteUrl` now only decodes `%2f` instead of full `decodeURIComponent` (`feria`)
- Add HTTPS-to-HTTP redirect downgrade protection in desktop installer (`install-portlama-desktop`)
- Add redirect depth limit (max 5 hops) to prevent infinite redirect loops in desktop installer (`install-portlama-desktop`)
- Fix Content-Disposition header injection in Feria — use strict character allowlist for asset filenames (`feria`)

### Changed

- Update plugin microfrontend theme API to use oklch color values via `HOST_THEME` constant (`portlama-agent-panel`)

**Affected packages:** `@lamalibre/portlama-panel-server` 0.1.30, `@lamalibre/portlama-agent` 1.0.24, `@lamalibre/portlama-admin-panel` 0.1.5, `@lamalibre/portlama-panel-client` 0.1.11, `@lamalibre/portlama-desktop` 0.1.15, `@lamalibre/create-portlama` 1.0.53, `@lamalibre/feria` 0.1.1, `@lamalibre/install-portlama-desktop` 0.0.7, `@lamalibre/portlama-agent-panel` 0.1.3, `@lamalibre/portlama-cloud` 0.1.4, `@lamalibre/portlama-identity` 0.1.1, `@lamalibre/portlama-tickets` 0.1.1

### 2026-04-01

### Added

- Add Authelia login to desktop app — non-admin users authenticate via browser-based OAuth-like flow and install plugins they've been granted access to (`panel-server`, `portlama-desktop`, `portlama-admin-panel`)
- Add "User Plugin Access" admin page for granting per-user, per-plugin enrollment rights (`portlama-admin-panel`, `portlama-desktop`)
- Add user-access API endpoints: grant CRUD (admin), OAuth authorize/exchange flow (public), plugin listing and enrollment (user session) (`panel-server`)
- Add HMAC-SHA256 signed user session tokens with 12h expiry and 2h inactivity timeout, distinct from 2FA sessions via `type: 'user-access'` field (`panel-server`)
- Add `portlama://` deep link scheme for desktop app OAuth callback with domain verification against stored pending login (`portlama-desktop`)
- Add User Login and My Plugins pages to desktop app sidebar (`portlama-desktop`)
- Add `user-access` to reserved API prefixes (`panel-server`, `portlama-agent`)
- Add nginx Authelia forward auth location for `/api/user-access/authorize` on auth vhost and public locations for exchange/plugins/enroll on panel domain vhost (`panel-server`)

### Security

- Add domain validation in desktop user-access login to prevent URL injection via crafted domain strings (`portlama-desktop`)
- Add deep link domain verification — store expected domain before opening browser, reject callbacks with mismatched domains to prevent MITM token theft (`portlama-desktop`)
- Add OTP hard cap (50 active tokens) and rate limiting on all user-access nginx locations to prevent DoS (`panel-server`)
- Fix agent plugin server routes bypassing authentication hook — auth now covers `/<plugin>/api/` routes in addition to `/api/*` (`portlama-agent`)
- Fix grant-to-plugin mismatch — desktop validates that the requested package matches the grant's plugin name before installation (`portlama-desktop`)
- Remove enrollment token from desktop frontend response to reduce credential exposure window (`portlama-desktop`)
- Upgrade OTP timing-safe comparison to use HMAC-digest pattern matching ticket system for defense-in-depth (`panel-server`)
- Add consumed grant cleanup (90-day retention) and stale OTP cleanup to prevent unbounded state file growth (`panel-server`)

- Add agent plugin hosting — agents serve plugins on their panel server (port 9393) with routes at `/<name>/...`, matching local plugin host URL pattern (`portlama-agent`)
- Add agent plugin lifecycle library with install, enable, disable, uninstall, update, and bundle read operations (`portlama-agent`)
- Add plugin CRUD endpoints to agent panel API: list, install, enable, disable, uninstall, update, and bundle serving (`portlama-agent`)
- Add Plugins management page to agent panel with curated plugin list, install form, plugin detail with microfrontend loader, enable/disable toggles, update checking, and uninstall (`portlama-agent-panel`)
- Add "Move to Agent" migration flow in desktop Local Plugins page — copies plugin data, installs on agent, removes local copy (`portlama-desktop`)
- Add `POST /api/agents/plugins/report` endpoint — agents report enabled plugin capabilities to server with persistence across restarts (`panel-server`)
- Add 8 Tauri commands for agent plugin management: get, install, enable, disable, uninstall, update, check-update, fetch bundle with chunked IPC for large bundles (`portlama-desktop`)
- Add `agents` to reserved API prefixes to prevent plugin name collision (`panel-server`, `portlama-agent`)
- Add server-side storage system — AES-256-GCM encrypted credential storage, plugin bindings, and admin API (`panel-server`)
- Add `POST /api/system/update` endpoint for admin-triggered panel self-update via systemd-run (`panel-server`)
- Add CSR-based agent certificate upgrade to hardware-bound via `POST /api/certs/agent/upgrade-cert` (`panel-server`)
- Add enrollment token revocation via `DELETE /api/certs/agent/enroll/:label` (`panel-server`)
- Add `@lamalibre/install-portlama-agent` package for agent cert upgrade to hardware-bound (new)
- Add Storage admin page to panel and admin-panel shared package (`panel-client`, `portlama-admin-panel`)
- Add panel server updater module with SSH-based remote update and health verification (`portlama-cloud`)
- Add panel update commands to desktop app: `check_panel_update`, `update_panel_server` (`portlama-desktop`)
- Add storage-to-panel bridge commands in desktop: `push_storage_to_panel`, `bind_plugin_storage`, `setup_plugin_storage` (`portlama-desktop`)

### Changed

- Refactor agent plugin CLI to delegate to shared `agent-plugins.js` library — CLI is now a thin wrapper (`portlama-agent`)
- Expand systemd `ReadWritePaths` for agent panel service to include agent data directory for plugin runtime state (`portlama-agent`)
- Migrate panel-client pages to portlama-admin-panel shared package — panel-client now consumes pages from the shared library (`panel-client`, `portlama-admin-panel`)
- Replace P12-based agent enrollment with CSR-based token enrollment — agent generates keypair locally, sends CSR with one-time token (`portlama-agent`)
- Remove macOS Keychain identity import from agent CLI — desktop app handles Keychain via Rust crate (`portlama-agent`)
- Enrollment token creation now silently replaces existing active token for the same label instead of returning 409 (`panel-server`)

### Fixed

- Add CORS support to agent panel server for desktop app plugin microfrontends — Tauri and localhost origins with credentials (`portlama-agent`)
- Add localhost-origin mTLS bypass on agent panel server — plugin microfrontend browser fetches no longer require mTLS headers when accessed from the desktop app (`portlama-agent`)
- Fix agent panel `--json` flag not propagated from global CLI flags — `getPanelExposeStatus` returned human-readable text instead of JSON (`portlama-agent`)
- Fix agent plugin routes mounted at wrong prefix — plugins expect `/${name}/...` (matching local plugin host) not `/api/plugins/${name}/...` (`portlama-agent`)
- Fix plugin disable endpoint race condition — `setImmediate` replaced with `setTimeout(500)` to flush HTTP response before panel service restart (`portlama-agent`)
- Fix Tauri IPC crash with large plugin bundles — split JS source into 16KB chunks in Rust, join in JavaScript to avoid WebKit JSON parser limits (`portlama-desktop`)
- Fix CSP blocking plugin microfrontend API calls — add `http://127.0.0.1:*` to `connect-src` and `'unsafe-eval'` to `script-src` (`portlama-desktop`)
- Fix `panel.json` written with mode 0640 instead of 0600 — file contains session secrets (`panel-server`, `create-portlama`)
- Fix missing fsync before rename in config auto-write and updateConfig — crash could corrupt config (`panel-server`)
- Fix CORS `origin: true` on local plugin host reflecting arbitrary origins with credentials — restrict to Tauri and localhost origins (`portlama-agent`)
- Fix sudoers wildcard for self-update allowing potential argument injection — tighten to require `.sh` extension (`create-portlama`)
- Fix missing buffer length validation in `decryptCredential` — corrupted data could cause unpredictable crypto errors (`panel-server`)
- Fix read-only storage operations unnecessarily holding write mutex (`panel-server`)
- Fix update script not cleaned up when systemd-run launch fails (`panel-server`)

### Security

- Tighten sudoers rule for panel self-update: pin `.sh` extension, add descriptive comment about wildcard scope (`create-portlama`)
- Restrict local plugin host CORS to explicit origin allowlist instead of echoing any origin (`portlama-agent`)
- Change `panel.json` file permissions from 0640 to 0600 — contains `sessionSecret` and `panel2fa.secret` (`panel-server`, `create-portlama`)

**Affected packages:** panel-server 0.1.28, panel-client 0.1.10, portlama-agent 1.0.22, portlama-agent-panel 0.1.2, create-portlama 1.0.51, portlama-admin-panel 0.1.3, portlama-cloud 0.1.3, portlama-desktop 0.1.14, install-portlama-agent 1.0.0 (new)

---

### 2026-03-30

### Added

- Add identity system for Authelia user metadata in plugin routes — plugins can identify which Authelia user is making a request through protected subdomains
- Add `@lamalibre/portlama-identity` SDK (v0.1.0) with `parseIdentity()` parser, `IdentityClient` for user/group queries, and Fastify plugin (`@lamalibre/portlama-identity/fastify`)
- Add `identity:read` and `identity:query` agent capabilities for identity header parsing and user metadata queries
- Add `GET /api/identity/self`, `GET /api/identity/users`, `GET /api/identity/users/:username`, `GET /api/identity/groups` panel API endpoints
- Add nginx `Remote-*` header clearing on all vhosts to prevent client-forged identity headers (panel domain, panel IP, app, static site, agent panel, public endpoints)
- Add identity capability toggles to admin certificate management UI
- Add "Create Storage Server" wizard to the desktop app — 3-step flow (Credentials → Configuration → Provisioning) for provisioning DigitalOcean Spaces buckets (`portlama-desktop`)
- Add storage server section to the Servers page with dedicated StorageServerCard component showing bucket details and destroy/remove actions (`portlama-desktop`)
- Add OS keychain storage for Spaces credentials via `com.portlama.storage` service — access key + secret key stored as JSON, never in plaintext (`portlama-desktop`)
- Add 9 Tauri commands for storage server lifecycle: credential management, validation, region listing, provisioning with NDJSON progress, registry CRUD, and destroy (`portlama-desktop`)
- Add `validate-spaces` CLI command for credential validation before provisioning (`portlama-cloud`)
- Add `StorageProvider` interface and DigitalOcean Spaces implementation for provisioning S3-compatible object storage independently from compute servers (`portlama-cloud`)
- Add `provision-storage`, `destroy-storage`, `storage-servers`, and `spaces-regions` CLI commands for storage lifecycle management (`portlama-cloud`)
- Add storage server registry at `~/.portlama/storage-servers.json` with atomic writes (`portlama-cloud`)
- Add minimal AWS Signature V4 signing for S3-compatible APIs using only `node:crypto` — no new dependencies (`portlama-cloud`)
- Extract shared `CleanupStack` from compute provisioner for reuse by both compute and storage provisioners (`portlama-cloud`)

### Changed

- Update E2E test infrastructure to use deterministic static IPs (`10.13.37.0/24`) — eliminates DHCP instability across snapshot restores
- Update E2E agent setup to use enrollment token flow instead of legacy P12 certificate transfer
- Update E2E VM provisioning with tiered snapshot system (node-ready → installed → provisioned) for faster iteration

**Affected packages:** portlama-identity 0.1.0 (new), panel-server 0.1.13, portlama-admin-panel 0.1.2, portlama-desktop 0.1.12, create-portlama 1.0.42, install-portlama-e2e-mcp 0.2.0, portlama-cloud 0.1.3

### Fixed

- Fix agent certificate revocation skipping active certs when a revoked entry with the same label exists in the registry
- Fix rate limiting blocking localhost API calls during rapid test/automation sequences — exempt `127.0.0.1` and `::1` from the global rate limit
- Fix `portlama-agent uninstall` hanging when run without a TTY (e.g. via `multipass exec` or CI) — use simple renderer when no terminal is attached
- Fix DigitalOcean token validation rejecting correctly-scoped tokens — update scope parser to handle both comma-separated and space-separated `X-OAuth-Scopes` header formats (OAuth 2.0 RFC 6749 compatibility)
- Fix stale scope names in dangerous-scope check — `loadbalancer:*` → `load_balancer:*`, `volume:*` → `block_storage:*` per current DO API
- Fix false rejection of tokens with `database:create` — now recognized as a DO-documented associated scope of `droplet:create`

**Affected packages:** panel-server 0.1.13, portlama-agent 1.0.16, portlama-cloud 0.1.2

### Security

- Fix SSRF in agent panel API proxy — validate that all curl targets use `https://` scheme before invocation (`portlama-agent`)
- Fix XSS and open-redirect in onboarding complete page — reject non-`https://` URLs in panel and auth link `href` attributes (`panel-client`)
- Fix clear-text password logging in installer summary and admin reset CLI — reference the password file path instead of printing the password (`create-portlama`, `panel-server`)
- Fix polynomial ReDoS in email validation regex used during cloud provisioning (`portlama-cloud`)
- Fix polynomial ReDoS in trailing-slash normalization for panel URLs and cert paths (`portlama-tickets`, `panel-server`)
- Fix incomplete HTML tag sanitization in documentation page heading ID generation (`panel-client`)
- Add `@fastify/rate-limit` (100 req/min) to panel server, agent panel server, and local plugin host (`panel-server`, `portlama-agent`)
- Add `permissions: contents: read` to CI workflow to follow least-privilege principle

**Affected packages:** panel-server 0.1.12, panel-client 0.1.9, portlama-agent 1.0.14, portlama-tickets 0.1.0, portlama-cloud 0.1.2, create-portlama 1.0.39

### 2026-03-29

### Added

- Add DigitalOcean DNS management to the cloud provisioning wizard — when the API token includes the `domain` resource group, the wizard shows a Domain step where users can select a DO-managed domain (or create a new one) and have A + wildcard A records created automatically after droplet creation
- Add `domains`, `create-domain`, and `domain-records` CLI commands to `portlama-cloud`
- Add `get_cloud_domains` and `create_cloud_domain` Tauri commands for desktop app integration
- Add `setup_dns` provisioning step between `wait_droplet` and `wait_ssh` — creates DNS records and registers them in the cleanup stack for rollback on failure
- Add standalone local plugin installation via the desktop app — install and manage `@lamalibre/` plugins directly on the local machine without requiring a server or agent
- Add "Local Plugins" sidebar section visible in both Agents and Servers modes in the desktop app
- Add local plugin host Fastify server on `127.0.0.1:9293` — mounts enabled plugin server routes and serves panel bundles, managed as a launchd/systemd user-level service
- Add curated plugin browser (Herd, Shell, Sync, Gate) with install, enable, disable, uninstall lifecycle
- Add plugin panel rendering via microfrontend loader for locally-installed plugins
- Add `modes` field to `portlama-plugin.json` manifest schema — plugins declare support for `server`, `agent`, and/or `local` execution modes (defaults to `['server', 'agent']`)
- Add bearer token authentication and Host header validation (DNS rebinding protection) to the local plugin host
- Add `local_plugins.rs` Tauri module with 11 commands for local plugin management from the desktop app

- Add agent web panel expose feature — agents can serve their management panel at `agent-<label>.<domain>` via a tunnelled mTLS-protected subdomain
- Add `panel:expose` capability for agent certificates — admin grants per-agent permission to expose the panel
- Add `POST /api/tunnels/expose-panel`, `DELETE /api/tunnels/retract-panel`, `GET /api/tunnels/agent-panel-status` endpoints for panel tunnel lifecycle
- Add `type` field to tunnel records (`app` or `panel`) with `agent-` subdomain prefix reserved for panel tunnels
- Add mTLS nginx vhost for panel tunnels — uses client certificate verification instead of Authelia forward auth
- Add agent panel Fastify HTTP server (`panel-server.js`) serving the SPA and REST API on `localhost:9393`
- Add independent panel system service (`com.portlama.panel-<label>` on macOS, `portlama-panel-<label>` on Linux) so the panel survives agent restarts
- Add `portlama-agent panel` CLI command with `--enable [--port 9393]`, `--disable`, and `--status [--json]` modes
- Add web agent client (`createWebAgentClient()`) — HTTP-based `AgentClient` implementation for the web SPA
- Add web panel expose toggle in agent panel Settings page with status indicator and URL display
- Add Tauri commands `get_panel_expose_status` and `toggle_panel_expose` for desktop app integration
- Add `build` script to `create-portlama` that runs `bundle-vendor.js`, keeping bundled panel-server in sync with source
- Add E2E tests for panel expose in both single-VM (19-panel-expose.sh) and three-VM (15-panel-expose.sh) suites
- Add in-app agent installation wizard to desktop app — guides users through server selection, enrollment token generation, and real-time setup progress
- Add DNS record override option in the cloud provisioning Domain step — detects existing A/wildcard records with conflicting IPs and offers an override checkbox to update them in place
- Add `get_cloud_domain_records` Tauri command and `doPut` API helper for fetching and updating DigitalOcean DNS records
- Add full server-side onboarding completion to the cloud provisioner — after droplet creation, automatically runs domain setup, DNS verification, and provisioning via mTLS-authenticated SSH curl through nginx (port 9292)
- Add `domain` field to `ServerEntry` in both TypeScript and Rust — persists the configured domain in the local server registry
- Add two-step server destroy confirmation in desktop app — inline Yes/No prompt followed by a type-to-confirm modal requiring the exact server label

### Changed

- Replace Agents/Servers mode toggle in desktop app sidebar with unified section layout — AGENTS, SERVERS, and LOCAL sections are always visible, agents and servers listed inline with status indicators, drill-down expands sub-navigation within each section
- Move Overview from a wizard tab to a scrollable popup screen in the cloud provisioning wizard, freeing horizontal space for remaining steps
- Add `--json` global flag to `portlama-agent setup` for NDJSON progress output (desktop app integration)
- Add `install_agent` Tauri command — checks Node.js, installs CLI via npm, streams NDJSON progress as `agent-install-progress` events
- Add "Install Agent" button to Agents page empty state and "Add Agent" header button for existing agents
- Add E2E tests for agent JSON setup in both single-VM (20-agent-json-setup.sh) and three-VM (16-agent-json-setup.sh) suites
  - Single-VM suite passed; three-VM suite needs a clean re-run (orchestrator interrupted during cleanup)

- Add `@lamalibre/portlama-agent-panel` shared package — extract agent-mode pages (Dashboard, Tunnels, Services, Logs, Settings) into a host-agnostic React library with `AgentClientContext` abstraction
- Add `createDesktopAgentClient(label)` factory in the desktop app — Tauri-backed implementation of the `AgentClient` interface with multi-agent label binding
- Add URL scheme validation on all `openExternal` calls — only HTTP(S) URLs accepted
- Add cross-agent cache isolation — agent query data is cleared when switching between agents
- Add `--json` flag to `create-portlama` installer for NDJSON progress output, enabling programmatic consumption by desktop and CI tools
- Add local server installation from the desktop app — install Portlama directly on the local Linux machine via `pkexec` privilege escalation
- Add "Install on This Machine" option to the Servers page dropdown (disabled on macOS with "Linux only" indicator)
- Add `LocalInstallWizard` component with overview, progress streaming, and completion steps
- Add existing installation detection and import — register a pre-existing `/etc/portlama/` installation without reinstalling
- Add E2E tests for `--json` installer output in both single-VM and three-VM suites

### Changed

- Update desktop app to consume agent pages from `@lamalibre/portlama-agent-panel` instead of local page components
- Namespace all agent-panel React Query keys with `['agent', ...]` prefix to prevent collisions with admin-panel queries

### Fixed

- Fix dashboard memory readout showing inflated values on Linux — use `mem.active` / `mem.available` instead of `mem.used` / `mem.free` from `systeminformation`, which incorrectly included kernel buffers and disk cache
- Fix server health check returning offline for mTLS-protected servers — attach admin P12 certificate to the health check curl request
- Fix cleanup spinner not stopping after successful provisioning in the cloud wizard
- Remove white background from desktop app dock icon — icon now renders with transparency on macOS

### Security

- Fix shell injection vector in provisioner SSH curl command — domain and email values are now base64-encoded before shell interpolation, preventing command injection via crafted domain names
- Add server-side input validation for domain names, subdomains, and emails in the provisioner — validates format with strict regexes before any use
- Add pagination hard cap (MAX_PAGES=10) to DNS list functions to prevent unbounded memory consumption
- Validate tunnel UUID parameters with regex before URL interpolation in agent panel API proxy routes
- Enforce `panel:expose` capability on PATCH and DELETE operations for panel-type tunnels
- Prevent cross-agent panel tunnel spoofing — agents can only create panel tunnels matching their own certificate label
- Strip sensitive fields from agent panel config endpoint — return `hasCertificate` boolean instead of filesystem paths
- Restrict panel server port to unprivileged range (1024-65535)
- Validate panel server mTLS CN strictly — accept only `agent:<label>` or `admin` (not any non-agent cert)
- Use constant-memory log reading (`tail -n 200`) instead of unbounded `readFile` to prevent OOM on 512MB droplets
- Pass enrollment token via `PORTLAMA_ENROLLMENT_TOKEN` env var in desktop agent install — never exposed in process args
- Validate `panel_url` scheme (`https://` required) in `install_agent` Tauri command to prevent SSRF via `file://` or other protocols
- Add concurrency guard on `install_agent` — prevents race conditions from concurrent installations for the same label
- Use `npm install --ignore-scripts` when installing agent CLI from desktop app
- Validate NDJSON-supplied file paths against `/etc/portlama/pki/` prefix with symlink resolution to prevent path traversal
- Use `libc::getuid()` for privilege operations instead of the `$USER` environment variable
- Gate `CARGO_MANIFEST_DIR` dev paths to debug builds only to avoid leaking developer filesystem layout in release binaries
- Bound NDJSON line reads to 64 KB to prevent memory exhaustion from a misbehaving child process
- Inherit stderr from child process to avoid pipe deadlock on verbose installations

**Affected packages:**

- `@lamalibre/portlama-cloud`: 0.1.1 → 0.1.2
- `@lamalibre/portlama-panel-server`: 0.1.10 → 0.1.12
- `@lamalibre/portlama-panel-client`: 0.1.8 → 0.1.9
- `@lamalibre/portlama-agent`: 1.0.11 → 1.0.14
- `@lamalibre/portlama-agent-panel`: 0.1.0 → 0.1.1
- `@lamalibre/portlama-admin-panel`: 0.1.0 → 0.1.1
- `@lamalibre/portlama-desktop`: 0.1.6 → 0.1.12
- `@lamalibre/create-portlama`: 1.0.35 → 1.0.38

### 2026-03-28

### Added

- Add multi-agent support — configure multiple agents pointing to different Portlama servers, each with isolated config, certs, logs, and plugins at `~/.portlama/agents/<label>/`
- Add `list` command to show all configured agents with connection status
- Add `switch <label>` command to change the default agent
- Add `--label` global flag to target a specific agent from any command
- Add `plugin` command for local agent plugin management (install, uninstall, update, status)
- Add `uninstall --all` with confirmation prompt to remove all agents and `~/.portlama`
- Add Agents landing page in desktop app — list all agents with start/stop controls and per-agent drill-down into Dashboard, Tunnels, Logs, and Settings
- Add `agents.rs` Tauri module — agent registry management with start/stop/restart/logs/tunnels/config commands
- Add automatic migration from single-agent (`agent.json`) to multi-agent registry with legacy file cleanup
- Add `upsertAgent` registry helper — idempotent add-or-update for agent entries
- Add dual-mode desktop app — sidebar toggle switches between Agents (local agent management) and Servers (per-server admin panel with drill-down from server list)
- Add `@lamalibre/portlama-admin-panel` shared React package — admin UI pages, `AdminClientContext` abstraction, and components consumed by both web panel and desktop app
- Add per-server admin panel in desktop app — Dashboard, Tunnels, Services, Static Sites, Users, Certificates, Tickets, Plugins, and Settings pages via `portlama-admin-panel`
- Add "Manage" button on server cards — drills into that server's admin panel with back navigation to server list
- Add admin certificate detection and import — cloud-provisioned servers auto-detected, manual P12 import for agent-setup servers
- Add 2FA session support in desktop app — TOTP verification modal with in-memory session cookie storage (12h expiry)
- Add admin log streaming via HTTP polling — `admin_start_log_stream`/`admin_stop_log_stream` Tauri commands with per-service event filtering
- Add 50+ Tauri admin commands bridging desktop UI to panel-server API via admin mTLS (users, sites, certs, services, tickets, plugins, tunnels)
- Add `AdminClientContext` data client implementations — web via `apiFetch()`, desktop via Tauri `invoke()`
- Add cloud provisioning via DigitalOcean — create, monitor, and destroy servers directly from the desktop app without SSH or terminal commands
- Add `@lamalibre/portlama-cloud` package — cloud provider abstraction with DigitalOcean implementation, token scope validation, SSH provisioning, and NDJSON progress protocol
- Add Create Server wizard with 6-step flow: Overview → Token → Region → Size → Label → Create
- Add droplet size selection — curated list of Basic tier sizes filtered by region, with 512MB ($4/mo) as recommended default
- Add region latency probing via DigitalOcean Spaces endpoints (replaces decommissioned `speedtest-*.digitalocean.com`)
- Add token scope validation with dangerous-scope rejection — tokens with `database:delete`, `kubernetes:create`, etc. are blocked
- Add probe-based validation fallback when `account:read` scope is absent
- Add Overview/disclaimer step with risks, security measures, DO team isolation recommendation, documentation links, and "do not show again" persistence
- Add onboarding domain and email fields to the wizard — optionally sets domain on the panel during provisioning
- Add real-time provisioning progress with braille spinner and running command display in the wizard
- Add `provision-progress` Tauri event for live step-by-step progress updates from Rust backend to React frontend
- Add multi-server management — register, switch, health-monitor, and destroy servers from the Servers tab
- Add "Add Existing Server" flow for manually provisioned servers
- Add OS credential storage module — macOS Keychain (`security-framework` crate) and Linux libsecret (`secret-tool`) for API tokens and P12 passwords
- Add server registry at `~/.portlama/servers.json` with atomic writes and `load_effective_config()` fallback from active server to legacy `agent.json`
- Add cloud provisioning guide with step-by-step DO token setup, team isolation recommendation, and troubleshooting reference
- Add state-colored tray icon — green (connected), red (disconnected), amber (checking), gray (not configured)
- Add `set_tray_state` Tauri command for frontend-driven tray icon updates synced with connection status

### Changed

- Update `load_effective_config()` to three-tier priority: `agents.json` → `servers.json` → `agent.json`
- Update per-agent service names to include label: `portlama-chisel-<label>` (plist/systemd)
- Update per-agent plugin state to `~/.portlama/agents/<label>/plugins.json` and `plugins/` directories
- Extract admin pages from `panel-client` into shared `portlama-admin-panel` package — web panel now imports from the shared package
- Update desktop app server list from agent-only tab to Servers mode landing page with drill-down navigation
- Update desktop sidebar to show mode-contextual navigation — agent tabs, server list, or per-server admin tabs

### Fixed

- Fix `launchctl list` PID parsing — use exact column match instead of substring to prevent false positives between agents with similar labels
- Fix `storeEnrolledCert` receiving enrollment CN instead of local agent label, causing writes to wrong directory
- Fix `loadRegistry` silently swallowing JSON parse errors — now only returns null for missing file, throws on corruption
- Fix `saveRegistry` and `saveAgentConfig` missing `fsync` before rename — prevents data loss on power failure
- Fix agent log directories created with world-readable 0o755 instead of 0o700
- Fix `uninstallLegacy` not unloading the running agent before removing files

### Security

- Add path traversal validation on agent labels and server IDs in Rust filesystem operations
- Add cookie value allowlist validation before passing 2FA session cookies to curl
- Add file upload path validation — rejects symlinks, non-regular files, and curl metacharacters
- Add response body truncation in error messages — prevents server internals leaking to UI (max 200 chars, UTF-8 boundary safe)
- Add service action allowlist — only `start`, `stop`, `restart` accepted by `admin_service_action`
- Add max concurrent log stream limit (5) to prevent resource exhaustion
- Add `files` field to `portlama-admin-panel` package.json to prevent artifact leakage on npm publish

### Changed

- Update app icon to llama-only silhouette on transparent background (removed white square and "CODELAMA" text)
- Update tray icon to match new llama silhouette
- Remove duplicate tray icon caused by both `tauri.conf.json` and `tray.rs` creating separate instances
- Update documentation across 10+ files for cloud provisioning, multi-server support, and credential storage

### Security

- Add token scope validation — reject overly broad DO tokens, require minimum 5 resource groups (account, droplet, regions, ssh_key, tag)
- Add `portlama:managed` tag safety check — refuse to destroy droplets without the tag
- Add credential storage via OS keychain — tokens and P12 passwords never stored in plaintext files or passed as CLI arguments
- Add temporary SSH key lifecycle — ed25519 keypair generated per provisioning session, securely deleted after use
- Add cloud-init wait before apt operations — prevents cache corruption from concurrent background processes on fresh droplets
- Add panel health check via SSH before certificate enrollment — bypasses nginx mTLS requirement on `/api/` routes

**Affected packages:**

- `@lamalibre/portlama-admin-panel` 0.1.0 (new package)
- `@lamalibre/portlama-desktop` 0.1.3 → 0.1.6
- `@lamalibre/portlama-panel-client` 0.1.8 → 0.1.9
- `@lamalibre/portlama-cloud` 0.1.0 → 0.1.1
- `@lamalibre/create-portlama` 1.0.34 → 1.0.35

### 2026-03-26

### Added

- Add ticket system for agent-to-agent authorization — scopes, instances, assignments, tickets, and sessions
- Add Tickets management page in panel UI with tabs for scopes, instances, assignments, tickets, and sessions
- Add ticket API endpoints: scope CRUD, instance registration/heartbeat/deregister, assignment management, ticket request/validate/inbox, session lifecycle
- Add instance liveness tracking with automatic cleanup — active → stale (5 min) → dead (1 hr)
- Add agent panel-api functions for ticket operations (scope registration, instance management, ticket request/validate, session lifecycle)
- Add `@lamalibre/portlama-tickets` TypeScript SDK for client-side ticket lifecycle — `TicketClient`, `TicketInstanceManager` (source side), `TicketSessionManager` (target side)
- Add instance deregistration on SDK shutdown — `TicketInstanceManager.stop()` calls `DELETE /api/tickets/instances/:id` for immediate cleanup
- Add `certbot renew` force-renewal option — `renewCert(domain, { forceRenewal: true })` in certbot library

### Changed

- Extract reserved API prefixes into shared `constants.js` module — single source of truth for plugin and ticket scope name validation
- Use `renewCert()` library function in cert renewal route instead of raw `execa` call
- Add `--non-interactive` flag to `certbot certificates` invocations

### Security

- Constrain sudoers `openssl pkcs12 -export` rule to `-out /etc/portlama/pki/*` with required encryption flags — prevents arbitrary file writes
- Narrow sudoers `authelia storage *` to `authelia storage user totp generate *` — limits to the single subcommand actually used
- Add `--ignore-scripts` to `npm install --production` in installer and redeploy — blocks postinstall script execution from dependencies
- Add `enroll` to plugin reserved names — prevents plugin from shadowing the public enrollment endpoint
- Add `tickets` and `settings` to plugin reserved display labels — prevents sidebar navigation confusion
- Add self-ticket rejection — source agent cannot issue tickets targeting itself
- Add rate limit interval cleanup on graceful shutdown
- Replace raw `timingSafeEqual` with HMAC-SHA256 comparison — eliminates length-leak side channel using per-process random key and fixed-length digests
- Generate session IDs server-side via `crypto.randomBytes(16)` — prevents client-chosen ID collisions
- Enforce server-side `lastActivityAt` timestamps — prevents clients from extending session lifetime
- Add host validation on `transport.direct.host` — rejects private IPs, loopback, link-local, and cloud metadata endpoints (SSRF prevention)
- Tighten sudoers `mv` rules with specific temp-file prefixes — `portlama-authelia-*` for authelia configs, `chisel-*` for chisel binary (was `chisel_*`), remove dead `portlama-service-*` and `portlama-pki-*` rules
- Remove certbot stderr from HTTP error responses in cert renewal endpoint — details logged server-side only

**Affected packages:**

- `@lamalibre/create-portlama` 1.0.32 → 1.0.34
- `@lamalibre/portlama-panel-server` 0.1.8 → 0.1.10
- `@lamalibre/portlama-panel-client` 0.1.6 → 0.1.8
- `@lamalibre/portlama-agent` 1.0.8 → 1.0.10
- `@lamalibre/portlama-tickets` 0.1.0 (new package)

### 2026-03-25

### Added

- Add Linux (Ubuntu) support to portlama-agent — systemd service management alongside existing macOS launchd support
- Add platform-agnostic `GET /api/tunnels/agent-config` endpoint returning Chisel args, domain, and tunnel metadata for any platform
- Add `service-config.js` module that generates plist (macOS) or systemd unit (Linux) from the same Chisel args
- Add `service.js` unified service management abstraction dispatching to launchctl (macOS) or systemctl (Linux)
- Add `cert-store.js` portable certificate storage — macOS Keychain (non-extractable) or Linux P12 file (mode 0600)
- Add `PORTLAMA_ENROLLMENT_TOKEN` environment variable for token-based setup to avoid token exposure in process listings
- Add `chisel-args.js` shared module on panel-server, extracting Chisel argument construction from plist generation for reuse
- Add opt-in TOTP two-factor authentication for admin panel — setup, confirm, verify, and disable via Settings API
- Add Settings page in panel UI with 2FA enable/disable toggle, QR code display, and verification modal
- Add `twofa-session` Fastify middleware — runs after mTLS, before roleGuard, enforces 2FA session for admin cert holders
- Add HMAC-SHA256 signed session cookie (`portlama_2fa_session`) with 12h absolute / 2h inactivity expiry
- Add TOTP replay protection and +/-1 step drift window (RFC 6238, SHA-1, 30s period)
- Add rate limiting on 2FA verify endpoint — 5 attempts per 2 minutes per IP, 5-minute ban

### Changed

- Update agent description from "Mac agent" to cross-platform "tunnel agent for Portlama"
- Update all agent commands (`setup`, `update`, `status`, `uninstall`) to use platform-agnostic service and config abstractions
- Update `fetchPlist` → `fetchAgentConfig` in agent panel-api module, consuming the new platform-agnostic endpoint
- Update agent setup to detect platform and branch to Keychain import (macOS) or P12 file storage (Linux)
- Update E2E test scripts and orchestrator for Linux agent provisioning
- Update `portlama-reset-admin` CLI to clear 2FA state and re-enable IP vhost on recovery

### Security

- Add Chisel argument validation in `service-config.js` — rejects control characters, enforces `127.0.0.1`-only tunnel bindings to prevent pivoting via compromised panel response
- Add IP:9292 vhost auto-disable when 2FA is enabled — forces domain-only access to prevent certificate-only bypass
- Add agent cert (CN=agent:\*) bypass for 2FA — agents never need a session cookie, only admin cert holders are challenged

**Affected packages:**

- `@lamalibre/create-portlama` 1.0.31 → 1.0.32
- `@lamalibre/portlama-panel-server` 0.1.6 → 0.1.8
- `@lamalibre/portlama-panel-client` 0.1.4 → 0.1.6
- `@lamalibre/install-portlama-e2e-mcp` 0.1.3 → 0.1.4
- `@lamalibre/portlama-agent` 1.0.7 → 1.0.8

### 2026-03-24

### Added

- Add multi-page plugin manifest support — plugins can declare multiple panel pages with per-page icons and titles, rendered as grouped sidebar entries
- Add `displayName` field to plugin manifest for human-friendly sidebar section headers
- Add `config` field to plugin manifest for declarative plugin configuration schemas (type, default, enum, description)
- Add nested capabilities format (`{ agent: [...] }`) alongside existing flat array, normalized to flat array internally
- Add `apiPrefix` field to multi-page plugin manifest for declaring the plugin's API route prefix
- Update `/run-e2e` skill to use MCP E2E tools (`mcp__e2e__*`) as preferred method with orchestrate.sh as fallback

### Changed

- Update plugin management UI to show `displayName` as primary label with package name as subtitle
- Update plugin management UI to show page count for multi-page plugins

### Removed

- Remove built-in shell (remote tmux) feature — extracted to standalone plugin at `@lamalibre/shell`
- Remove `shell-server`, `shell`, `shell-log`, and `cp` commands from portlama-agent CLI
- Remove all `/api/shell/*` endpoints (12 REST + 2 WebSocket) from panel-server
- Remove Shell tab and Tauri shell commands from desktop app
- Remove `shell` from plugin RESERVED_NAMES to allow shell plugin registration

### Security

- Add path regex constraint on plugin page paths (`/^\/[a-z0-9-/]*$/`) to prevent route traversal
- Add config key regex constraint (`/^[a-zA-Z][a-zA-Z0-9_-]*$/`) to prevent prototype pollution via `__proto__` or `constructor` keys
- Add config default type validation — default value must match declared type
- Add config record size limits (max 50 keys, max 100 enum values per key) to prevent registry bloat on 512MB droplets
- Add `displayName` reserved label check — rejects names matching core navigation items (Dashboard, Tunnels, etc.)
- Add `displayName` printable ASCII constraint to prevent Unicode control character UI spoofing
- Add `apiPrefix` enforcement — must match `/api/{pluginName}` to prevent core route shadowing
- Add pages array bounds (max 50 pages) and uniqueness constraint on page paths within a plugin
- Add `Object.hasOwn()` guard on sidebar icon resolution to prevent prototype chain lookups

### 2026-03-23

### Added

- Add MCP server for E2E test infrastructure with 19 tools: VM lifecycle, snapshots, provisioning, test execution with dependency resolution, and two-tier logging
- Add npx installer (`npx @lamalibre/install-portlama-e2e-mcp`) that auto-registers the MCP server with Claude Code via `claude mcp add`
- Add VM resource profiles (production/development/performance) matching real deployment tiers
- Add snapshot checkpoint system for fast VM state restore between test iterations
- Add hot-reload tool for re-deploying individual packages to VMs without full reprovisioning
- Add test dependency graph so individual tests can run with automatic prerequisite resolution
- Add auto-discovery of test files from filesystem with git-tracked allowlist — only committed scripts matching `NN-name.sh` are executable
- Add hardware-bound certificate enrollment for agents — private keys generated in macOS Keychain as non-extractable, enrolled via one-time tokens and CSR signing
- Add `POST /api/certs/agent/enroll` admin endpoint to generate enrollment tokens (10-minute expiry, single-use)
- Add `POST /api/enroll` public endpoint for agents to enroll with token + CSR (no mTLS required)
- Add `portlama-agent setup --token <token> --panel-url <url>` for hardware-bound agent enrollment
- Add admin hardware-bound certificate upgrade via `POST /api/certs/admin/upgrade-to-hardware-bound`
- Add `GET /api/certs/admin/auth-mode` endpoint to check admin authentication mode
- Add `portlama-reset-admin` CLI tool for emergency admin cert recovery (root-only, server console)
- Add `@lamalibre/install-portlama-admin` package for admin hardware-bound certificate upgrade via npx
- Add enrollment method badge (P12 / Hardware-Bound) to agent certificate list in panel UI
- Add "Enrollment Token" button to panel UI with token display, copy, and setup command
- Add `enrollmentMethod` field to agent registry and certificate list API response
- Add nginx rate limiting on public `/api/enroll` endpoint (5 requests/minute per IP)

### Changed

- Update nginx mTLS snippet to `ssl_verify_client optional` with per-location enforcement, enabling public endpoints alongside mTLS-protected routes
- Update all agent CLI commands to support both P12 and Keychain authentication via config object dispatch
- Update Tauri desktop app config and API layer to support optional P12 fields and Keychain identity
- Hide P12 download button for hardware-bound agents in panel UI
- Block P12 download and rotation with 410 Gone when admin uses hardware-bound authentication

### Security

- Add domain parameter validation (regex) in E2E MCP to prevent shell injection in provisioning commands
- Add path traversal protection on E2E MCP log and test result file reads
- Add snapshot name validation in E2E MCP to prevent argument injection
- Add restricted file permissions (0o700 dir, 0o600 files) for E2E MCP state files containing credentials
- Add P12 password transfer via file in E2E MCP instead of command-line arguments to prevent process listing exposure
- Add explicit environment variable allowlist in E2E MCP for child processes instead of forwarding full `process.env`
- Add git-tracked file allowlist for test script execution — untracked or injected `.sh` files are rejected
- Add timing-safe token comparison (`crypto.timingSafeEqual`) for enrollment tokens on public endpoint
- Add mutex (`withTokenLock`) to serialize token creation and consumption, preventing TOCTOU races
- Add CSR structural validation (`openssl req -verify`) before signing in both agent and admin paths
- Add CSR size limit (8192 bytes) to prevent resource exhaustion on the public enrollment endpoint
- Add enrollment token file permissions (`mode: 0o600`) and agent registry permissions (`mode: 0o640`)
- Add label re-validation in CSR signing as defense-in-depth against DN injection
- Add error message sanitization on public enrollment endpoint (5xx errors return generic message)
- Add keychain auth guard for shell commands with clear error message instead of crash

**Affected packages:**

- `@lamalibre/create-portlama` 1.0.27 → 1.0.28
- `@lamalibre/portlama-panel-server` 0.1.3 → 0.1.4
- `@lamalibre/portlama-panel-client` 0.1.2 → 0.1.3
- `@lamalibre/portlama-agent` 1.0.5 → 1.0.6
- `@lamalibre/portlama-desktop` 0.1.2 → 0.1.3
- `@lamalibre/install-portlama-admin` — → 1.0.0 (new)
- `@lamalibre/install-portlama-e2e-mcp` — → 0.1.0 (new)

### 2026-03-22

### Added

- Add plugin system with install, uninstall, enable, and disable lifecycle — plugins are `@lamalibre/`-scoped npm packages with a `portlama-plugin.json` manifest
- Add plugin server-side route mounting with two-level Fastify encapsulation — auth guard on outer scope prevents plugins from overriding access control
- Add plugin panel micro-frontend loader — plugins can ship a `panel.js` bundle rendered in the Plugins page
- Add dynamic capability registration — plugins declare capabilities in their manifest, which are merged with base capabilities for agent certificate scoping
- Add push install system for remote plugin management — admin enables a time-windowed push install session per agent, then sends install/update/uninstall commands
- Add push install policies with IP allow/deny lists, allowed plugins, and allowed actions
- Add push install session audit log with configurable retention (default 500 entries)
- Add `portlama-agent plugin` CLI commands: install, uninstall, update, list, and remote push-install polling
- Add Plugins page in the desktop app with install, uninstall, enable, disable, and push install management
- Add Plugins tab to the panel sidebar

### Changed

- Update agent certificate capabilities to support dynamic plugin-declared capabilities
- Update `GET /api/certs/agent` to return only currently valid capabilities (filtering against base + plugin set)

### Security

- Add `@lamalibre/` npm scope enforcement on all plugin install paths — server, agent, push install policies, and agent uninstall/update operations
- Add `--ignore-scripts` flag on all plugin `npm install` calls to block postinstall script execution
- Add reserved plugin name validation — names matching core API prefixes (`tunnels`, `plugins`, `health`, etc.) are rejected at install time
- Add `@lamalibre/` scope check on server module loading path as defense-in-depth against registry file tampering
- Add agent-side manifest name validation (`/^[a-z0-9-]+$/`) to prevent path traversal via malicious plugin names
- Add disabled-plugin route guard with 5-second TTL cache — disabled plugins return 503 without server restart
- Add `ScopedPackageSchema` validation on push install policy `allowedPlugins` field

- Add service discovery & marketplace UI in the desktop app — auto-detects 17 well-known local services (Ollama, ComfyUI, LM Studio, PostgreSQL, Redis, Docker containers, etc.) with one-click tunnel creation
- Add custom service definitions — users can register their own services with name, port, binary, process name, and category, persisted in `~/.portlama/services.json`
- Add Services tab in the desktop sidebar with category filtering (AI, Database, Docker, Dev, Media, Monitoring, Custom)
- Add shared `api.rs` module in the desktop app — extracted curl helpers from `commands.rs` for reuse across the Rust backend
- Add `@lamalibre/install-portlama-desktop` npx installer — downloads, caches, and installs the desktop app from GitHub Releases for macOS (arm64/x64) and Linux (x64)
- Add GitHub Actions workflow for desktop releases — manual trigger via `workflow_dispatch`, builds for macOS arm64, macOS x64, and Linux x64
- Add file type allowlist for static site uploads — only safe web assets (HTML, CSS, JS, images, fonts, media, documents, data, WASM) are accepted; server rejects disallowed extensions with 400
- Add ClamAV malware scanning via Docker in `portlama-agent deploy` — scans files before upload, aborts on infections, warns if Docker is unavailable
- Add extension allowlist check in `portlama-agent deploy` — aborts with listing if blocked files are found
- Add `sites:read` and `sites:write` agent capabilities for static site file management
- Add per-site scoping via `allowedSites` on agent certificates — agents can only see and modify files on sites explicitly assigned to them
- Add `PATCH /api/certs/agent/:label/allowed-sites` endpoint for managing agent site access
- Add site access UI in panel certificate management — assign sites to agents via checkboxes
- Add `portlama-agent sites` command to list, create, and delete static sites from the CLI
- Add `portlama-agent deploy <site> <path>` command to deploy a local directory to a static site
- Add Zod validation on file listing and upload query parameters for defense in depth
- Add remote shell access via tmux — admin can open a terminal on any agent machine through the existing WebSocket tunnel with `portlama-agent shell <label>`
- Add policy-based shell access control — named policies with IP allow/deny lists, command blocklists, inactivity timeouts, and file size limits
- Add 5-gate auth chain for shell sessions: global toggle → agent cert enabled → time window → IP check → admin cert
- Add shell session recording via `tmux pipe-pane`, stored on agent at `~/.portlama/shell-recordings/`
- Add session audit log on the panel server (`shell-sessions.json`)
- Add restricted shell wrapper (`portlama-shell.sh`) with hard-blocked patterns and configurable restricted commands
- Add file transfer between admin and agent: `portlama-agent cp <label>:/path ./local`
- Add session log viewer: `portlama-agent shell-log <label>`
- Add agent shell gateway: `portlama-agent shell-server` (background service, polls panel for shell access)
- Add Shell tab to the desktop app for managing policies, agent access, and sessions
- Add `GET /api/shell/agent-status` endpoint for agents to check their own shell access

### Changed

- Update site file endpoints (`GET/POST/DELETE /api/sites/:id/files`) to accept agent certificates with appropriate capabilities
- Update `GET /api/sites` to filter results based on agent's `allowedSites` when accessed with an agent certificate
- Update sudoers template to use `portlama:portlama` instead of installer's UID for file ownership

### Security

- Add P12 password removed from process listings — agent curl calls use temporary config file (`-K`, O_EXCL + 0600), openssl uses `PORTLAMA_P12_PASS` environment variable. Stale config files cleaned up at module load.
- Add P12 password protection — curl uses a temporary config file (O_EXCL + mode `0600`, deleted in try/finally) and openssl uses `PORTLAMA_P12_PASS` environment variable, so the password never appears in process listings. Stale config files cleaned up at module load.
- Add PEM private key cleanup after CA extraction during setup — only `ca.crt` persists, client cert/key PEM files are deleted
- Add restrictive directory permissions (`0700`) on `~/.portlama/` and `~/.portlama/.pem/`
- Add curl config file atomic creation with `O_EXCL` and `0o600` permissions in the desktop app, preventing symlink attacks and race conditions
- Add input validation for custom service definitions — binary names, process names, categories validated against strict allowlists with length and count limits
- Add registry file validation on load to reject tampered entries in the desktop app
- Add subprocess timeouts (5-10s) on `pgrep`, `lsof`, and `docker ps` commands in the desktop app to prevent hangs
- Add Mutex-based serialization for registry mutations in the desktop app to prevent concurrent write races
- Add server-side file extension allowlist enforcement — blocks uploads of executable, scripting, and unknown file types regardless of client
- Add client-side (agent) file extension allowlist — catches disallowed files early with helpful error messages before upload
- Add ClamAV malware scanning in deploy pipeline — prevents deploying infected content to static sites
- Add symlink protection in deploy command directory scanner (skips symlinks, uses `lstat` to prevent TOCTOU)
- Add `encodeURIComponent` on all dynamic URL path segments in panel client API helpers and agent CLI
- Add regex validation on `allowedSites` entries in `UpdateAllowedSitesSchema`
- Add tmux special-key allowlist in shell gateway — only permitted key names (Enter, Escape, arrows, etc.) accepted
- Add strict CIDR prefix validation (1-32) for shell policy IP lists
- Add IPv6 normalization for IP access control — strips `::ffff:` prefix from IPv4-mapped addresses
- Add Mutex-based locking on shell session audit log to prevent concurrent write races
- Add PEM private key file permissions (0o600) in agent WebSocket helpers
- Add URL encoding on all dynamic path segments in desktop app Rust API calls

**Affected packages:**

- `@lamalibre/portlama-panel-server` 0.1.0 → 0.1.3
- `@lamalibre/portlama-panel-client` 0.1.0 → 0.1.2
- `@lamalibre/create-portlama` 1.0.23 → 1.0.26
- `@lamalibre/portlama-agent` 1.0.1 → 1.0.5
- `@lamalibre/portlama-desktop` 0.1.0 → 0.1.2
- `@lamalibre/install-portlama-desktop` 0.0.2 → 0.0.3

## [1.0.0] - 2026-03-12

### Added

- Initial release
- One-command installer (`npx @lamalibre/create-portlama`)
- Management dashboard with system stats and service health
- Tunnel management: CRUD, nginx vhost generation, TLS certificates
- User management: Authelia user CRUD, TOTP enrollment
- Certificate management: listing, renewal, mTLS rotation
- Mac launchd plist generation for Chisel client
- mTLS authentication for panel access
- Service control: start/stop/restart with live log streaming
- Browser-based onboarding wizard (domain, DNS verification, stack provisioning)
- OS hardening: swap, UFW, fail2ban, SSH lockdown
