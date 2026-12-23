# Lamaste E2E: 71 — Native app: a desktop client (Three-VM)

> Started at `2026-12-19 10:15:11 UTC`


## Pre-flight

✅ `10:15:11` Onboarding is complete  
✅ `10:15:11` Agent test-agent is enrolled on the host  
✅ `10:15:12` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:15:12` The agent VM's lamaste-agent has the apphost command  
ℹ️ `10:15:12` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e71app.test.lamaste.local  
✅ `10:15:12` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  
✅ `10:15:13` The visitor VM has python3 (the desktop app's loopback listener)  

## The plugin's site and a desktop client

✅ `10:15:23` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat71-server, @lamalibre/e2e-nat71-agent )  
✅ `10:15:23` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:15:24` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:15:24.672Z"})  
✅ `10:15:24` …through its own OIDC client  
✅ `10:15:25` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:15:27` User e2e71-person-675311 created  
✅ `10:15:32` Installed and approved: e2e-nat71  
✅ `10:15:35` Its web surface created on e2e71app.test.lamaste.local  
✅ `10:15:45` Hosted on test-agent ()  
✅ `10:15:46` Ready and served  
✅ `10:15:47` POST /api/native-apps: lamaste-native-e2e71desk, kind desktop, for the site  
✅ `10:15:47` …kind desktop, served, its audience the host's origin  
✅ `10:15:47` …its redirect URI on the device's loopback, without a port  
✅ `10:15:47` …no redirect path on the host, no associations  
✅ `10:15:47` …60 days idle, 365 days absolute (an unattended device)  
✅ `10:15:47` Audited: native-app.created, kind desktop  
✅ `10:15:47` A desktop client with a mobile client's redirectPaths: 400  
✅ `10:15:47` PATCH changing its kind: 400  
✅ `10:15:47` Authelia knows the desktop client (rendered, Authelia restarted)  
✅ `10:15:47` Authelia's client: redirect URI http://127.0.0.1/callback  
✅ `10:15:47` …public, PKCE required, S256 only  
✅ `10:15:47` …the host's audience, granted implicitly  
✅ `10:15:48` No apple-app-site-association on the host: a desktop client claims nothing there  
✅ `10:15:48` …no assetlinks.json  
✅ `10:15:48` …and no redirect page at /callback without a session  
✅ `10:15:48` The host publishes its Protected Resource Metadata, listing the desktop client  
✅ `10:15:48` GET https://e2e71app.test.lamaste.local/.well-known/oauth-protected-resource before any sign-in: 200  
✅ `10:15:48` …JSON  
✅ `10:15:48` …resource: the host's origin, the access token's audience  
✅ `10:15:48` …authorization_servers: the domain's sign-in  
✅ `10:15:48` …the bearer in the header; the client's scopes  
✅ `10:15:48` …lamaste_native_clients: the desktop client, its redirect URI as Authelia has it  
✅ `10:15:48` …and nothing else  

## Sign-in: the code on the app's loopback listener

✅ `10:15:48` e2e71-person-675311 entitled as viewer  
✅ `10:15:49` …an active member of the audience  
✅ `10:16:03` e2e71-person-675311 signed in to Authelia from the visitor VM (the app's system browser)  
✅ `10:16:04` Signed in on "E2E Workstation": the listener bound 127.0.0.1:36875  
✅ `10:16:04` …the code arrived on that port, at /callback, with the app's state  
✅ `10:16:04` …the registered path, the port the app chose  
✅ `10:16:04` …exchanged at https://auth.test.lamaste.local/api/oidc/token: a refresh token  
✅ `10:16:04` …a JWT access token issued to lamaste-native-e2e71desk, for e2e71-person-675311  
✅ `10:16:04` …its audience the host  
✅ `10:16:04` GET /api/native-apps/lamaste-native-e2e71desk/grants: the grant of "E2E Workstation", live  
✅ `10:16:06` A second authorization: a code for port 43487  
✅ `10:16:06` …exchanged naming port 65000: 400 invalid_grant  

## Bearer calls: the same user caller

✅ `10:16:06` GET /api/e2e-nat71/app/echo with the desktop app's bearer: 200  
✅ `10:16:06` …the agent half's caller: the user, the directory's id, the roles — as for a phone or a browser  
✅ `10:16:06` …no Authorization, no Cookie reached it  

## Rotation, a spent token reused, a grant revoked from the panel

✅ `10:16:06` Refreshed: 200  
✅ `10:16:06` …a new refresh token  
✅ `10:16:06` …the new access token reaches the plugin  
ℹ️ `10:16:06` Waiting out the grace window of the token just spent (30 s)...  
✅ `10:16:39` The spent token after its window: 400 invalid_grant  
✅ `10:16:39` …the grant ended: reuse  
✅ `10:16:39` Its live access token is refused at once: 401 invalid_token  
✅ `10:16:39` …its WWW-Authenticate names the host's metadata (RFC 9728 §5.1)  
✅ `10:16:40` Audited once: native-app.grant.reuse-detected  
✅ `10:16:41` Signed in again on "E2E Till"  
✅ `10:16:41` …its access token reaches the plugin  
✅ `10:16:41` DELETE /api/native-apps/lamaste-native-e2e71desk/grants/<id>: one grant ended  
✅ `10:16:42` …revoked_by_admin  
✅ `10:16:42` …its access token refused at once  
✅ `10:16:42` …its refresh token refused  

## A mobile client beside the desktop client on the same host

✅ `10:16:43` POST /api/native-apps: lamaste-native-e2e71mobile (no kind: mobile) on the same host  
✅ `10:16:43` …kind mobile, its redirect URI on the host  
✅ `10:16:43` A second desktop client on the host: 409 host_has_client  
✅ `10:16:43` …the refusal names the kind  
✅ `10:16:43` Authelia knows the mobile client too  
✅ `10:16:45` e2e71-person-675311 signs in to Authelia again (it restarted)  
✅ `10:16:45` The mobile client's apple-app-site-association is served now  
✅ `10:16:45` …claiming its redirect path alone — nothing of the desktop client's  
✅ `10:16:45` The host's metadata lists both clients, mobile first  
✅ `10:16:45` …the mobile client with its redirect URI on the host  
✅ `10:16:46` A phone signs in with the mobile client  
✅ `10:16:46` …its token reaches the plugin as the same user  
✅ `10:16:48` The desktop client still signs in beside it  
✅ `10:16:48` …and its token reaches the plugin  
✅ `10:16:48` The desktop client's live grants: "E2E Kiosk" alone  
✅ `10:16:48` The mobile client's: "E2E Phone" alone — grants are the client's  

## Redirects the client does not hold are refused at authorization

✅ `10:16:48` An unregistered loopback path: no code delivered  
✅ `10:16:48` http://localhost: no code delivered (127.0.0.1 only)  
✅ `10:16:49` http://[::1]: no code delivered  
✅ `10:16:49` The path on the host (a mobile client's form): no code delivered  

## Discovery follows the served clients

✅ `10:16:50` PATCH lamaste-native-e2e71desk {enabled: false}  
✅ `10:16:50` …the host's metadata lists the mobile client alone  
✅ `10:16:51` PATCH lamaste-native-e2e71mobile {enabled: false}  
✅ `10:16:51` …no served client left: the host serves no metadata  
✅ `10:16:51` The desktop app's token on the host now: 401 invalid_token  
✅ `10:16:51` …its WWW-Authenticate names no metadata  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `94` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `94` |

ℹ️ `10:16:51` Cleaning up test resources...  
