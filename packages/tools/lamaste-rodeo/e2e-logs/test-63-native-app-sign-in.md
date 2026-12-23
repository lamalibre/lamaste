# Lamaste E2E: 63 — Native app: sign-in and calls (Three-VM)

> Started at `2026-12-19 09:56:58 UTC`


## Pre-flight

✅ `09:56:58` Onboarding is complete  
✅ `09:56:58` Agent test-agent is enrolled on the host  
✅ `09:56:58` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:56:59` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:56:59` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e63app.test.lamaste.local, tunnel e2e63tun.test.lamaste.local  
✅ `09:56:59` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:56:59` The visitor VM has oathtool (Authelia's second factor)  

## Three plugins, hosted; the site's plugins and a tunnel across agents

✅ `09:57:01` Fixtures built: e2e-nat63a (with a web tree), e2e-nat63b, e2e-nat63c  
✅ `09:57:23` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat63a-server, @lamalibre/e2e-nat63a-agent, @lamalibre/e2e-nat63b-server, @lamalibre/e2e-nat63b-agent, @lamalibre/e2e-nat63c-server, @lamalibre/e2e-nat63c-agent )  
✅ `09:57:23` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:57:24` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:57:24.538Z"})  
✅ `09:57:24` …through its own OIDC client  
✅ `09:57:29` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:57:31` User e2e63-person-674218 created  
✅ `09:57:32` User e2e63-other-674218 created — signed in, entitled to nothing  
✅ `09:57:36` Installed and approved: e2e-nat63a  
✅ `09:57:41` Installed and approved: e2e-nat63b  
✅ `09:57:45` Installed and approved: e2e-nat63c  
✅ `09:57:48` e2e-nat63a's web surface created on e2e63app.test.lamaste.local  
✅ `09:57:59` e2e-nat63a hosted on test-agent ()  
✅ `09:58:10` e2e-nat63b hosted on test-agent ()  
✅ `09:58:20` e2e-nat63c hosted on test-agent ()  
✅ `09:58:21` e2e-nat63a is ready: its agent half synced to the head  
✅ `09:58:21` e2e-nat63b is ready: its agent half synced to the head  
✅ `09:58:21` e2e-nat63c is ready: its agent half synced to the head  
✅ `09:58:21` The site is served  
✅ `09:58:22` PUT /api/plugins/e2e-nat63a/web-surface/routes/e2e-nat63b: e2e-nat63b joins the site  
✅ `09:58:22` …served on e2e63app.test.lamaste.local beside e2e-nat63a  
✅ `09:58:22` A second agent certificate, e2e63front74218: the tunnel's carrier  
✅ `09:58:25` Tunnel e2e63tun.test.lamaste.local, authenticated, carried by e2e63front74218  
✅ `09:58:25` Binding e2e-nat63c, which test-agent hosts, without crossAgent: 400  
✅ `09:58:25` …the refusal names crossAgent  
✅ `09:58:28` With crossAgent: bound  
✅ `09:58:28` …the binding records the confirmation: e2e63front74218 carrying, test-agent hosting  
✅ `09:58:28` …served on e2e63tun.test.lamaste.local  
✅ `09:58:28` Audited: tunnel.user-surface.bound, reason cross-agent  

## A native client per application host

✅ `09:58:30` POST /api/native-apps: lamaste-native-e2e63site for the site  
✅ `09:58:30` …served, on e2e63app.test.lamaste.local, its audience the host's origin  
✅ `09:58:30` …its redirect URI on the host  
✅ `09:58:30` …serving both plugins of the site  
✅ `09:58:30` …access tokens of 15 minutes, 30 days idle, 90 days absolute (the defaults)  
✅ `09:58:30` A second client on the same host: 409 host_has_client  
✅ `09:58:31` POST /api/native-apps: lamaste-native-e2e63tun for the tunnel  
✅ `09:58:31` …served, serving e2e-nat63c  
✅ `09:58:32` Audited twice: native-app.created  
✅ `09:58:32` Authelia knows both clients (rendered, Authelia restarted)  
✅ `09:58:32` Authelia's client: public, PKCE required, S256 only  
✅ `09:58:32` …authorization_code and refresh_token, offline_access  
✅ `09:58:32` …the host's audience, granted implicitly, JWT access tokens  
✅ `09:58:32` …the claimed HTTPS redirect URI  
✅ `09:58:32` …its authorization policy: two factors, everyone else denied  

## The association files and the redirect path, without a session

✅ `09:58:32` GET /.well-known/apple-app-site-association: 200 without a session  
✅ `09:58:32` …application/json  
✅ `09:58:32` …the app's id (team and bundle)  
✅ `09:58:32` …claiming the redirect path alone, never the whole host  
✅ `09:58:32` …and webcredentials for an HTTPS callback  
✅ `09:58:32` GET /.well-known/assetlinks.json: 200 without a session  
✅ `09:58:32` …the package and its signing certificate's fingerprint  
✅ `09:58:33` The tunnel's client declares no iOS app: no file served there  
✅ `09:58:33` GET /native/callback without a session: 200, the static page  
✅ `09:58:33` …Referrer-Policy: no-referrer  
✅ `09:58:33` …Cache-Control: no-store  
✅ `09:58:33` …a CSP that allows nothing but its own style  
✅ `09:58:33` …no script  
✅ `09:58:33` …nothing of the request on the page  
✅ `09:58:33` POST to the redirect path: 405  
✅ `09:58:33` The redirect path's query (an authorization code) is in no nginx log  

## Sign-in: PKCE S256 only, then the code for tokens

✅ `09:58:33` e2e63-person-674218 entitled as viewer of e2e-nat63a  
✅ `09:58:33` e2e63-person-674218 entitled as viewer of e2e-nat63b  
✅ `09:58:33` e2e63-person-674218 entitled as viewer of e2e-nat63c  
✅ `09:58:34` …an active member of e2e-nat63a's audience  
✅ `09:58:34` …an active member of e2e-nat63b's audience  
✅ `09:58:34` …an active member of e2e-nat63c's audience  
✅ `09:59:03` e2e63-person-674218 signed in to Authelia from the visitor VM (the app's browser)  
✅ `09:59:05` e2e63-other-674218 signed in too  
✅ `09:59:05` An authorization request without a PKCE challenge: invalid_request at the redirect URI  
✅ `09:59:06` …with code_challenge_method plain: invalid_request  
✅ `09:59:07` With S256 (consent given): a code at /native/callback  
✅ `09:59:07` The code exchanged at https://auth.test.lamaste.local/api/oidc/token (the relay's broker): 200  
✅ `09:59:07` …a refresh token  
✅ `09:59:07` …a bearer access token of 15 minutes at most  
✅ `09:59:07` The access token is a JWT: RS256, at+jwt  
✅ `09:59:07` …issued by the domain's issuer to lamaste-native-e2e63site, for e2e63-person-674218  
✅ `09:59:07` …its audience the host  
✅ `09:59:07` …living 15 minutes at most  
✅ `09:59:07` GET /api/native-apps/lamaste-native-e2e63site/grants: the grant of device "E2E Phone", e2e63-person-674218's, live  

## Bearer calls to both plugins of the site

✅ `09:59:07` GET /api/e2e-nat63a/app/echo with the bearer: 200  
✅ `09:59:07` …the agent half's caller: the user, the directory's id, the roles  
✅ `09:59:07` …no Authorization, no Cookie, no Origin reached it  
✅ `09:59:08` GET /api/e2e-nat63b/app/echo, the joined plugin, with the same token: 200  
✅ `09:59:08` …the same user, no Authorization  
✅ `09:59:08` POST without Origin, as a phone app sends it: 200 (no CSRF rule for a bearer)  
✅ `09:59:08` …the body forwarded, still no Origin  
✅ `09:59:08` e2e63-other-674218's session cookie beside e2e63-person-674218's bearer: 200  
✅ `09:59:08` …as e2e63-person-674218: the bearer is the request's credential, the cookie ignored  
✅ `09:59:08` e2e63-other-674218's cookie alone: 403 (no role)  
✅ `09:59:08` A tampered token: 401  
✅ `09:59:08` …{"error":"invalid_token"}  
✅ `09:59:08` …WWW-Authenticate: Bearer error="invalid_token"  
✅ `09:59:09` A malformed token: 401 invalid_token  
✅ `09:59:09` e2e-nat63a's agent half received exactly the three accepted requests  
✅ `09:59:10` Signed in with the tunnel's client (the same Authelia session)  
✅ `09:59:10` GET https://e2e63tun.test.lamaste.local/api/e2e-nat63c/app/echo with its token: 200  
✅ `09:59:10` …answered by e2e-nat63c's agent half through the relay, never by e2e63front74218  
✅ `09:59:10` The site's token on the tunnel host (another audience): 401 invalid_token  
✅ `09:59:10` The tunnel's token on the site (another host's client): 401 invalid_token  

## The tunnel reassigned: the cross-agent binding lapses

✅ `09:59:11` A third agent certificate, e2e63back74218  
✅ `09:59:14` The tunnel reassigned to e2e63back74218  
✅ `09:59:14` …its cross-agent confirmation is gone  
✅ `09:59:14` …e2e-nat63c bound, not served: cross_agent_unconfirmed  
✅ `09:59:15` The bound, unserved route: nginx answers 503 itself  
✅ `09:59:15` …as JSON  
✅ `09:59:15` …nothing reached the agent half, nor the tunnel's agent  

## The token broker

✅ `09:59:15` Basic client authentication naming a native client: 401 invalid_client (native clients are public)  
✅ `09:59:15` An unknown refresh token: 400 invalid_grant, never forwarded  
✅ `09:59:15` A confidential client with a wrong secret (no native client): Authelia's own answer, 401 invalid_client  
✅ `09:59:15` …passed through unchanged (Authelia's description)  
✅ `09:59:15` The site's refresh token still refreshes after all that: 200  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `117` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `117` |

ℹ️ `09:59:15` Cleaning up test resources...  
