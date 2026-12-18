# Lamaste E2E: 40 — App plugin user surface (Three-VM)

> Started at `2026-12-18 22:34:42 UTC`


## Pre-flight

✅ `22:34:42` Onboarding is complete  
✅ `22:34:42` Agent test-agent is enrolled on the host  
✅ `22:34:43` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:34:43` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:34:43` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local, bound host e2e40us.test.lamaste.local  
✅ `22:34:43` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `22:34:43` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `22:34:44` Fixture built: @lamalibre/e2e-idsurf-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `22:34:53` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idsurf-server, @lamalibre/e2e-idsurf-agent )  
✅ `22:34:53` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:34:54` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:34:54.408Z"})  
✅ `22:34:54` …through its own OIDC client  
✅ `22:34:55` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:34:56` User e2e40-viewer created  
✅ `22:34:58` User e2e40-norole created — to hold no role in the plugin  
✅ `22:34:58` Both have a directory id  
✅ `22:35:02` Installed @lamalibre/e2e-idsurf-server@1.0.0  
✅ `22:35:02` …its identity block waits for approval  
✅ `22:35:02` Hosting it is refused until it is approved (409)  
✅ `22:35:02` …hooks_not_approved  

## An authenticated app tunnel with its own backend, and two others

✅ `22:35:03` Tunnel e2e40us.test.lamaste.local: authenticated, carried by test-agent  
✅ `22:35:04` Tunnel e2e40pub: public  
✅ `22:35:05` Tunnel e2e40two: authenticated  
✅ `22:35:09` The tunnel's own backend answers through chisel (/api/e2e-idsurf/app/echo is a file of it)  

## Not hosted, not bound: the refusals; requests go down the tunnel

✅ `22:35:10` A route no installed plugin holds cannot be bound (400)  
✅ `22:35:10` Not hosted on the agent carrying the tunnel, the plugin cannot be bound (400)  
✅ `22:35:10` …Plugin 'e2e-idsurf' is not hosted on an agent — host it on the agent that carries this tunnel ('test-agent') first  
✅ `22:35:10` …the tunnel carries no binding  
✅ `22:35:10` Without a session: Authelia's redirect, as for any page of the tunnel  
✅ `22:35:10` …to the sign-in portal  
✅ `22:35:33` e2e40-viewer signed in from the visitor VM (password, TOTP)  
✅ `22:35:35` e2e40-norole signed in from the visitor VM  
✅ `22:35:35` Signed in: 200  
✅ `22:35:35` …from the tunnel's own backend: no user-surface location  
✅ `22:35:35` The viewer's session cookie, read from the visitor's jar  
✅ `22:35:35` Signed in with two other cookies around the session: the backend gets both, never authelia_session  
✅ `22:35:35` …the session first: the other alone  
✅ `22:35:35` …the session alone: no Cookie header at all  

## Approved and hosted on the tunnel's agent; bound, its users are let through

✅ `22:35:35` Approved: its agent half and identity block  
✅ `22:35:46` Hosted on test-agent ()  
✅ `22:36:06` The relay's health of the hosting is up  
✅ `22:36:06` Ready: its agent half's first complete sync ended at the head  
✅ `22:36:07` PUT /api/tunnels/a01d0ee2-e8c8-48e6-bbd9-0b65bc4ff3f6/user-surface {route: e2e-idsurf}  
✅ `22:36:07` …bound  
✅ `22:36:07` …served at once: approved, declares identity, hosted by the tunnel's agent  
✅ `22:36:07` Binding it again changes nothing  
✅ `22:36:07` A public tunnel cannot be bound (400)  
✅ `22:36:07` …A public tunnel has no signed-in user to vouch for — make it authenticated or restricted first  
✅ `22:36:07` A second tunnel for the same route is refused (409)  
✅ `22:36:07` …user_surface_conflict  
✅ `22:36:08` The bound tunnel cannot be made public (409)  
✅ `22:36:08` …it stays authenticated  
✅ `22:36:08` Without a session: 401  
✅ `22:36:08` …JSON (unauthenticated) for the application to act on  
✅ `22:36:08` …never a redirect  
✅ `22:36:08` e2e40-viewer, before any entitlement: 403  
✅ `22:36:08` …not entitled  
✅ `22:36:08` e2e40-viewer entitled as viewer  
✅ `22:36:08` …an active member of the audience  

## Signed in with a role: the agent half sees the directory's user

✅ `22:36:09` GET /api/e2e-idsurf/app/echo as e2e40-viewer: 200  
✅ `22:36:09` The caller the panel signed: user, the directory's id, the username, the roles  
✅ `22:36:09` …for the agent half's /app/echo  
✅ `22:36:09` The application's Set-Cookie never reaches the browser  
✅ `22:36:09` …nor any X-Lamalibre-* header (the responder signature is the relay's)  
✅ `22:36:09` …every answer is a sandboxed document (CSP)  
✅ `22:36:09` …readable by the bound host's own pages only (CORP)  
✅ `22:36:09` …and no CORS header  
✅ `22:36:09` The agent half's projection holds e2e40-viewer (the feed delivered the entitlement)  
✅ `22:36:09` GET /api/e2e-idsurf/app/me: what the agent half's projection holds of them  
✅ `22:36:09` POST /api/e2e-idsurf/app/me: the agent half's own 405, signed, passes  
✅ `22:36:09` /api/e2e-idsurf/app/nothing: the agent half's own 404  
✅ `22:36:09` e2e40-norole, signed in without a role in the plugin: 403  
✅ `22:36:09` …not entitled  

## What a browser cannot do

✅ `22:36:09` A request another site started (Sec-Fetch-Site: cross-site), even a GET: 403  
✅ `22:36:09` …cross-site request refused  
✅ `22:36:09` POST without an Origin: 403  
✅ `22:36:09` …cross-origin request refused  
✅ `22:36:10` POST from a foreign Origin: 403  
✅ `22:36:10` POST from the bound host's Origin: forwarded  
✅ `22:36:10` …the agent half got the POST, its Origin and all 17 bytes  
✅ `22:37:38` The slow upload took longer than the assertion lives (87 s > 65 s)  
✅ `22:37:38` An upload slower than the assertion lives is forwarded: 200, not 401  
✅ `22:37:38` …the agent half got all 1048576 bytes  
✅ `22:37:38` Sent with its own X-Lamalibre-Relay-Assertion, Remote-User and X-Lamalibre-Caller: 200  
✅ `22:37:38` …the caller is still the one Gatekeeper vouched for  
✅ `22:37:38` …no Remote-User or relay assertion reached the agent half  
✅ `22:37:38` …while an ordinary header did  
✅ `22:37:38` The viewer's session cookie, read from the visitor's jar  
✅ `22:37:38` That cookie alone, sent as a header: 200  
✅ `22:37:38` authelia_session presented twice (twice): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `22:37:38` …unauthenticated  
✅ `22:37:38` authelia_session presented twice (empty-first): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `22:37:38` …unauthenticated  
✅ `22:37:38` authelia_session presented twice (planted-after): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `22:37:38` …unauthenticated  
✅ `22:37:39` On the host VM, Gatekeeper vouches for that session (/authz/user-surface/e2e40us.test.lamaste.local)  
✅ `22:37:39` Its assertion, sent to the panel's listener: 200  
✅ `22:37:39` …as e2e40-viewer  
✅ `22:37:39` The same assertion again: 401 — replay refused  
✅ `22:37:39` …unauthenticated  
✅ `22:37:39` An assertion for GET does not carry a POST (401)  
✅ `22:37:40` /api/e2e-idsurf/app/../app/echo: refused (403)  
✅ `22:37:40` /api/e2e-idsurf/app/./echo: refused (403)  
✅ `22:37:40` /api/e2e-idsurf/app/%2e/echo: refused (403)  
✅ `22:37:40` /api/e2e-idsurf/app/a%2fb: refused (403)  
✅ `22:37:40` /api/e2e-idsurf/app/a%5cb: refused (403)  
✅ `22:37:40` /api/e2e-idsurf/app/%252e%252e/echo: refused (403)  
✅ `22:37:40` The agent half saw none of them (its request log)  

## Restricted: a grant for the tunnel is needed too

✅ `22:37:41` The bound tunnel made restricted  
✅ `22:37:44` e2e40-viewer, entitled to the plugin but without a grant for the tunnel: 403  
✅ `22:37:45` e2e40-viewer granted the tunnel  
✅ `22:37:45` …200 with the grant  
✅ `22:37:46` The grant revoked, the tunnel authenticated again  
✅ `22:37:49` e2e40-viewer: 200 again  

## Unbound: the location is gone; bound again: served

✅ `22:37:50` DELETE /api/tunnels/a01d0ee2-e8c8-48e6-bbd9-0b65bc4ff3f6/user-surface/e2e-idsurf  
✅ `22:37:50` …the tunnel carries no binding  
✅ `22:37:50` Signed in, /api/e2e-idsurf/app/echo reaches the tunnel's own backend again  
✅ `22:37:51` …and without a session Authelia redirects, as for any page of it  
✅ `22:37:52` Bound again: served at once (approved, hosted)  
✅ `22:37:55` e2e40-viewer: the agent half answers again  

## Disabled: refused at once

✅ `22:37:55` Gatekeeper vouches for e2e40-viewer's session once more  
✅ `22:37:56` e2e40-viewer disabled  
✅ `22:37:56` That assertion, still valid, sent to the panel: 403  
✅ `22:37:56` …This user is disabled  
✅ `22:37:56` From the visitor VM: 401 — Authelia ended the disabled user's session, or the panel refuses it  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `124` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `124` |

ℹ️ `22:37:56` Cleaning up test resources...  
