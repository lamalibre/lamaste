# Native-Client Discovery — Design Document

> **Status:** proposed and agreed 2026-12-17; implemented the same day. Reference:
> [Native Apps — Discovery](04-api-reference/native-apps.md#discovery-protected-resource-metadata). Revises D3 of
> `desktop-native-clients-design.md`. Three-VM spec 71 covers it (written, not yet run on rodeo).

The question, from native-client use: should an application host publish the native client ids it serves, so a
desktop app can be set up from the host's address alone and can check its client id before opening the browser?

## Recommendation

Yes: publish **OAuth 2.0 Protected Resource Metadata (RFC 9728)** on every application host with a served native
client, at `https://<host>/.well-known/oauth-protected-resource`, with the host's served native clients in one
Lamaste extension member. Always on, no per-client switch (reasons under _Privacy_). Also point at it from the
bearer path's `401` (`WWW-Authenticate: … resource_metadata="…"`, RFC 9728 §5.1).

## What is exposed

```json
{
  "resource": "https://<fqdn>",
  "authorization_servers": ["https://auth.<domain>"],
  "bearer_methods_supported": ["header"],
  "scopes_supported": ["openid", "offline_access", "profile"],
  "lamaste_native_clients": [
    {
      "client_id": "lamaste-native-<slug>",
      "kind": "mobile",
      "redirect_uris": ["https://<fqdn>/app/callback"]
    },
    {
      "client_id": "lamaste-native-<slug2>",
      "kind": "desktop",
      "redirect_uris": ["http://127.0.0.1/callback"]
    }
  ]
}
```

- `resource` is the host's origin, which is already the access token's audience (`https://<fqdn>`). Fetched from
  the host's address, it is exactly the identifier the well-known URL was built from (RFC 9728 §3.3). Found through
  a `401`'s `resource_metadata`, §3.3 says it MUST be "identical to the URL that the client used to make the
  request" — a URL under `/api/<route>/app/`, which it is not. Trade-off, taken on purpose: the protected resource
  is the whole host, so a Lamaste-aware app compares `resource` with the **origin** of the URL it requested; a
  strict generic client may reject the document reached from a `401` and should start from the host's address.
  Publishing one document per route instead would multiply documents without telling an app anything more.
- `authorization_servers` is the host's domain's sign-in (the issuer whose `/.well-known/openid-configuration`
  the app reads next). One entry: a host belongs to one domain.
- `lamaste_native_clients`: only **served** clients (enabled, host present/enabled/not public, active domain) —
  at most one per kind (mobile first, in `NATIVE_CLIENT_KINDS` order), so ≤ 2 entries. Per client: id, kind, and the redirect URIs exactly as rendered for
  Authelia (desktop: `http://127.0.0.1<path>`, no port). Nothing else: no lifetimes, associations, grants, people,
  routes or plugins.
- No served native client → no document: the location is not in the host's vhost, so the request meets the
  host's usual authorization, as a path of the association files does today.

## How an app uses it

1. The person types the host's address. The app fetches the document, checks `resource`.
2. It picks the client of its own kind, or — configured with an id — checks the id is listed. Not listed: "this
   app is not set up for this host (or is switched off)", before any browser opens.
3. It reads `authorization_servers[0]` + `/.well-known/openid-configuration` and signs in as documented today.
4. A `401` from the host carries `resource_metadata`, so an app holding only a stale token finds its way back.

## To whom, privacy and enumeration

Served to anyone, before authorization, as the association files are (it must be: the app needs it before the
person has signed in).

- **Client ids of public clients are not secrets** (RFC 6749 §2.2, RFC 8252 §8.4/8.5). Each one is already in
  every authorization URL the browser shows and in every copy of the app. Knowing it lets someone _start_ a
  sign-in, which still needs the person's password and second factor, Authelia's policy, consent, and the
  broker's standing check.
- **What is new to an anonymous visitor:** that the host has a native client, of which kind, and its redirect
  paths. A mobile client's bundle ids and redirect paths are already public in `apple-app-site-association` /
  `assetlinks.json`; host names are public in certificate transparency logs. The only new fact is a desktop
  client's existence and loopback path — low value.
- **No enumeration beyond the host asked:** the document names that host's clients only. Nothing on `auth.<domain>`
  lists clients or hosts; finding hosts stays as hard as it is today.
- **Switching a client off shows**: an unserved client disappears from the document. That is the point (the app
  can tell), and it reveals only what a failed sign-in would.
- **Why no per-client opt-out:** it would cost a migration, panel and CLI surface to hide something that is not
  secret and that every install of the app already carries. If an operator wants a host to show nothing, the
  host has no native client.

## Prior art and alternatives

- **RFC 9728** (Protected Resource Metadata, 2025) — the standard way for a resource server to name its
  authorization servers and bearer methods; extension members are allowed (§2, registry §8.1 for registered
  names; an unregistered one is vendor-prefixed). Also what MCP uses for discovery.
- **RFC 8414 / OIDC Discovery** at `auth.<domain>` — rejected for the client list: it describes the
  authorization server, Authelia owns it, and listing clients there would list **every** host's clients on the
  domain — the relay-wide enumeration this design avoids.
- **OAuth Client ID Metadata Document** (IETF draft) — the inverse direction (a client publishes its own metadata
  at a URL that is its id); not applicable, Lamaste registers the clients.
- **Dynamic Client Registration (RFC 7591)** — rejected: clients are an administrator's decision, one per kind per
  host.

## As implemented

- Core `native-apps.ts` (also `./native-apps`): `renderProtectedResourceMetadata({ fqdn, domain, clients })` — the five
  members in a fixed order, mobile first, `null` without a client; it refuses a host not strictly under its domain,
  a client id not `lamaste-native-*`, two clients of one kind, or a bad path. `PROTECTED_RESOURCE_METADATA_PATH`,
  `PROTECTED_RESOURCE_NATIVE_CLIENTS_MEMBER`, `PROTECTED_RESOURCE_BEARER_METHODS`, `protectedResourceMetadataUrl`.
  `nativeClientRedirectUris(client)` is now the one redirect-URI rule by kind (it replaced the copies in
  `server/authelia.ts` and serverd).
- serverd `lib/native-files.js`: `oauth-protected-resource.json` for every host with a served client of either kind
  (a desktop-only host gets that file alone); same modes, rename-on-change and removal; re-rendered on the
  association files' triggers (client changes and host moves, and the minute tick, which covers domain and host
  changes). Two served clients of one kind on one hostname: that kind is left out, as in Gatekeeper's projection.
- `lib/nginx.js` `nativeAppLocations`: `location = /.well-known/oauth-protected-resource` in the association files'
  shape; the bearer `401`'s `WWW-Authenticate` gains `resource_metadata` only on hosts with a served client
  (`bearerChallenge`, the hostname checked literal before it is written inside single quotes). Hosts without one
  render byte for byte as before — `nginx-vhosts.test.js` pins five such renderings by SHA-256.
- A host whose clients the pure renderers refuse (`clientFilesOf`) is logged and left without files, so its vhost
  has no locations and its `401` no `resource_metadata`. The redirect page is rendered first, once per domain from
  the state database (its brand and language), outside that check, so a failing read throws and every host keeps
  its last good files.
- **A vhost names only files on disk.** Each host's directory also holds `native-host.json` (never served): what
  the last successful sync wrote — the clients it was written for, the shared files (the discovery document) and
  the mobile client's own files and redirect paths — written after the files and before stale ones are removed;
  temporary files a crash left are removed and the directory is fsynced; one sync runs at a time. `nativeHostOf`
  names a file only when the record lists it and it is on disk at render time, and only while the client it was
  written for is still registered on the host (enabled or not): the discovery document while any of the record's
  clients is, the mobile client's files while that client is. A deleted client's files are never named, nor a
  host's deleted and made again under the same name; a disabled client keeps its last files until a sync. It
  never reads the clients' settings, so every render — a client change, the minute tick, the start-up reconcile
  (which runs before the first sync), a web surface's move, an unrelated site or tunnel edit — names only files
  that exist. A directory written before the record names the files on disk while the host has a client and
  takes its redirect paths from the clients, still only while `redirect.html` exists.
- **The guard never waits.** The backend guard (`Authorization` cleared, `WWW-Authenticate` hidden) follows the
  clients alone (`nativeGuardOf`). A tunnel host's client is not served — `reason: host_guard_pending`, so neither
  Authelia nor Gatekeeper's projection nor the broker admits it, and the panel and CLI say why — while the tunnel's
  installed vhost lacks the guard, linked or not (a link can come back without a rewrite); a tunnel without a
  vhost passes nothing (`readHostState` → `unguardedTunnelHosts`, read from disk, `hasNativeBackendGuard`; a vhost
  that cannot be read counts as unguarded, logged). It holds across a restart, a crash between the client's row
  and its first rewrite, and a rewrite or start-up reconcile nginx refused; Authelia is rendered again right after
  the start-up tunnel reconcile. A plugin-owned site needs no guard (it proxies only to the panel,
  `Authorization` cleared). A client change rewrites its host's vhost first, then renders Authelia, syncs the files
  and rewrites every host whose files changed. A rewrite counts only when it took effect — one nginx refused, or a
  tunnel's the reconcile left as it was, throws; a site's goes through `reconcileWebSurfaceVhost` — and one not
  done is kept pending (by host; the hosts of changed files by name, resolved at the next flush) and retried on
  every minute tick, whatever its sync's outcome (`flushPendingNativeVhosts`); the tick also holds every tunnel
  host whose clients wait for its guard, so the retry outlives a restart. When the minute's retry
  fails, the administrators are told (once a day per host, again after a rewrite took effect). While a client
  waits, its grants stay (a refresh answers unavailable) and its access tokens are forgotten — at every rendering
  of Authelia, at every minute tick before its rewrite (one that installs the guard leaves the rendering after it
  nothing to find), and on the bearer path; planning forgets nothing — so a token the backend may have seen is
  unknown when replayed. A projection that cannot be parsed — read as Gatekeeper reads it (core `parseNativeAppsProjection`) — counts as
  empty and is written anew. So does a projection another version wrote, after a downgrade: until the full write after
  Authelia's rendering, the narrowed write admits no client (fail closed), and if that rendering fails no native
  client signs anyone in until the next one succeeds. The tokens of waiting clients are forgotten before either
  write, so a failed write skips nothing. Gatekeeper's
  projection is narrowed before Authelia is rendered and completed after it: a client Authelia stops serving
  leaves it even when that rendering fails. After any tunnel's rewrite Authelia is rendered again: one that
  took effect admits its clients at once; one nginx refused corrects a rendering that read the vhost between its
  write and its restore. Two windows of milliseconds remain: that one, and the moment between a guarded write and
  nginx's reload. Each hold has a generation, and a rewrite releases only the hold it started with. A web surface's
  move holds the tunnel and sites locks every rewrite takes: it renders the site's vhost with the host's native
  files itself, rewrites nothing else, and leaves the site and any host whose files changed to the tick.
  `lamaste-priv`
  needed no change; its tests cover the location and the header.
