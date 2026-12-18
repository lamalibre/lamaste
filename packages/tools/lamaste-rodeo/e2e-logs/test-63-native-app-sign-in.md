# Lamaste E2E: 63 — Native app: sign-in and calls (Three-VM)

> Started at `2026-12-18 23:19:24 UTC`


## Pre-flight

✅ `23:19:24` Onboarding is complete  
✅ `23:19:25` Agent test-agent is enrolled on the host  
✅ `23:19:25` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:19:25` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:19:25` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e63app.test.lamaste.local, tunnel e2e63tun.test.lamaste.local  
✅ `23:19:25` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `23:19:25` The visitor VM has oathtool (Authelia's second factor)  

## Three plugins, hosted; the site's plugins and a tunnel across agents

✅ `23:19:27` Fixtures built: e2e-nat63a (with a web tree), e2e-nat63b, e2e-nat63c  
✅ `23:19:48` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat63a-server, @lamalibre/e2e-nat63a-agent, @lamalibre/e2e-nat63b-server, @lamalibre/e2e-nat63b-agent, @lamalibre/e2e-nat63c-server, @lamalibre/e2e-nat63c-agent )  
✅ `23:19:48` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:19:50` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:19:50.015Z"})  
✅ `23:19:50` …through its own OIDC client  
✅ `23:19:50` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:19:52` User e2e63-person-635964 created  
✅ `23:19:53` User e2e63-other-635964 created — signed in, entitled to nothing  
✅ `23:19:58` Installed and approved: e2e-nat63a  
✅ `23:20:02` Installed and approved: e2e-nat63b  
✅ `23:20:06` Installed and approved: e2e-nat63c  
✅ `23:20:08` e2e-nat63a's web surface created on e2e63app.test.lamaste.local  
✅ `23:20:19` e2e-nat63a hosted on test-agent ()  
✅ `23:20:29` e2e-nat63b hosted on test-agent ()  
✅ `23:20:40` e2e-nat63c hosted on test-agent ()  
✅ `23:20:40` e2e-nat63a is ready: its agent half synced to the head  
✅ `23:20:40` e2e-nat63b is ready: its agent half synced to the head  
✅ `23:20:40` e2e-nat63c is ready: its agent half synced to the head  
✅ `23:20:40` The site is served  
✅ `23:20:40` PUT /api/plugins/e2e-nat63a/web-surface/routes/e2e-nat63b: e2e-nat63b joins the site  
✅ `23:20:40` …served on e2e63app.test.lamaste.local beside e2e-nat63a  
✅ `23:20:41` A second agent certificate, e2e63front35964: the tunnel's carrier  
✅ `23:20:43` Tunnel e2e63tun.test.lamaste.local, authenticated, carried by e2e63front35964  
✅ `23:20:44` Binding e2e-nat63c, which test-agent hosts, without crossAgent: 400  
✅ `23:20:44` …the refusal names crossAgent  
✅ `23:20:46` With crossAgent: bound  
✅ `23:20:46` …the binding records the confirmation: e2e63front35964 carrying, test-agent hosting  
✅ `23:20:46` …served on e2e63tun.test.lamaste.local  
✅ `23:20:46` Audited: tunnel.user-surface.bound, reason cross-agent  

## A native client per application host

✅ `23:20:47` POST /api/native-apps: lamaste-native-e2e63site for the site  
✅ `23:20:47` …served, on e2e63app.test.lamaste.local, its audience the host's origin  
✅ `23:20:47` …its redirect URI on the host  
✅ `23:20:47` …serving both plugins of the site  
✅ `23:20:47` …access tokens of 15 minutes, 30 days idle, 90 days absolute (the defaults)  
✅ `23:20:47` A second client on the same host: 409 host_has_client  
✅ `23:20:49` POST /api/native-apps: lamaste-native-e2e63tun for the tunnel  
✅ `23:20:49` …served, serving e2e-nat63c  
✅ `23:20:49` Audited twice: native-app.created  
✅ `23:20:49` Authelia knows both clients (rendered, Authelia restarted)  
✅ `23:20:49` Authelia's client: public, PKCE required, S256 only  
✅ `23:20:49` …authorization_code and refresh_token, offline_access  
✅ `23:20:49` …the host's audience, granted implicitly, JWT access tokens  
✅ `23:20:49` …the claimed HTTPS redirect URI  
✅ `23:20:49` …its authorization policy: two factors, everyone else denied  

## The association files and the redirect path, without a session

✅ `23:20:49` GET /.well-known/apple-app-site-association: 200 without a session  
✅ `23:20:49` …application/json  
✅ `23:20:49` …the app's id (team and bundle)  
✅ `23:20:49` …claiming the redirect path alone, never the whole host  
✅ `23:20:49` …and webcredentials for an HTTPS callback  
✅ `23:20:50` GET /.well-known/assetlinks.json: 200 without a session  
✅ `23:20:50` …the package and its signing certificate's fingerprint  
✅ `23:20:50` The tunnel's client declares no iOS app: no file served there  
✅ `23:20:50` GET /native/callback without a session: 200, the static page  
✅ `23:20:50` …Referrer-Policy: no-referrer  
✅ `23:20:50` …Cache-Control: no-store  
✅ `23:20:50` …a CSP that allows nothing but its own style  
✅ `23:20:50` …no script  
✅ `23:20:50` …nothing of the request on the page  
✅ `23:20:50` POST to the redirect path: 405  
✅ `23:20:50` The redirect path's query (an authorization code) is in no nginx log  

## Sign-in: PKCE S256 only, then the code for tokens

✅ `23:20:50` e2e63-person-635964 entitled as viewer of e2e-nat63a  
✅ `23:20:50` e2e63-person-635964 entitled as viewer of e2e-nat63b  
✅ `23:20:50` e2e63-person-635964 entitled as viewer of e2e-nat63c  
✅ `23:20:50` …an active member of e2e-nat63a's audience  
✅ `23:20:51` …an active member of e2e-nat63b's audience  
✅ `23:20:51` …an active member of e2e-nat63c's audience  
✅ `23:21:03` e2e63-person-635964 signed in to Authelia from the visitor VM (the app's browser)  
✅ `23:21:04` e2e63-other-635964 signed in too  
✅ `23:21:05` An authorization request without a PKCE challenge: invalid_request at the redirect URI  
✅ `23:21:05` …with code_challenge_method plain: invalid_request  
✅ `23:21:06` With S256 (consent given): a code at /native/callback  
✅ `23:21:06` The code exchanged at https://auth.test.lamaste.local/api/oidc/token (the relay's broker): 200  
✅ `23:21:06` …a refresh token  
✅ `23:21:06` …a bearer access token of 15 minutes at most  
✅ `23:21:06` The access token is a JWT: RS256, at+jwt  
✅ `23:21:06` …issued by the domain's issuer to lamaste-native-e2e63site, for e2e63-person-635964  
✅ `23:21:06` …its audience the host  
✅ `23:21:06` …living 15 minutes at most  
✅ `23:21:06` GET /api/native-apps/lamaste-native-e2e63site/grants: the grant of device "E2E Phone", e2e63-person-635964's, live  

## Bearer calls to both plugins of the site

✅ `23:21:06` GET /api/e2e-nat63a/app/echo with the bearer: 200  
✅ `23:21:06` …the agent half's caller: the user, the directory's id, the roles  
✅ `23:21:06` …no Authorization, no Cookie, no Origin reached it  
✅ `23:21:06` GET /api/e2e-nat63b/app/echo, the joined plugin, with the same token: 200  
✅ `23:21:06` …the same user, no Authorization  
✅ `23:21:06` POST without Origin, as a phone app sends it: 200 (no CSRF rule for a bearer)  
✅ `23:21:06` …the body forwarded, still no Origin  
✅ `23:21:07` e2e63-other-635964's session cookie beside e2e63-person-635964's bearer: 200  
✅ `23:21:07` …as e2e63-person-635964: the bearer is the request's credential, the cookie ignored  
✅ `23:21:07` e2e63-other-635964's cookie alone: 403 (no role)  
✅ `23:21:07` A tampered token: 401  
✅ `23:21:07` …{"error":"invalid_token"}  
✅ `23:21:07` …WWW-Authenticate: Bearer error="invalid_token"  
✅ `23:21:07` A malformed token: 401 invalid_token  
✅ `23:21:07` e2e-nat63a's agent half received exactly the three accepted requests  
✅ `23:21:08` Signed in with the tunnel's client (the same Authelia session)  
✅ `23:21:08` GET https://e2e63tun.test.lamaste.local/api/e2e-nat63c/app/echo with its token: 200  
✅ `23:21:08` …answered by e2e-nat63c's agent half through the relay, never by e2e63front35964  
✅ `23:21:08` The site's token on the tunnel host (another audience): 401 invalid_token  
✅ `23:21:08` The tunnel's token on the site (another host's client): 401 invalid_token  

## The tunnel reassigned: the cross-agent binding lapses

✅ `23:21:11` A third agent certificate, e2e63back35964  
✅ `23:21:14` The tunnel reassigned to e2e63back35964  
✅ `23:21:14` …its cross-agent confirmation is gone  
✅ `23:21:14` …e2e-nat63c bound, not served: cross_agent_unconfirmed  
✅ `23:21:14` The bound, unserved route: nginx answers 503 itself  
✅ `23:21:14` …as JSON  
✅ `23:21:14` …nothing reached the agent half, nor the tunnel's agent  

## The token broker

✅ `23:21:14` Basic client authentication naming a native client: 401 invalid_client (native clients are public)  
✅ `23:21:14` An unknown refresh token: 400 invalid_grant, never forwarded  
✅ `23:21:15` A confidential client with a wrong secret (no native client): Authelia's own answer, 401 invalid_client  
✅ `23:21:15` …passed through unchanged (Authelia's description)  
✅ `23:21:15` The site's refresh token still refreshes after all that: 200  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `117` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `117` |

ℹ️ `23:21:15` Cleaning up test resources...  
