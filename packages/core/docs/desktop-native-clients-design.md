# Desktop Native Clients — Design Document

> **Status:** as planned, 2026-11-17 (founder's go-ahead to plan it for 4.15.0). Implemented the same day on Lamaste
> `feat/desktop-native-clients` (waves 1–4) — [As implemented](#as-implemented-2026-11-17), which amends the sections
> below where the code differs; reference [Native Apps](04-api-reference/native-apps.md#desktop-apps). Proven on fresh
> VMs — [Rodeo](#rodeo-2026-11-18-and-2026-12-02).
> **Release:** 4.15.0 (2026-11-18), with the agent half's key directory.
> **Builds on:** `native-apps-design.md` (native clients, the token broker, grants, the bearer path, sign-in events)
> and its reference [Native Apps](04-api-reference/native-apps.md). Everything there holds unless this document says otherwise.

## Goal

A desktop application — Windows first, macOS and Linux alike — signs a person in through the
relay's identity and calls the `/api/<route>/app/*` user-surface APIs of agent-hosted app plugins
with a bearer token, exactly as a 4.14 mobile native client does. It has the same grants, rotation,
reuse detection, standing checks, revocation per device and sign-in events. The agent half cannot
tell a desktop caller from a mobile one or a browser: it receives the same signed `user` caller.

What a desktop app cannot do is what mobile clients rely on: claim an HTTPS redirect on the
application host through iOS Universal Links or Android App Links. So a desktop client differs
from a mobile one in **one** thing — where the authorization response is delivered — and in
everything that follows from it (no association files, no redirect page on the host).

Typical use: an unattended workstation (a point of sale, a kiosk) signed in once by a dedicated
account, which may stay offline for hours or days and must keep its own data and outbox meanwhile.
Nothing in the plugin's manifest changes.

## What Authelia 4.39.28 does — verified 2026-11-17

Checked against `authelia/authelia:4.39.28` in Docker, with the client this design renders (public,
`token_endpoint_auth_method: none`, PKCE `S256` required, `openid offline_access profile`, RS256 JWT
access tokens, `requested_audience_mode: implicit`, its own lifespan and claims policy, explicit
consent), registered with `redirect_uris: [http://127.0.0.1/callback, com.example.desk:/callback]`.
A script signed in through `/api/firstfactor`, then drove `/api/oidc/authorization`,
`/api/oidc/consent` and `/api/oidc/token` with `X-Forwarded-Proto/Host`.

| Fact                                                                                                                                                                                                                                                                | Consequence                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| The configuration is accepted: a public client may register an `http://127.0.0.1/<path>` redirect and a private-use scheme redirect.                                                                                                                                | No Authelia change, no template change.                        |
| `http://127.0.0.1:54321/callback` and `http://127.0.0.1:61000/callback` against the registration `http://127.0.0.1/callback`: the code is delivered **to the port asked for**. Authelia compares a loopback IP literal's redirect without its port (RFC 8252 §7.3). | The app picks any free port. Register the URI without a port.  |
| The path is compared exactly: `http://127.0.0.1:54321/other` is refused.                                                                                                                                                                                            | Lamaste registers exact paths.                                 |
| `http://localhost:54321/callback`, `http://[::1]:54321/callback` and `https://127.0.0.1:54321/callback` are refused against the `127.0.0.1` registration.                                                                                                           | One form: `http://127.0.0.1`.                                  |
| The token exchange must name the redirect URI of the authorization request, port included: another port is `400 invalid_grant`.                                                                                                                                     | Standard; the app keeps the URI it used.                       |
| A refused redirect is never redirected to: Authelia shows its error on `auth.<domain>`.                                                                                                                                                                             | A wrong registration cannot leak a code.                       |
| The exchange returns a refresh token; a refresh succeeds; the access token carries `aud: ["https://<host>"]` and `preferred_username`.                                                                                                                              | The broker, the bearer path and the allow-list work unchanged. |
| The private-use scheme `com.example.desk:/callback` works the same way (code, exchange, refresh); an unregistered path under that scheme is refused.                                                                                                                | Possible, but not adopted (D2).                                |

## Design

### D1. A kind of native client

`native_clients` gains `kind TEXT NOT NULL DEFAULT 'mobile' CHECK (kind IN ('mobile','desktop'))`
(migration `0025_native_client_kinds.sql`; every existing client is `mobile`). The unique key moves
from `(host_kind, host_id)` to `(host_kind, host_id, kind)`. A host has **at most one client of each
kind**: a mobile app and a desktop app of one application each get their own client id, consent
name, redirects and lifetimes. They share the host's one audience, so an access token of either
serves every plugin on the host, as today.

Everything keyed by client is unchanged and covers both kinds: the id form `lamaste-native-<slug>`,
the broker (`routes/native-oauth.js` finds a native client by id, of any kind), grants and
standing (`lib/native-grants.js`), the bearer path (Gatekeeper admits a token whose `client_id` is a
served native client of the host, of any kind; the panel's allow-list), revocation (every event in
`native-apps-design.md` D4), sign-in events, the Authelia authorization policy
`lamaste_client_<id>`, the host's native guard (`nativeGuardOf`: a host with a client of either kind
clears `Authorization` and hides `WWW-Authenticate` toward every backend, and cannot be made public).

### D2. The redirect: loopback only

A desktop client registers **1–4 loopback paths**. Each is rendered as the redirect URI
`http://127.0.0.1<path>`, with no port (verified above). The path rule is the mobile redirect-path rule
(`isNativeRedirectPath`: `^/[A-Za-z0-9._~-]+(/[A-Za-z0-9._~-]+)*$`, ≤ 128, no dot segments). The
`/api/` and `/.well-known/` exclusions do not apply: the path is on the device, not on the host.

**Why loopback and not a private-use scheme.**

- On Windows, macOS and Linux any installed program can register any scheme. The OS neither
  verifies nor arbitrates a claim, so the scheme names nothing about the app (RFC 8252 §8.6).
- Registering a scheme needs installer work per OS. A loopback listener needs none. It is the form
  RFC 8252 §7.3 recommends for desktop apps, and Tauri apps do it with the standard library.
- PKCE `S256`, required, makes an intercepted code useless either way. Loopback adds that only a
  process already running on the device, listening on that very port, could receive the code at all.

The scheme form works with Authelia (verified) and stays a later option, should a platform need
it. It is not built in 4.15.0.

**Not adopted:** `localhost` (it may resolve elsewhere, and is refused against the IP registration
anyway), `[::1]` (one form is enough; IPv4 loopback exists on every supported OS), `https` loopback
(no certificate to present).

### D3. What a desktop client does not have

- **No association files** (`apple-app-site-association`, `assetlinks.json`): `associations` is
  refused for `kind: desktop`.
- **No redirect page on the host**: the host's vhost gains no location for a desktop client.
  `native-files.js` writes nothing for it. With only a desktop client, the host serves no
  `/.well-known/` files and no redirect paths.
- Nothing else in nginx changes. The native guard (D1) already applies to a host with any native
  client.

> **Revised (native-client discovery, `native-client-discovery-design.md`).** "Writes nothing for it"
> now reads "writes only the discovery document": a host with a served desktop client serves
> `/.well-known/oauth-protected-resource` (RFC 9728 — its resource, its domain's sign-in, its
> served clients of both kinds), written by `lib/native-files.js` as `oauth-protected-resource.json`
> and located before authorization like the association files. Still no association file, no
> redirect page and no redirect-path location for a desktop client. A refused bearer on the host
> names the document in `WWW-Authenticate` (`resource_metadata`). Hosts without a served native
> client render byte for byte as before.

### D4. Lifetimes for unattended devices

Unchanged rules, unchanged bounds: access token 5–15 minutes, idle and absolute 1–365 days, idle ≤
absolute, defaults 30 / 90. A device offline for longer than `idleDays` has its next refresh refused
(`idle_expired`) and must sign in again. An unattended device's administrator sets `idleDays` above
the longest outage expected and `absoluteDays` to how often a fresh sign-in is acceptable (up to a
year). The broker's clock decides first, Authelia's refresh lifespan (= `idleDays`) second, as for
mobile clients.

Each sign-in asks for consent (Authelia does for `offline_access`, verified 2026-11-10). That is once
per device sign-in, not per refresh.

### D5. API, CLI, panel, AdminClient

- **API.** `POST /api/native-apps` takes `kind` (`mobile` default, so 4.14 callers are unchanged).
  A mobile client takes `redirectPaths` and `associations`, as now. A desktop client takes
  `loopbackPaths` and refuses `redirectPaths` and `associations`. `PATCH` cannot change `kind`
  (delete and create). `GET` answers `kind` and, for desktop, `loopbackPaths` and the rendered
  `redirectUris`. A second client of the same kind on a host is `409 host_has_client`, the code a
  second mobile client already got (the message names the kind). Audit entries gain `kind`.
- **Core.** `NativeClientCreateSchema` becomes a discriminated union on `kind`. Core gains
  `NATIVE_CLIENT_KINDS` and `nativeLoopbackRedirectUris`. `AutheliaNativeClient` gains `kind` and
  `loopbackPaths`, and `renderNativeClient` renders the loopback URIs for desktop. `native-apps.md`
  documents both kinds. All of it is browser-safe in `./native-apps`.
- **CLI.** `lamaste-server native-apps create … --kind desktop --loopback-path /callback`.
  `list` shows the kind; `update --loopback-path`.
- **Panel.** On the Native Apps page, the create dialog chooses Mobile or Desktop. Desktop shows
  loopback paths and the resulting redirect URI, and no associations. The list shows the kind. Grants,
  devices and revocation are unchanged.
- **AdminClient and desktop.** `NativeApp` gains `kind`, `loopbackPaths`, `redirectUris`; the
  create and update bodies gain the same fields. The Rust `admin_*` commands pass them through.

### D6. What the app must do (published in `native-apps.md`)

1. Discover the issuer: `https://auth.<domain>/.well-known/openid-configuration`.
2. Bind a TCP listener on **`127.0.0.1`** only, on port 0 (any free port), before opening the
   browser. Never bind `0.0.0.0`.
3. Open the **system browser**, never an embedded webview (RFC 8252 §8.12), with
   `response_type=code`, `client_id`, `redirect_uri=http://127.0.0.1:<port><registered path>`,
   `scope=openid offline_access profile`, a fresh `state`, and PKCE `code_challenge` (S256).
4. Accept one request on the listener. Check `state`, answer a small page saying the window can be
   closed, close the listener.
5. Exchange the code at the token endpoint with the **same** `redirect_uri` and the `code_verifier`.
   Optionally send `device_name` (≤ 64 printable characters).
6. Keep the refresh token in the OS credential store (Windows Credential Manager, macOS Keychain,
   libsecret), never in a file. Keep the access token in memory.
7. Refresh **one at a time**, always with the latest refresh token. Within 30 seconds of a rotation a
   second refresh with the spent token gets the first's answer again (the broker's grace window);
   after that it is reuse, and ends the grant.
8. On `invalid_grant` at the code exchange or a refresh, read `lamaste_error`. With
   `"not_permitted"` the person may not use this app: say so, and do not start a sign-in again
   automatically (reference, "The person refused"). Without it, sign in again: the code was bad or
   spent, the grant's idle or absolute lifetime ended, it was reused, ended by an administrator
   (`revoked_by_admin`; a new sign-in succeeds) or by Authelia's refusal (`issuer_refused`), or the
   client was disabled. A grant already ended for the person's standing (by the minute tick, an
   offboarding or an administrator's change to their standing) answers the next refresh with a
   plain `invalid_grant`, and the sign-in that follows stops at one of three places. A disabled or
   removed person: at Authelia's sign-in page. A person no longer a member of the domain, or an
   external member without the host's grant: at the client's authorization policy
   (`lamaste_client_<id>`, deny by default), which sends `error=access_denied` to the redirect URI
   and no code. A member with no role, or without a restricted host's grant, and a person whose
   username a pending cleanup still names (`cleanup_pending`): at the code exchange, with
   `not_permitted`. A person created under a deleted user's username holds none of the groups
   Lamaste owns until the next rendering: the policy refuses them until then, and while the cleanup
   is pending the exchange refuses them after it. The policy reads the domain groups in Authelia's
   users file, which Authelia reloads about a second after Lamaste writes it (longer while a failed
   rendering waits to be retried: 5 s after a grant or group change, otherwise the minute tick), so
   a sign-in in that window reaches the exchange and meets `not_permitted` instead. In every case the app does not start a sign-in again by itself, after `access_denied`
   either, so no loop forms.
9. Sign out by calling the revocation endpoint with the refresh token.
10. Call `https://<host>/api/<route>/app/*` with `Authorization: Bearer <access token>`.

### D7. Security notes

- **The code on the loopback** reaches whatever process listens on that port of the device. PKCE
  makes it useless to anyone without the verifier, and the app holds the verifier only in memory.
  `state` binds the response to the request. Binding `127.0.0.1` keeps the listener off the network.
- **A desktop device is less contained than a phone.** Another program running as the same OS user
  can read the user's credential store. This is the device's trust boundary, not the relay's.
  Revocation per device (panel, CLI) is the answer to a lost or compromised workstation, and the
  dedicated account of an unattended device should hold only the role it needs in the plugin.
- **No new path on the relay.** A desktop client adds no location, no file and no public endpoint.
  It is one more `clients[]` entry and its policy, rendered under the domain rendering lock like
  every other client.

## Proof (as planned; results under [Rodeo](#rodeo-2026-11-18-and-2026-12-02))

- **Unit**
  - Core: the schema per kind, the rendered client (loopback URIs, no port, no associations), a
    mobile client rendered byte for byte as in 4.14.
  - serverd: the migration on a 4.14 database (every client `mobile`), one client of each kind on a
    host, a second of the same kind `409`, `kind` immutable, no files written for a desktop client,
    the broker and the bearer path for a desktop client's tokens.
- **Rodeo, three-VM spec 71** (new): a desktop client on a plugin's site. A script on the visitor
  VM plays the app: it binds a loopback listener, signs in through the portal, receives the code on
  its port, exchanges and refreshes, and calls `/app/*` with the bearer token. The spec checks that
  the agent half sees the same `user` caller, that a reused refresh token ends the grant and that
  revocation from the panel ends it. It also checks that the host serves no association files or
  redirect page, and that a mobile client on the same host keeps working beside it.
- **Regressions**: three-VM 63–65 (mobile native apps) and single-VM 40, unchanged.

## Waves

1. Core: kinds, schemas, rendering, browser-safe constants; `native-apps.md`.
2. serverd: migration `0025`, `lib/native-apps.js` per kind, the API, audit, files only for mobile.
3. CLI, panel, AdminClient, desktop commands.
4. Spec 71; rodeo on fresh VMs with the 4.15.0 candidate.

## As implemented (2026-11-17)

Lamaste `feat/desktop-native-clients`: the plan `1909fb1b`, wave 1 core `11b59b71`, wave 2 serverd `ee9f37f3`,
wave 3 CLI and panel `dfbd6567`, wave 4 spec 71 `40791b4e` (its reading fixed in `f262d679`); merged into
`release/4.15.0` (`d5d898e5`) and released in 4.15.0. Where the code differs from the plan above:

- **The refusal code (D5).** A second client of the same kind on a host is `409 host_has_client` — the code 4.14 gave
  a second mobile client — with the message `This host has a <kind> native client already`. A slug whose id exists is
  `409 client_exists`. Neither code is new; the plan's `native_client_exists` never existed.
- **Core names.** `NATIVE_CLIENT_KINDS` and `isNativeClientKind`; `isNativeLoopbackPath` (the redirect-path rule
  without the host's exclusions — `isNativeRedirectPath` is now that rule plus the `/api`, `/.well-known`, `/internal`
  exclusions); `NATIVE_LOOPBACK_PATHS_MAX` (4) and `NATIVE_LOOPBACK_HOST` (`127.0.0.1`);
  `nativeLoopbackRedirectUris`; `nativeClientUpdateKindError`; `nativeClientsOfHost` (every served client of a host,
  at most one of each kind) in place of `nativeClientOfHost`. `verifyNativeAccessToken` takes the host's client ids,
  so Gatekeeper admits a token of either of the host's clients. The browser-safe `./native-apps` subpath carries all
  of it.
- **Schemas (D5).** `NativeClientCreateSchema` adds `kind: "mobile"` to a body that names none, then is a
  discriminated union on `kind` of two strict objects: a desktop body naming `redirectPaths` or `associations` (or a
  mobile one naming `loopbackPaths`) is refused as an unknown key, `400 invalid_request`. `NativeClientUpdateSchema` is
  one strict object for both kinds (`kind` is an unknown key, so it cannot change); a setting of the other kind is
  refused by `nativeClientUpdateKindError` (`A desktop client has no redirectPaths or associations`), also
  `400 invalid_request`.
- **The view (D5).** Every client's view carries `kind`, `redirectPaths`, `loopbackPaths`, `associations` and
  `redirectUris`; the other kind's settings are empty (`[]`, `{}`). A desktop client's `redirectUris` are its
  loopback URIs whatever the state of its host.
- **Migration `0025`.** SQLite cannot drop a table constraint in place, so `native_clients` is rebuilt with its rows:
  `kind` (every existing client `mobile`), `loopback_paths_json` (`'[]'` for mobile; `redirect_paths_json` is `'[]'`
  for desktop), unique `(host_kind, host_id, kind)`.
- **Gatekeeper's projection.** Each entry carries `kind` (`mobile` when absent, as a projection written before kinds
  reads); an entry is used only while it is the one client of its kind on its host and its id is listed once.
- **Host moves.** A plugin's surface moving from its tunnel to its own site (`moveNativeClientHost`) takes every
  client of the host, both kinds, in one statement, with one `native-app.host.moved` audit each.
- **Files (D3).** `native-files.js` writes association files, redirect pages and their vhost locations for served
  mobile clients only; `nativeGuardOf` applies the native guard to a host with a client of either kind, served or not.
- **Audit.** `native-app.created`, `native-app.updated`, `native-app.enabled`, `native-app.disabled` and
  `native-app.deleted` carry `kind`.
- **CLI (D5).** `create` takes `--kind mobile|desktop` (default `mobile`) and `--loopback-path` (repeatable, or a comma
  list); a setting of the other kind is refused before anything is sent (`nativeKindMismatch`, also on `update`,
  against the client's kind as listed). `list` and `show` print the kind and a desktop client's loopback URIs.
- **Panel (D5).** The create dialog offers, for each kind, only the hosts with no client of that kind; a desktop
  client's paths show the redirect URIs they make (`loopbackRedirectPreview`).
- **AdminClient and desktop (D5).** `NativeClientView` gains `kind` and `loopbackPaths` (`redirectUris` was there
  since 4.14); the create request types are split by kind. The web and desktop clients already pass bodies and views
  through unchanged, so neither they nor the Rust `admin_*` commands changed.
- **Tests.** Core `native-apps.test.js` (schemas by kind, loopback URIs, a mobile client rendered byte for byte as
  in 4.14, the projection); serverd `native-client-kinds-migration.test.js` (0025 on a 4.14 database),
  `native-apps.test.js` (a desktop client beside the mobile one: rendering, projection, refusals, kind immutable,
  audit, sign-in, refresh and reuse through the broker, a desktop-only host with no files and the guard) and
  `user-surface-panel.test.js` (the bearer path with both clients); Gatekeeper `authz-native-bearer.test.js`; CLI and
  panel `native-apps.test.js`.
- **Spec 71 (Proof).** Beyond the plan, it also checks redirects the client does not hold — another path,
  `localhost`, `[::1]`, the host's own form of the path — refused at authorization with no code delivered.

### Rodeo (2026-11-18 and 2026-12-02)

- **4.15.0 candidate, fresh VMs, 2026-11-18** (development Feria only; three-VM run `local-run-dc97b067`): spec 71
  73 of 77 — four assertions of its own reading failed (Authelia's refusal page carries `error_status_code`, which the
  spec took for a delivered `code`; fixed in `f262d679` to read the `code` parameter) — then 77 of 77 on its rerun
  (`local-run-089b4cb0`). Regressions in the same run: 63 117/117, 64 70/70, 65 52/52; single-VM 40 77/77.
- **4.16.0 candidate, fresh VMs, 2026-12-02** (three-VM campaign `local-run-51ffdcb2`): spec 71 77 of 77; 63 117/117,
  64 70/70, 65 52/52; single-VM 40 77/77.
