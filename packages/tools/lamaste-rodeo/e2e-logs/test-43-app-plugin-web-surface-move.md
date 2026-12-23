# Lamaste E2E: 43 — App plugin web surface: the move from a bound tunnel (Three-VM)

> Started at `2026-12-19 09:16:54 UTC`


## Pre-flight

✅ `09:16:54` Onboarding is complete  
✅ `09:16:54` Agent test-agent is enrolled on the host  
✅ `09:16:54` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:16:55` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:16:55` Hosting agent: test-agent, relay domain test.lamaste.local, bound host e2e43mv.test.lamaste.local  
✅ `09:16:55` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:16:55` The visitor VM has oathtool (Authelia's second factor)  

## The plugin hosted; a restricted tunnel with its own backend, bound

✅ `09:16:56` Fixture built: @lamalibre/e2e-webmove-server with web tree m1  
✅ `09:17:05` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-webmove-server, @lamalibre/e2e-webmove-agent )  
✅ `09:17:05` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:17:06` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:17:06.319Z"})  
✅ `09:17:06` …through its own OIDC client  
✅ `09:17:07` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:17:09` User e2e43-viewer created  
✅ `09:17:10` User e2e43-outsider created — with a role, never the tunnel's grant  
✅ `09:17:15` Installed, approved and enabled @lamalibre/e2e-webmove-server@1.0.0  
✅ `09:17:26` Hosted on test-agent ()  
✅ `09:17:26` Ready: its agent half's first complete sync ended at the head  
✅ `09:17:27` Tunnel e2e43mv.test.lamaste.local: restricted  
✅ `09:17:31` The tunnel's own backend answers through chisel  
✅ `09:17:32` Bound as the plugin's user surface, served  
✅ `09:17:32` e2e43-viewer granted the tunnel  
✅ `09:17:33` e2e43-viewer entitled as viewer  
✅ `09:17:33` e2e43-outsider entitled as viewer  
✅ `09:17:33` …both active members of the audience  
✅ `09:17:33` No site, nothing offered: the tunnel is bound — moving is the way  
✅ `09:17:33` Creating a site beside it is refused (409 bound_to_tunnel)  

## Through the tunnel: its backend's shell, the agent half's API

✅ `09:18:03` e2e43-viewer signed in from the visitor VM  
✅ `09:18:05` e2e43-outsider signed in  
✅ `09:18:05` GET / as e2e43-viewer: the tunnel's own backend  
✅ `09:18:05` GET /api/e2e-webmove/app/echo: the agent half, through the binding  
✅ `09:18:05` e2e43-outsider, without the tunnel's grant: 403  

## The move: one reload, no moment without an answer

✅ `09:18:11` POST /api/plugins/e2e-webmove/web-surface/move {tunnelId}  
✅ `09:18:11` …the site on e2e43mv.test.lamaste.local, restricted as the tunnel was, served  
✅ `09:18:31` The probe ran its 25 seconds  
ℹ️ `09:18:31` Probe: 38×200 backend; 124×200 shell;   
✅ `09:18:31` Every answer during the move was a 200, from the backend or the shell  
✅ `09:18:31` …the tunnel's backend answered before it (38)  
✅ `09:18:31` …the relay's shell after it (124)  
✅ `09:18:31` …one switch, never back  

## After the move: the site serves; the tunnel kept, off and unbound

✅ `09:18:31` The tunnel stays, disabled and unbound  
✅ `09:18:31` Its vhost stays installed, unlinked — for a rollback by hand  
✅ `09:18:35` Its port grant is withdrawn: nothing answers on the host VM's port 18443  
✅ `09:18:35` The hosting is up again after the agent's tunnel client restarted  
✅ `09:18:35` Enabling the tunnel while the site holds its name: refused (400)  
✅ `09:18:35` …Domain 'e2e43mv.test.lamaste.local' is already served by a static site ('e2e43mv')  
✅ `09:18:35` The tunnel's grant was copied to the site  
✅ `09:18:35` GET / as e2e43-viewer: the relay's shell (tree m1)  
✅ `09:18:36` GET /api/e2e-webmove/app/echo: the agent half, from the site  
✅ `09:18:36` …as e2e43-viewer  
✅ `09:18:36` e2e43-outsider, still without the grant: 403 on the shell  
✅ `09:18:36` …and on the API  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `09:18:36` Cleaning up test resources...  
