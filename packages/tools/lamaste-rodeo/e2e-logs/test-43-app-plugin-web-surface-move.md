# Lamaste E2E: 43 — App plugin web surface: the move from a bound tunnel (Three-VM)

> Started at `2026-12-18 22:40:52 UTC`


## Pre-flight

✅ `22:40:52` Onboarding is complete  
✅ `22:40:53` Agent test-agent is enrolled on the host  
✅ `22:40:53` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:40:53` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:40:53` Hosting agent: test-agent, relay domain test.lamaste.local, bound host e2e43mv.test.lamaste.local  
✅ `22:40:53` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `22:40:53` The visitor VM has oathtool (Authelia's second factor)  

## The plugin hosted; a restricted tunnel with its own backend, bound

✅ `22:40:54` Fixture built: @lamalibre/e2e-webmove-server with web tree m1  
✅ `22:41:03` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-webmove-server, @lamalibre/e2e-webmove-agent )  
✅ `22:41:03` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:41:04` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:41:04.389Z"})  
✅ `22:41:04` …through its own OIDC client  
✅ `22:41:05` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:41:06` User e2e43-viewer created  
✅ `22:41:08` User e2e43-outsider created — with a role, never the tunnel's grant  
✅ `22:41:12` Installed, approved and enabled @lamalibre/e2e-webmove-server@1.0.0  
✅ `22:41:23` Hosted on test-agent ()  
✅ `22:41:23` Ready: its agent half's first complete sync ended at the head  
✅ `22:41:24` Tunnel e2e43mv.test.lamaste.local: restricted  
✅ `22:41:28` The tunnel's own backend answers through chisel  
✅ `22:41:29` Bound as the plugin's user surface, served  
✅ `22:41:29` e2e43-viewer granted the tunnel  
✅ `22:41:29` e2e43-viewer entitled as viewer  
✅ `22:41:29` e2e43-outsider entitled as viewer  
✅ `22:41:29` …both active members of the audience  
✅ `22:41:29` No site, nothing offered: the tunnel is bound — moving is the way  
✅ `22:41:29` Creating a site beside it is refused (409 bound_to_tunnel)  

## Through the tunnel: its backend's shell, the agent half's API

✅ `22:42:03` e2e43-viewer signed in from the visitor VM  
✅ `22:42:04` e2e43-outsider signed in  
✅ `22:42:04` GET / as e2e43-viewer: the tunnel's own backend  
✅ `22:42:05` GET /api/e2e-webmove/app/echo: the agent half, through the binding  
✅ `22:42:05` e2e43-outsider, without the tunnel's grant: 403  

## The move: one reload, no moment without an answer

✅ `22:42:10` POST /api/plugins/e2e-webmove/web-surface/move {tunnelId}  
✅ `22:42:10` …the site on e2e43mv.test.lamaste.local, restricted as the tunnel was, served  
✅ `22:42:30` The probe ran its 25 seconds  
ℹ️ `22:42:30` Probe: 31×200 backend; 104×200 shell;   
✅ `22:42:30` Every answer during the move was a 200, from the backend or the shell  
✅ `22:42:30` …the tunnel's backend answered before it (31)  
✅ `22:42:30` …the relay's shell after it (104)  
✅ `22:42:30` …one switch, never back  

## After the move: the site serves; the tunnel kept, off and unbound

✅ `22:42:30` The tunnel stays, disabled and unbound  
✅ `22:42:30` Its vhost stays installed, unlinked — for a rollback by hand  
✅ `22:42:34` Its port grant is withdrawn: nothing answers on the host VM's port 18443  
✅ `22:42:34` The hosting is up again after the agent's tunnel client restarted  
✅ `22:42:34` Enabling the tunnel while the site holds its name: refused (400)  
✅ `22:42:34` …Domain 'e2e43mv.test.lamaste.local' is already served by a static site ('e2e43mv')  
✅ `22:42:34` The tunnel's grant was copied to the site  
✅ `22:42:34` GET / as e2e43-viewer: the relay's shell (tree m1)  
✅ `22:42:35` GET /api/e2e-webmove/app/echo: the agent half, from the site  
✅ `22:42:35` …as e2e43-viewer  
✅ `22:42:35` e2e43-outsider, still without the grant: 403 on the shell  
✅ `22:42:35` …and on the API  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `22:42:35` Cleaning up test resources...  
