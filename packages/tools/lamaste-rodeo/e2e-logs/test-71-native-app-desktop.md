# Lamaste E2E: 71 — Native app: a desktop client (Three-VM)

> Started at `2026-12-24 21:05:14 UTC`


## Pre-flight

✅ `21:05:14` Onboarding is complete  
✅ `21:05:14` Agent test-agent is enrolled on the host  
✅ `21:05:15` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `21:05:15` The agent VM's lamaste-agent has the apphost command  
ℹ️ `21:05:15` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e71app.test.lamaste.local  
✅ `21:05:16` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  
✅ `21:05:16` The visitor VM has python3 (the desktop app's loopback listener)  

## The plugin's site and a desktop client

✅ `21:05:26` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat71-server, @lamalibre/e2e-nat71-agent )  
✅ `21:05:27` The agent VM reaches it at http://10.13.37.1:4874  
✅ `21:05:28` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T21:05:28.181Z"})  
✅ `21:05:28` …through its own OIDC client  
✅ `21:05:29` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `21:05:30` User e2e71-person-146314 created  
✅ `21:05:35` Installed and approved: e2e-nat71  
✅ `21:05:37` Its web surface created on e2e71app.test.lamaste.local  
✅ `21:05:48` Hosted on test-agent ()  
✅ `21:05:48` Ready and served  
✅ `21:05:49` POST /api/native-apps: lamaste-native-e2e71desk, kind desktop, for the site  
✅ `21:05:50` …kind desktop, served, its audience the host's origin  
✅ `21:05:50` …its redirect URI on the device's loopback, without a port  
✅ `21:05:50` …no redirect path on the host, no associations  
✅ `21:05:50` …60 days idle, 365 days absolute (an unattended device)  
✅ `21:05:50` Audited: native-app.created, kind desktop  
✅ `21:05:50` A desktop client with a mobile client's redirectPaths: 400  
✅ `21:05:50` PATCH changing its kind: 400  
✅ `21:05:50` Authelia knows the desktop client (rendered, Authelia restarted)  
✅ `21:05:50` Authelia's client: redirect URI http://127.0.0.1/callback  
✅ `21:05:50` …public, PKCE required, S256 only  
✅ `21:05:50` …the host's audience, granted implicitly  
✅ `21:05:50` No apple-app-site-association on the host: a desktop client claims nothing there  
✅ `21:05:51` …no assetlinks.json  
✅ `21:05:51` …and no redirect page at /callback without a session  
✅ `21:05:51` The host publishes its Protected Resource Metadata, listing the desktop client  
✅ `21:05:51` GET https://e2e71app.test.lamaste.local/.well-known/oauth-protected-resource before any sign-in: 200  
✅ `21:05:51` …JSON  
✅ `21:05:51` …resource: the host's origin, the access token's audience  
✅ `21:05:51` …authorization_servers: the domain's sign-in  
✅ `21:05:51` …the bearer in the header; the client's scopes  
✅ `21:05:51` …lamaste_native_clients: the desktop client, its redirect URI as Authelia has it  
✅ `21:05:51` …and nothing else  

## Sign-in: the code on the app's loopback listener

✅ `21:05:51` e2e71-person-146314 entitled as viewer  
✅ `21:05:51` …an active member of the audience  
✅ `21:06:06` e2e71-person-146314 signed in to Authelia from the visitor VM (the app's system browser)  
✅ `21:06:12` Signed in on "E2E Workstation": the listener bound 127.0.0.1:48399  
✅ `21:06:12` …the code arrived on that port, at /callback, with the app's state  
✅ `21:06:12` …the registered path, the port the app chose  
✅ `21:06:12` …exchanged at https://auth.test.lamaste.local/api/oidc/token: a refresh token  
✅ `21:06:12` …a JWT access token issued to lamaste-native-e2e71desk, for e2e71-person-146314  
✅ `21:06:12` …its audience the host  
✅ `21:06:14` GET /api/native-apps/lamaste-native-e2e71desk/grants: the grant of "E2E Workstation", live  
✅ `21:06:17` A second authorization: a code for port 52561  
✅ `21:06:17` …exchanged naming port 65000: 400 invalid_grant  

## Bearer calls: the same user caller

✅ `21:06:18` GET /api/e2e-nat71/app/echo with the desktop app's bearer: 200  
✅ `21:06:18` …the agent half's caller: the user, the directory's id, the roles — as for a phone or a browser  
✅ `21:06:18` …no Authorization, no Cookie reached it  

## Rotation, a spent token reused, a grant revoked from the panel

✅ `21:06:18` Refreshed: 200  
✅ `21:06:18` …a new refresh token  
✅ `21:06:19` …the new access token reaches the plugin  
ℹ️ `21:06:19` Waiting out the grace window of the token just spent (30 s)...  
✅ `21:06:51` The spent token after its window: 400 invalid_grant  
✅ `21:06:52` …the grant ended: reuse  
✅ `21:06:52` Its live access token is refused at once: 401 invalid_token  
✅ `21:06:52` …its WWW-Authenticate names the host's metadata (RFC 9728 §5.1)  
✅ `21:06:53` Audited once: native-app.grant.reuse-detected  
✅ `21:06:56` Signed in again on "E2E Till"  
✅ `21:06:57` …its access token reaches the plugin  
✅ `21:06:57` DELETE /api/native-apps/lamaste-native-e2e71desk/grants/<id>: one grant ended  
✅ `21:06:57` …revoked_by_admin  
✅ `21:06:57` …its access token refused at once  
✅ `21:06:57` …its refresh token refused  

## A mobile client beside the desktop client on the same host

✅ `21:07:00` POST /api/native-apps: lamaste-native-e2e71mobile (no kind: mobile) on the same host  
✅ `21:07:00` …kind mobile, its redirect URI on the host  
✅ `21:07:01` A second desktop client on the host: 409 host_has_client  
✅ `21:07:01` …the refusal names the kind  
✅ `21:07:01` Authelia knows the mobile client too  
✅ `21:07:04` e2e71-person-146314 signs in to Authelia again (it restarted)  
✅ `21:07:04` The mobile client's apple-app-site-association is served now  
✅ `21:07:04` …claiming its redirect path alone — nothing of the desktop client's  
✅ `21:07:04` The host's metadata lists both clients, mobile first  
✅ `21:07:05` …the mobile client with its redirect URI on the host  
✅ `21:07:07` A phone signs in with the mobile client  
✅ `21:07:08` …its token reaches the plugin as the same user  
✅ `21:07:12` The desktop client still signs in beside it  
✅ `21:07:12` …and its token reaches the plugin  
✅ `21:07:12` The desktop client's live grants: "E2E Kiosk" alone  
✅ `21:07:12` The mobile client's: "E2E Phone" alone — grants are the client's  

## Redirects the client does not hold are refused at authorization

✅ `21:07:13` An unregistered loopback path: no code delivered  
✅ `21:07:14` http://localhost: no code delivered (127.0.0.1 only)  
✅ `21:07:15` http://[::1]: no code delivered  
✅ `21:07:15` The path on the host (a mobile client's form): no code delivered  

## Discovery follows the served clients

✅ `21:07:17` PATCH lamaste-native-e2e71desk {enabled: false}  
✅ `21:07:17` …the host's metadata lists the mobile client alone  
✅ `21:07:18` PATCH lamaste-native-e2e71mobile {enabled: false}  
✅ `21:07:18` …no served client left: the host serves no metadata  
✅ `21:07:19` The desktop app's token on the host now: 401 invalid_token  
✅ `21:07:19` …its WWW-Authenticate names no metadata  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `94` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `94` |

ℹ️ `21:07:19` Cleaning up test resources...  
