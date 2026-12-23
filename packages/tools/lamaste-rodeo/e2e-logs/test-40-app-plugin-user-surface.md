# Lamaste E2E: 40 — App plugin user surface (Three-VM)

> Started at `2026-12-19 09:10:45 UTC`


## Pre-flight

✅ `09:10:46` Onboarding is complete  
✅ `09:10:46` Agent test-agent is enrolled on the host  
✅ `09:10:46` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:10:46` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:10:46` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local, bound host e2e40us.test.lamaste.local  
✅ `09:10:46` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:10:47` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `09:10:47` Fixture built: @lamalibre/e2e-idsurf-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `09:10:57` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idsurf-server, @lamalibre/e2e-idsurf-agent )  
✅ `09:10:57` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:10:58` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:10:58.289Z"})  
✅ `09:10:58` …through its own OIDC client  
✅ `09:10:59` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:11:01` User e2e40-viewer created  
✅ `09:11:02` User e2e40-norole created — to hold no role in the plugin  
✅ `09:11:02` Both have a directory id  
✅ `09:11:07` Installed @lamalibre/e2e-idsurf-server@1.0.0  
✅ `09:11:07` …its identity block waits for approval  
✅ `09:11:07` Hosting it is refused until it is approved (409)  
✅ `09:11:07` …hooks_not_approved  

## An authenticated app tunnel with its own backend, and two others

✅ `09:11:08` Tunnel e2e40us.test.lamaste.local: authenticated, carried by test-agent  
✅ `09:11:10` Tunnel e2e40pub: public  
✅ `09:11:11` Tunnel e2e40two: authenticated  
✅ `09:11:16` The tunnel's own backend answers through chisel (/api/e2e-idsurf/app/echo is a file of it)  

## Not hosted, not bound: the refusals; requests go down the tunnel

✅ `09:11:16` A route no installed plugin holds cannot be bound (400)  
✅ `09:11:16` Not hosted on the agent carrying the tunnel, the plugin cannot be bound (400)  
✅ `09:11:16` …Plugin 'e2e-idsurf' is not hosted on an agent — host it on the agent that carries this tunnel ('test-agent') first  
✅ `09:11:16` …the tunnel carries no binding  
✅ `09:11:16` Without a session: Authelia's redirect, as for any page of the tunnel  
✅ `09:11:16` …to the sign-in portal  
✅ `09:11:32` e2e40-viewer signed in from the visitor VM (password, TOTP)  
✅ `09:11:34` e2e40-norole signed in from the visitor VM  
✅ `09:11:34` Signed in: 200  
✅ `09:11:34` …from the tunnel's own backend: no user-surface location  
✅ `09:11:34` The viewer's session cookie, read from the visitor's jar  
✅ `09:11:34` Signed in with two other cookies around the session: the backend gets both, never authelia_session  
✅ `09:11:34` …the session first: the other alone  
✅ `09:11:35` …the session alone: no Cookie header at all  

## Approved and hosted on the tunnel's agent; bound, its users are let through

✅ `09:11:35` Approved: its agent half and identity block  
✅ `09:11:46` Hosted on test-agent ()  
✅ `09:12:06` The relay's health of the hosting is up  
✅ `09:12:06` Ready: its agent half's first complete sync ended at the head  
✅ `09:12:07` PUT /api/tunnels/c3fa6b05-6a35-4630-a369-9e19c6dc40d2/user-surface {route: e2e-idsurf}  
✅ `09:12:07` …bound  
✅ `09:12:07` …served at once: approved, declares identity, hosted by the tunnel's agent  
✅ `09:12:08` Binding it again changes nothing  
✅ `09:12:08` A public tunnel cannot be bound (400)  
✅ `09:12:08` …A public tunnel has no signed-in user to vouch for — make it authenticated or restricted first  
✅ `09:12:08` A second tunnel for the same route is refused (409)  
✅ `09:12:08` …user_surface_conflict  
✅ `09:12:08` The bound tunnel cannot be made public (409)  
✅ `09:12:08` …it stays authenticated  
✅ `09:12:09` Without a session: 401  
✅ `09:12:09` …JSON (unauthenticated) for the application to act on  
✅ `09:12:09` …never a redirect  
✅ `09:12:09` e2e40-viewer, before any entitlement: 403  
✅ `09:12:09` …not entitled  
✅ `09:12:09` e2e40-viewer entitled as viewer  
✅ `09:12:09` …an active member of the audience  

## Signed in with a role: the agent half sees the directory's user

✅ `09:12:09` GET /api/e2e-idsurf/app/echo as e2e40-viewer: 200  
✅ `09:12:09` The caller the panel signed: user, the directory's id, the username, the roles  
✅ `09:12:09` …for the agent half's /app/echo  
✅ `09:12:09` The application's Set-Cookie never reaches the browser  
✅ `09:12:09` …nor any X-Lamalibre-* header (the responder signature is the relay's)  
✅ `09:12:09` …every answer is a sandboxed document (CSP)  
✅ `09:12:09` …readable by the bound host's own pages only (CORP)  
✅ `09:12:09` …and no CORS header  
✅ `09:12:10` The agent half's projection holds e2e40-viewer (the feed delivered the entitlement)  
✅ `09:12:10` GET /api/e2e-idsurf/app/me: what the agent half's projection holds of them  
✅ `09:12:10` POST /api/e2e-idsurf/app/me: the agent half's own 405, signed, passes  
✅ `09:12:10` /api/e2e-idsurf/app/nothing: the agent half's own 404  
✅ `09:12:10` e2e40-norole, signed in without a role in the plugin: 403  
✅ `09:12:10` …not entitled  

## What a browser cannot do

✅ `09:12:10` A request another site started (Sec-Fetch-Site: cross-site), even a GET: 403  
✅ `09:12:10` …cross-site request refused  
✅ `09:12:11` POST without an Origin: 403  
✅ `09:12:11` …cross-origin request refused  
✅ `09:12:11` POST from a foreign Origin: 403  
✅ `09:12:11` POST from the bound host's Origin: forwarded  
✅ `09:12:11` …the agent half got the POST, its Origin and all 17 bytes  
✅ `09:13:39` The slow upload took longer than the assertion lives (87 s > 65 s)  
✅ `09:13:39` An upload slower than the assertion lives is forwarded: 200, not 401  
✅ `09:13:39` …the agent half got all 1048576 bytes  
✅ `09:13:39` Sent with its own X-Lamalibre-Relay-Assertion, Remote-User and X-Lamalibre-Caller: 200  
✅ `09:13:39` …the caller is still the one Gatekeeper vouched for  
✅ `09:13:39` …no Remote-User or relay assertion reached the agent half  
✅ `09:13:39` …while an ordinary header did  
✅ `09:13:39` The viewer's session cookie, read from the visitor's jar  
✅ `09:13:39` That cookie alone, sent as a header: 200  
✅ `09:13:39` authelia_session presented twice (twice): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `09:13:39` …unauthenticated  
✅ `09:13:40` authelia_session presented twice (empty-first): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `09:13:40` …unauthenticated  
✅ `09:13:40` authelia_session presented twice (planted-after): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `09:13:40` …unauthenticated  
✅ `09:13:40` On the host VM, Gatekeeper vouches for that session (/authz/user-surface/e2e40us.test.lamaste.local)  
✅ `09:13:40` Its assertion, sent to the panel's listener: 200  
✅ `09:13:40` …as e2e40-viewer  
✅ `09:13:40` The same assertion again: 401 — replay refused  
✅ `09:13:40` …unauthenticated  
✅ `09:13:41` An assertion for GET does not carry a POST (401)  
✅ `09:13:41` /api/e2e-idsurf/app/../app/echo: refused (403)  
✅ `09:13:41` /api/e2e-idsurf/app/./echo: refused (403)  
✅ `09:13:42` /api/e2e-idsurf/app/%2e/echo: refused (403)  
✅ `09:13:42` /api/e2e-idsurf/app/a%2fb: refused (403)  
✅ `09:13:42` /api/e2e-idsurf/app/a%5cb: refused (403)  
✅ `09:13:42` /api/e2e-idsurf/app/%252e%252e/echo: refused (403)  
✅ `09:13:42` The agent half saw none of them (its request log)  

## Restricted: a grant for the tunnel is needed too

✅ `09:13:43` The bound tunnel made restricted  
✅ `09:13:47` e2e40-viewer, entitled to the plugin but without a grant for the tunnel: 403  
✅ `09:13:47` e2e40-viewer granted the tunnel  
✅ `09:13:47` …200 with the grant  
✅ `09:13:49` The grant revoked, the tunnel authenticated again  
✅ `09:13:52` e2e40-viewer: 200 again  

## Unbound: the location is gone; bound again: served

✅ `09:13:53` DELETE /api/tunnels/c3fa6b05-6a35-4630-a369-9e19c6dc40d2/user-surface/e2e-idsurf  
✅ `09:13:53` …the tunnel carries no binding  
✅ `09:13:53` Signed in, /api/e2e-idsurf/app/echo reaches the tunnel's own backend again  
✅ `09:13:54` …and without a session Authelia redirects, as for any page of it  
✅ `09:13:55` Bound again: served at once (approved, hosted)  
✅ `09:13:58` e2e40-viewer: the agent half answers again  

## Disabled: refused at once

✅ `09:13:58` Gatekeeper vouches for e2e40-viewer's session once more  
✅ `09:13:59` e2e40-viewer disabled  
✅ `09:13:59` That assertion, still valid, sent to the panel: 403  
✅ `09:13:59` …This user is disabled  
✅ `09:14:00` From the visitor VM: 401 — Authelia ended the disabled user's session, or the panel refuses it  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `124` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `124` |

ℹ️ `09:14:00` Cleaning up test resources...  
