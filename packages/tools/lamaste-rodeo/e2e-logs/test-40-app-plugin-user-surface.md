# Lamaste E2E: 40 — App plugin user surface (Three-VM)

> Started at `2026-12-24 20:01:32 UTC`


## Pre-flight

✅ `20:01:33` Onboarding is complete  
✅ `20:01:33` Agent test-agent is enrolled on the host  
✅ `20:01:34` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:01:34` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:01:34` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local, bound host e2e40us.test.lamaste.local  
✅ `20:01:34` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:01:34` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `20:01:35` Fixture built: @lamalibre/e2e-idsurf-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `20:01:45` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idsurf-server, @lamalibre/e2e-idsurf-agent )  
✅ `20:01:45` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:01:46` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:01:46.474Z"})  
✅ `20:01:46` …through its own OIDC client  
✅ `20:01:47` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:01:49` User e2e40-viewer created  
✅ `20:01:50` User e2e40-norole created — to hold no role in the plugin  
✅ `20:01:50` Both have a directory id  
✅ `20:01:54` Installed @lamalibre/e2e-idsurf-server@1.0.0  
✅ `20:01:54` …its identity block waits for approval  
✅ `20:01:54` Hosting it is refused until it is approved (409)  
✅ `20:01:54` …hooks_not_approved  

## An authenticated app tunnel with its own backend, and two others

✅ `20:01:58` Tunnel e2e40us.test.lamaste.local: authenticated, carried by test-agent  
✅ `20:02:01` Tunnel e2e40pub: public  
✅ `20:02:03` Tunnel e2e40two: authenticated  
✅ `20:02:07` The tunnel's own backend answers through chisel (/api/e2e-idsurf/app/echo is a file of it)  

## Not hosted, not bound: the refusals; requests go down the tunnel

✅ `20:02:07` A route no installed plugin holds cannot be bound (400)  
✅ `20:02:07` Not hosted on the agent carrying the tunnel, the plugin cannot be bound (400)  
✅ `20:02:07` …Plugin 'e2e-idsurf' is not hosted on an agent — host it on the agent that carries this tunnel ('test-agent') first  
✅ `20:02:07` …the tunnel carries no binding  
✅ `20:02:07` Without a session: Authelia's redirect, as for any page of the tunnel  
✅ `20:02:07` …to the sign-in portal  
✅ `20:02:33` e2e40-viewer signed in from the visitor VM (password, TOTP)  
✅ `20:02:40` e2e40-norole signed in from the visitor VM  
✅ `20:02:40` Signed in: 200  
✅ `20:02:40` …from the tunnel's own backend: no user-surface location  
✅ `20:02:40` The viewer's session cookie, read from the visitor's jar  
✅ `20:02:41` Signed in with two other cookies around the session: the backend gets both, never authelia_session  
✅ `20:02:42` …the session first: the other alone  
✅ `20:02:46` …the session alone: no Cookie header at all  

## Approved and hosted on the tunnel's agent; bound, its users are let through

✅ `20:02:47` Approved: its agent half and identity block  
✅ `20:02:57` Hosted on test-agent ()  
✅ `20:03:17` The relay's health of the hosting is up  
✅ `20:03:18` Ready: its agent half's first complete sync ended at the head  
✅ `20:03:21` PUT /api/tunnels/67a8de7d-06b3-4fc0-8214-ffd6b4a054e9/user-surface {route: e2e-idsurf}  
✅ `20:03:21` …bound  
✅ `20:03:21` …served at once: approved, declares identity, hosted by the tunnel's agent  
✅ `20:03:21` Binding it again changes nothing  
✅ `20:03:21` A public tunnel cannot be bound (400)  
✅ `20:03:21` …A public tunnel has no signed-in user to vouch for — make it authenticated or restricted first  
✅ `20:03:21` A second tunnel for the same route is refused (409)  
✅ `20:03:21` …user_surface_conflict  
✅ `20:03:21` The bound tunnel cannot be made public (409)  
✅ `20:03:21` …it stays authenticated  
✅ `20:03:21` Without a session: 401  
✅ `20:03:22` …JSON (unauthenticated) for the application to act on  
✅ `20:03:22` …never a redirect  
✅ `20:03:22` e2e40-viewer, before any entitlement: 403  
✅ `20:03:22` …not entitled  
✅ `20:03:22` e2e40-viewer entitled as viewer  
✅ `20:03:22` …an active member of the audience  

## Signed in with a role: the agent half sees the directory's user

✅ `20:03:22` GET /api/e2e-idsurf/app/echo as e2e40-viewer: 200  
✅ `20:03:22` The caller the panel signed: user, the directory's id, the username, the roles  
✅ `20:03:22` …for the agent half's /app/echo  
✅ `20:03:22` The application's Set-Cookie never reaches the browser  
✅ `20:03:22` …nor any X-Lamalibre-* header (the responder signature is the relay's)  
✅ `20:03:22` …every answer is a sandboxed document (CSP)  
✅ `20:03:22` …readable by the bound host's own pages only (CORP)  
✅ `20:03:22` …and no CORS header  
✅ `20:03:22` The agent half's projection holds e2e40-viewer (the feed delivered the entitlement)  
✅ `20:03:23` GET /api/e2e-idsurf/app/me: what the agent half's projection holds of them  
✅ `20:03:23` POST /api/e2e-idsurf/app/me: the agent half's own 405, signed, passes  
✅ `20:03:23` /api/e2e-idsurf/app/nothing: the agent half's own 404  
✅ `20:03:23` e2e40-norole, signed in without a role in the plugin: 403  
✅ `20:03:23` …not entitled  

## What a browser cannot do

✅ `20:03:23` A request another site started (Sec-Fetch-Site: cross-site), even a GET: 403  
✅ `20:03:23` …cross-site request refused  
✅ `20:03:23` POST without an Origin: 403  
✅ `20:03:23` …cross-origin request refused  
✅ `20:03:23` POST from a foreign Origin: 403  
✅ `20:03:24` POST from the bound host's Origin: forwarded  
✅ `20:03:24` …the agent half got the POST, its Origin and all 17 bytes  
✅ `20:04:52` The slow upload took longer than the assertion lives (88 s > 65 s)  
✅ `20:04:52` An upload slower than the assertion lives is forwarded: 200, not 401  
✅ `20:04:52` …the agent half got all 1048576 bytes  
✅ `20:04:52` Sent with its own X-Lamalibre-Relay-Assertion, Remote-User and X-Lamalibre-Caller: 200  
✅ `20:04:52` …the caller is still the one Gatekeeper vouched for  
✅ `20:04:52` …no Remote-User or relay assertion reached the agent half  
✅ `20:04:52` …while an ordinary header did  
✅ `20:04:52` The viewer's session cookie, read from the visitor's jar  
✅ `20:04:52` That cookie alone, sent as a header: 200  
✅ `20:04:52` authelia_session presented twice (twice): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `20:04:53` …unauthenticated  
✅ `20:04:53` authelia_session presented twice (empty-first): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `20:04:53` …unauthenticated  
✅ `20:04:53` authelia_session presented twice (planted-after): 401 — Gatekeeper does not guess which one Authelia would read  
✅ `20:04:53` …unauthenticated  
✅ `20:04:53` On the host VM, Gatekeeper vouches for that session (/authz/user-surface/e2e40us.test.lamaste.local)  
✅ `20:04:53` Its assertion, sent to the panel's listener: 200  
✅ `20:04:53` …as e2e40-viewer  
✅ `20:04:53` The same assertion again: 401 — replay refused  
✅ `20:04:53` …unauthenticated  
✅ `20:04:53` An assertion for GET does not carry a POST (401)  
✅ `20:04:54` /api/e2e-idsurf/app/../app/echo: refused (403)  
✅ `20:04:54` /api/e2e-idsurf/app/./echo: refused (403)  
✅ `20:04:54` /api/e2e-idsurf/app/%2e/echo: refused (403)  
✅ `20:04:54` /api/e2e-idsurf/app/a%2fb: refused (403)  
✅ `20:04:54` /api/e2e-idsurf/app/a%5cb: refused (403)  
✅ `20:04:54` /api/e2e-idsurf/app/%252e%252e/echo: refused (403)  
✅ `20:04:55` The agent half saw none of them (its request log)  

## Restricted: a grant for the tunnel is needed too

✅ `20:04:56` The bound tunnel made restricted  
✅ `20:04:59` e2e40-viewer, entitled to the plugin but without a grant for the tunnel: 403  
✅ `20:04:59` e2e40-viewer granted the tunnel  
✅ `20:04:59` …200 with the grant  
✅ `20:05:02` The grant revoked, the tunnel authenticated again  
✅ `20:05:06` e2e40-viewer: 200 again  

## Unbound: the location is gone; bound again: served

✅ `20:05:17` DELETE /api/tunnels/67a8de7d-06b3-4fc0-8214-ffd6b4a054e9/user-surface/e2e-idsurf  
✅ `20:05:17` …the tunnel carries no binding  
✅ `20:05:17` Signed in, /api/e2e-idsurf/app/echo reaches the tunnel's own backend again  
✅ `20:05:17` …and without a session Authelia redirects, as for any page of it  
✅ `20:05:18` Bound again: served at once (approved, hosted)  
✅ `20:05:19` e2e40-viewer: the agent half answers again  

## Disabled: refused at once

✅ `20:05:20` Gatekeeper vouches for e2e40-viewer's session once more  
✅ `20:05:21` e2e40-viewer disabled  
✅ `20:05:21` That assertion, still valid, sent to the panel: 403  
✅ `20:05:21` …This user is disabled  
✅ `20:05:21` From the visitor VM: 401 — Authelia ended the disabled user's session, or the panel refuses it  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `124` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `124` |

ℹ️ `20:05:21` Cleaning up test resources...  
