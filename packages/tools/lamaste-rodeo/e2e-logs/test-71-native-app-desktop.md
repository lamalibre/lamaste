# Lamaste E2E: 71 — Native app: a desktop client (Three-VM)

> Started at `2026-12-18 23:36:52 UTC`


## Pre-flight

✅ `23:36:52` Onboarding is complete  
✅ `23:36:53` Agent test-agent is enrolled on the host  
✅ `23:36:53` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:36:53` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:36:53` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e71app.test.lamaste.local  
✅ `23:36:53` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  
✅ `23:36:53` The visitor VM has python3 (the desktop app's loopback listener)  

## The plugin's site and a desktop client

✅ `23:37:02` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat71-server, @lamalibre/e2e-nat71-agent )  
✅ `23:37:02` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:37:03` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:37:03.876Z"})  
✅ `23:37:03` …through its own OIDC client  
✅ `23:37:04` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:37:06` User e2e71-person-637012 created  
✅ `23:37:10` Installed and approved: e2e-nat71  
✅ `23:37:13` Its web surface created on e2e71app.test.lamaste.local  
✅ `23:37:23` Hosted on test-agent ()  
✅ `23:37:23` Ready and served  
✅ `23:37:24` POST /api/native-apps: lamaste-native-e2e71desk, kind desktop, for the site  
✅ `23:37:24` …kind desktop, served, its audience the host's origin  
✅ `23:37:24` …its redirect URI on the device's loopback, without a port  
✅ `23:37:24` …no redirect path on the host, no associations  
✅ `23:37:24` …60 days idle, 365 days absolute (an unattended device)  
✅ `23:37:24` Audited: native-app.created, kind desktop  
✅ `23:37:24` A desktop client with a mobile client's redirectPaths: 400  
✅ `23:37:25` PATCH changing its kind: 400  
✅ `23:37:25` Authelia knows the desktop client (rendered, Authelia restarted)  
✅ `23:37:25` Authelia's client: redirect URI http://127.0.0.1/callback  
✅ `23:37:25` …public, PKCE required, S256 only  
✅ `23:37:25` …the host's audience, granted implicitly  
✅ `23:37:25` No apple-app-site-association on the host: a desktop client claims nothing there  
✅ `23:37:25` …no assetlinks.json  
✅ `23:37:25` …and no redirect page at /callback without a session  
✅ `23:37:25` The host publishes its Protected Resource Metadata, listing the desktop client  
✅ `23:37:25` GET https://e2e71app.test.lamaste.local/.well-known/oauth-protected-resource before any sign-in: 200  
✅ `23:37:25` …JSON  
✅ `23:37:25` …resource: the host's origin, the access token's audience  
✅ `23:37:25` …authorization_servers: the domain's sign-in  
✅ `23:37:25` …the bearer in the header; the client's scopes  
✅ `23:37:25` …lamaste_native_clients: the desktop client, its redirect URI as Authelia has it  
✅ `23:37:25` …and nothing else  

## Sign-in: the code on the app's loopback listener

✅ `23:37:26` e2e71-person-637012 entitled as viewer  
✅ `23:37:26` …an active member of the audience  
✅ `23:37:33` e2e71-person-637012 signed in to Authelia from the visitor VM (the app's system browser)  
✅ `23:37:34` Signed in on "E2E Workstation": the listener bound 127.0.0.1:40331  
✅ `23:37:34` …the code arrived on that port, at /callback, with the app's state  
✅ `23:37:34` …the registered path, the port the app chose  
✅ `23:37:34` …exchanged at https://auth.test.lamaste.local/api/oidc/token: a refresh token  
✅ `23:37:34` …a JWT access token issued to lamaste-native-e2e71desk, for e2e71-person-637012  
✅ `23:37:34` …its audience the host  
✅ `23:37:34` GET /api/native-apps/lamaste-native-e2e71desk/grants: the grant of "E2E Workstation", live  
✅ `23:37:35` A second authorization: a code for port 50323  
✅ `23:37:35` …exchanged naming port 65000: 400 invalid_grant  

## Bearer calls: the same user caller

✅ `23:37:35` GET /api/e2e-nat71/app/echo with the desktop app's bearer: 200  
✅ `23:37:35` …the agent half's caller: the user, the directory's id, the roles — as for a phone or a browser  
✅ `23:37:35` …no Authorization, no Cookie reached it  

## Rotation, a spent token reused, a grant revoked from the panel

✅ `23:37:35` Refreshed: 200  
✅ `23:37:35` …a new refresh token  
✅ `23:37:35` …the new access token reaches the plugin  
ℹ️ `23:37:35` Waiting out the grace window of the token just spent (30 s)...  
✅ `23:38:08` The spent token after its window: 400 invalid_grant  
✅ `23:38:08` …the grant ended: reuse  
✅ `23:38:08` Its live access token is refused at once: 401 invalid_token  
✅ `23:38:08` …its WWW-Authenticate names the host's metadata (RFC 9728 §5.1)  
✅ `23:38:08` Audited once: native-app.grant.reuse-detected  
✅ `23:38:09` Signed in again on "E2E Till"  
✅ `23:38:09` …its access token reaches the plugin  
✅ `23:38:10` DELETE /api/native-apps/lamaste-native-e2e71desk/grants/<id>: one grant ended  
✅ `23:38:10` …revoked_by_admin  
✅ `23:38:10` …its access token refused at once  
✅ `23:38:10` …its refresh token refused  

## A mobile client beside the desktop client on the same host

✅ `23:38:11` POST /api/native-apps: lamaste-native-e2e71mobile (no kind: mobile) on the same host  
✅ `23:38:11` …kind mobile, its redirect URI on the host  
✅ `23:38:11` A second desktop client on the host: 409 host_has_client  
✅ `23:38:11` …the refusal names the kind  
✅ `23:38:11` Authelia knows the mobile client too  
✅ `23:38:13` e2e71-person-637012 signs in to Authelia again (it restarted)  
✅ `23:38:13` The mobile client's apple-app-site-association is served now  
✅ `23:38:13` …claiming its redirect path alone — nothing of the desktop client's  
✅ `23:38:13` The host's metadata lists both clients, mobile first  
✅ `23:38:13` …the mobile client with its redirect URI on the host  
✅ `23:38:14` A phone signs in with the mobile client  
✅ `23:38:14` …its token reaches the plugin as the same user  
✅ `23:38:15` The desktop client still signs in beside it  
✅ `23:38:15` …and its token reaches the plugin  
✅ `23:38:15` The desktop client's live grants: "E2E Kiosk" alone  
✅ `23:38:15` The mobile client's: "E2E Phone" alone — grants are the client's  

## Redirects the client does not hold are refused at authorization

✅ `23:38:16` An unregistered loopback path: no code delivered  
✅ `23:38:16` http://localhost: no code delivered (127.0.0.1 only)  
✅ `23:38:16` http://[::1]: no code delivered  
✅ `23:38:16` The path on the host (a mobile client's form): no code delivered  

## Discovery follows the served clients

✅ `23:38:17` PATCH lamaste-native-e2e71desk {enabled: false}  
✅ `23:38:17` …the host's metadata lists the mobile client alone  
✅ `23:38:18` PATCH lamaste-native-e2e71mobile {enabled: false}  
✅ `23:38:18` …no served client left: the host serves no metadata  
✅ `23:38:18` The desktop app's token on the host now: 401 invalid_token  
✅ `23:38:18` …its WWW-Authenticate names no metadata  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `94` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `94` |

ℹ️ `23:38:18` Cleaning up test resources...  
