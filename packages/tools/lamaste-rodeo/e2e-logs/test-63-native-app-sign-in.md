# Lamaste E2E: 63 — Native app: sign-in and calls (Three-VM)

> Started at `2026-12-24 20:47:05 UTC`


## Pre-flight

✅ `20:47:05` Onboarding is complete  
✅ `20:47:06` Agent test-agent is enrolled on the host  
✅ `20:47:06` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:47:06` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:47:06` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e63app.test.lamaste.local, tunnel e2e63tun.test.lamaste.local  
✅ `20:47:06` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:47:06` The visitor VM has oathtool (Authelia's second factor)  

## Three plugins, hosted; the site's plugins and a tunnel across agents

✅ `20:47:08` Fixtures built: e2e-nat63a (with a web tree), e2e-nat63b, e2e-nat63c  
✅ `20:47:29` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat63a-server, @lamalibre/e2e-nat63a-agent, @lamalibre/e2e-nat63b-server, @lamalibre/e2e-nat63b-agent, @lamalibre/e2e-nat63c-server, @lamalibre/e2e-nat63c-agent )  
✅ `20:47:29` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:47:31` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:47:31.060Z"})  
✅ `20:47:31` …through its own OIDC client  
✅ `20:47:31` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:47:33` User e2e63-person-145225 created  
✅ `20:47:35` User e2e63-other-145225 created — signed in, entitled to nothing  
✅ `20:47:39` Installed and approved: e2e-nat63a  
✅ `20:47:43` Installed and approved: e2e-nat63b  
✅ `20:47:47` Installed and approved: e2e-nat63c  
✅ `20:47:50` e2e-nat63a's web surface created on e2e63app.test.lamaste.local  
✅ `20:48:00` e2e-nat63a hosted on test-agent ()  
✅ `20:48:22` e2e-nat63b hosted on test-agent ()  
✅ `20:48:34` e2e-nat63c hosted on test-agent ()  
✅ `20:48:34` e2e-nat63a is ready: its agent half synced to the head  
✅ `20:48:34` e2e-nat63b is ready: its agent half synced to the head  
✅ `20:48:34` e2e-nat63c is ready: its agent half synced to the head  
✅ `20:48:34` The site is served  
✅ `20:48:35` PUT /api/plugins/e2e-nat63a/web-surface/routes/e2e-nat63b: e2e-nat63b joins the site  
✅ `20:48:35` …served on e2e63app.test.lamaste.local beside e2e-nat63a  
✅ `20:48:36` A second agent certificate, e2e63front45225: the tunnel's carrier  
✅ `20:48:39` Tunnel e2e63tun.test.lamaste.local, authenticated, carried by e2e63front45225  
✅ `20:48:39` Binding e2e-nat63c, which test-agent hosts, without crossAgent: 400  
✅ `20:48:39` …the refusal names crossAgent  
✅ `20:48:41` With crossAgent: bound  
✅ `20:48:41` …the binding records the confirmation: e2e63front45225 carrying, test-agent hosting  
✅ `20:48:41` …served on e2e63tun.test.lamaste.local  
✅ `20:48:41` Audited: tunnel.user-surface.bound, reason cross-agent  

## A native client per application host

✅ `20:48:43` POST /api/native-apps: lamaste-native-e2e63site for the site  
✅ `20:48:43` …served, on e2e63app.test.lamaste.local, its audience the host's origin  
✅ `20:48:43` …its redirect URI on the host  
✅ `20:48:43` …serving both plugins of the site  
✅ `20:48:43` …access tokens of 15 minutes, 30 days idle, 90 days absolute (the defaults)  
✅ `20:48:43` A second client on the same host: 409 host_has_client  
✅ `20:48:44` POST /api/native-apps: lamaste-native-e2e63tun for the tunnel  
✅ `20:48:44` …served, serving e2e-nat63c  
✅ `20:48:44` Audited twice: native-app.created  
✅ `20:48:45` Authelia knows both clients (rendered, Authelia restarted)  
✅ `20:48:45` Authelia's client: public, PKCE required, S256 only  
✅ `20:48:45` …authorization_code and refresh_token, offline_access  
✅ `20:48:45` …the host's audience, granted implicitly, JWT access tokens  
✅ `20:48:45` …the claimed HTTPS redirect URI  
✅ `20:48:45` …its authorization policy: two factors, everyone else denied  

## The association files and the redirect path, without a session

✅ `20:48:45` GET /.well-known/apple-app-site-association: 200 without a session  
✅ `20:48:45` …application/json  
✅ `20:48:45` …the app's id (team and bundle)  
✅ `20:48:45` …claiming the redirect path alone, never the whole host  
✅ `20:48:45` …and webcredentials for an HTTPS callback  
✅ `20:48:45` GET /.well-known/assetlinks.json: 200 without a session  
✅ `20:48:45` …the package and its signing certificate's fingerprint  
✅ `20:48:45` The tunnel's client declares no iOS app: no file served there  
✅ `20:48:45` GET /native/callback without a session: 200, the static page  
✅ `20:48:45` …Referrer-Policy: no-referrer  
✅ `20:48:45` …Cache-Control: no-store  
✅ `20:48:45` …a CSP that allows nothing but its own style  
✅ `20:48:45` …no script  
✅ `20:48:45` …nothing of the request on the page  
✅ `20:48:46` POST to the redirect path: 405  
✅ `20:48:46` The redirect path's query (an authorization code) is in no nginx log  

## Sign-in: PKCE S256 only, then the code for tokens

✅ `20:48:46` e2e63-person-145225 entitled as viewer of e2e-nat63a  
✅ `20:48:46` e2e63-person-145225 entitled as viewer of e2e-nat63b  
✅ `20:48:46` e2e63-person-145225 entitled as viewer of e2e-nat63c  
✅ `20:48:46` …an active member of e2e-nat63a's audience  
✅ `20:48:46` …an active member of e2e-nat63b's audience  
✅ `20:48:46` …an active member of e2e-nat63c's audience  
✅ `20:49:03` e2e63-person-145225 signed in to Authelia from the visitor VM (the app's browser)  
✅ `20:49:04` e2e63-other-145225 signed in too  
✅ `20:49:05` An authorization request without a PKCE challenge: invalid_request at the redirect URI  
✅ `20:49:05` …with code_challenge_method plain: invalid_request  
✅ `20:49:05` With S256 (consent given): a code at /native/callback  
✅ `20:49:06` The code exchanged at https://auth.test.lamaste.local/api/oidc/token (the relay's broker): 200  
✅ `20:49:06` …a refresh token  
✅ `20:49:06` …a bearer access token of 15 minutes at most  
✅ `20:49:06` The access token is a JWT: RS256, at+jwt  
✅ `20:49:06` …issued by the domain's issuer to lamaste-native-e2e63site, for e2e63-person-145225  
✅ `20:49:06` …its audience the host  
✅ `20:49:06` …living 15 minutes at most  
✅ `20:49:06` GET /api/native-apps/lamaste-native-e2e63site/grants: the grant of device "E2E Phone", e2e63-person-145225's, live  

## Bearer calls to both plugins of the site

✅ `20:49:06` GET /api/e2e-nat63a/app/echo with the bearer: 200  
✅ `20:49:06` …the agent half's caller: the user, the directory's id, the roles  
✅ `20:49:06` …no Authorization, no Cookie, no Origin reached it  
✅ `20:49:06` GET /api/e2e-nat63b/app/echo, the joined plugin, with the same token: 200  
✅ `20:49:06` …the same user, no Authorization  
✅ `20:49:06` POST without Origin, as a phone app sends it: 200 (no CSRF rule for a bearer)  
✅ `20:49:06` …the body forwarded, still no Origin  
✅ `20:49:07` e2e63-other-145225's session cookie beside e2e63-person-145225's bearer: 200  
✅ `20:49:07` …as e2e63-person-145225: the bearer is the request's credential, the cookie ignored  
✅ `20:49:07` e2e63-other-145225's cookie alone: 403 (no role)  
✅ `20:49:07` A tampered token: 401  
✅ `20:49:07` …{"error":"invalid_token"}  
✅ `20:49:07` …WWW-Authenticate: Bearer error="invalid_token"  
✅ `20:49:07` A malformed token: 401 invalid_token  
✅ `20:49:07` e2e-nat63a's agent half received exactly the three accepted requests  
✅ `20:49:08` Signed in with the tunnel's client (the same Authelia session)  
✅ `20:49:08` GET https://e2e63tun.test.lamaste.local/api/e2e-nat63c/app/echo with its token: 200  
✅ `20:49:08` …answered by e2e-nat63c's agent half through the relay, never by e2e63front45225  
✅ `20:49:08` The site's token on the tunnel host (another audience): 401 invalid_token  
✅ `20:49:08` The tunnel's token on the site (another host's client): 401 invalid_token  

## The tunnel reassigned: the cross-agent binding lapses

✅ `20:49:10` A third agent certificate, e2e63back45225  
✅ `20:49:13` The tunnel reassigned to e2e63back45225  
✅ `20:49:13` …its cross-agent confirmation is gone  
✅ `20:49:13` …e2e-nat63c bound, not served: cross_agent_unconfirmed  
✅ `20:49:13` The bound, unserved route: nginx answers 503 itself  
✅ `20:49:13` …as JSON  
✅ `20:49:13` …nothing reached the agent half, nor the tunnel's agent  

## The token broker

✅ `20:49:13` Basic client authentication naming a native client: 401 invalid_client (native clients are public)  
✅ `20:49:13` An unknown refresh token: 400 invalid_grant, never forwarded  
✅ `20:49:14` A confidential client with a wrong secret (no native client): Authelia's own answer, 401 invalid_client  
✅ `20:49:14` …passed through unchanged (Authelia's description)  
✅ `20:49:14` The site's refresh token still refreshes after all that: 200  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `117` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `117` |

ℹ️ `20:49:14` Cleaning up test resources...  
