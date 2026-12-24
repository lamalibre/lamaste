# Lamaste E2E: 43 — App plugin web surface: the move from a bound tunnel (Three-VM)

> Started at `2026-12-24 20:08:22 UTC`


## Pre-flight

✅ `20:08:22` Onboarding is complete  
✅ `20:08:23` Agent test-agent is enrolled on the host  
✅ `20:08:23` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:08:23` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:08:23` Hosting agent: test-agent, relay domain test.lamaste.local, bound host e2e43mv.test.lamaste.local  
✅ `20:08:23` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:08:23` The visitor VM has oathtool (Authelia's second factor)  

## The plugin hosted; a restricted tunnel with its own backend, bound

✅ `20:08:24` Fixture built: @lamalibre/e2e-webmove-server with web tree m1  
✅ `20:08:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-webmove-server, @lamalibre/e2e-webmove-agent )  
✅ `20:08:33` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:08:34` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:08:34.509Z"})  
✅ `20:08:34` …through its own OIDC client  
✅ `20:08:35` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:08:37` User e2e43-viewer created  
✅ `20:08:38` User e2e43-outsider created — with a role, never the tunnel's grant  
✅ `20:08:42` Installed, approved and enabled @lamalibre/e2e-webmove-server@1.0.0  
✅ `20:08:53` Hosted on test-agent ()  
✅ `20:08:53` Ready: its agent half's first complete sync ended at the head  
✅ `20:08:54` Tunnel e2e43mv.test.lamaste.local: restricted  
✅ `20:08:58` The tunnel's own backend answers through chisel  
✅ `20:09:00` Bound as the plugin's user surface, served  
✅ `20:09:00` e2e43-viewer granted the tunnel  
✅ `20:09:00` e2e43-viewer entitled as viewer  
✅ `20:09:00` e2e43-outsider entitled as viewer  
✅ `20:09:00` …both active members of the audience  
✅ `20:09:01` No site, nothing offered: the tunnel is bound — moving is the way  
✅ `20:09:01` Creating a site beside it is refused (409 bound_to_tunnel)  

## Through the tunnel: its backend's shell, the agent half's API

✅ `20:09:33` e2e43-viewer signed in from the visitor VM  
✅ `20:09:35` e2e43-outsider signed in  
✅ `20:09:35` GET / as e2e43-viewer: the tunnel's own backend  
✅ `20:09:35` GET /api/e2e-webmove/app/echo: the agent half, through the binding  
✅ `20:09:35` e2e43-outsider, without the tunnel's grant: 403  

## The move: one reload, no moment without an answer

✅ `20:09:41` POST /api/plugins/e2e-webmove/web-surface/move {tunnelId}  
✅ `20:09:41` …the site on e2e43mv.test.lamaste.local, restricted as the tunnel was, served  
✅ `20:10:00` The probe ran its 25 seconds  
ℹ️ `20:10:00` Probe: 27×200 backend; 81×200 shell;   
✅ `20:10:00` Every answer during the move was a 200, from the backend or the shell  
✅ `20:10:00` …the tunnel's backend answered before it (27)  
✅ `20:10:00` …the relay's shell after it (81)  
✅ `20:10:00` …one switch, never back  

## After the move: the site serves; the tunnel kept, off and unbound

✅ `20:10:01` The tunnel stays, disabled and unbound  
✅ `20:10:01` Its vhost stays installed, unlinked — for a rollback by hand  
✅ `20:10:04` Its port grant is withdrawn: nothing answers on the host VM's port 18443  
✅ `20:10:04` The hosting is up again after the agent's tunnel client restarted  
✅ `20:10:05` Enabling the tunnel while the site holds its name: refused (400)  
✅ `20:10:05` …Domain 'e2e43mv.test.lamaste.local' is already served by a static site ('e2e43mv')  
✅ `20:10:05` The tunnel's grant was copied to the site  
✅ `20:10:05` GET / as e2e43-viewer: the relay's shell (tree m1)  
✅ `20:10:05` GET /api/e2e-webmove/app/echo: the agent half, from the site  
✅ `20:10:05` …as e2e43-viewer  
✅ `20:10:05` e2e43-outsider, still without the grant: 403 on the shell  
✅ `20:10:05` …and on the API  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `20:10:05` Cleaning up test resources...  
