# Lamaste E2E: 42 — App plugin web surface (Three-VM)

> Started at `2026-12-24 20:07:10 UTC`


## Pre-flight

✅ `20:07:10` Onboarding is complete  
✅ `20:07:10` Agent test-agent is enrolled on the host  
✅ `20:07:10` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:07:10` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:07:10` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e42web.test.lamaste.local  
✅ `20:07:11` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:07:11` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `20:07:12` Fixture built: @lamalibre/e2e-websurf-server 1.0.0 with tree v1  
✅ `20:07:21` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-websurf-server, @lamalibre/e2e-websurf-agent )  
✅ `20:07:21` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:07:22` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:07:22.237Z"})  
✅ `20:07:22` …through its own OIDC client  
✅ `20:07:23` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:07:24` User e2e42-viewer created  
✅ `20:07:26` User e2e42-norole created — to hold no role in the plugin  
✅ `20:07:33` Installed @lamalibre/e2e-websurf-server@1.0.0  
✅ `20:07:33` Its web tree is part of what waits for approval — the digest of tree v1  
✅ `20:07:33` Not served, owns no site: not approved  
✅ `20:07:33` Offered: e2e42web, authenticated, free  
✅ `20:07:33` Nothing of it in the relay's tree store  

## Created: 503 until served; the sites API does not manage it

✅ `20:07:35` POST /api/plugins/e2e-websurf/web-surface  
✅ `20:07:35` …the site e2e42web.test.lamaste.local, authenticated  
✅ `20:07:35` A second one is refused (409 exists)  
✅ `20:07:35` Not approved yet: every request answered 503  
✅ `20:07:35` GET /api/sites lists it with its owner, not served  
✅ `20:07:35` PATCH /api/sites/1175d38c-81ff-4e0e-98b1-959fd6e9e8a6: refused (409)  
✅ `20:07:36` Its files are not listed through the sites API (409)  
✅ `20:07:36` …nor is it deleted there (409)  

## Approved and hosted: the approved tree served

✅ `20:07:36` Approved: its agent half, identity block and web tree  
✅ `20:07:36` The approval served tree v1 from the store (current → its digest)  
✅ `20:07:47` Hosted on test-agent ()  
✅ `20:07:47` Served: approved, hosted, its tree current  
✅ `20:07:47` Ready: its agent half's first complete sync ended at the head  
✅ `20:07:47` Without a session: a page goes to the login  
✅ `20:07:47` …the sign-in portal, back to e2e42web.test.lamaste.local  
✅ `20:07:47` …the API on the same host: a JSON 401, never a redirect  
✅ `20:08:02` e2e42-viewer signed in from the visitor VM  
✅ `20:08:04` e2e42-norole signed in  
✅ `20:08:04` e2e42-norole, without a role in the plugin: 403  
✅ `20:08:04` …the access-request page  
✅ `20:08:04` …never the shell  
✅ `20:08:04` e2e42-viewer entitled as viewer  
✅ `20:08:04` …an active member of the audience  

## Signed in with a role: the shell and the API, one session

✅ `20:08:05` GET / as e2e42-viewer: index.html of tree v1  
✅ `20:08:05` …under the web surface's CSP: nothing from another origin, no inline script  
✅ `20:08:05` …revalidated on every load (no-cache)  
✅ `20:08:05` …never framed  
✅ `20:08:05` …no other host learns from it whether the viewer may use the plugin  
✅ `20:08:05` Its script app-v1.js: 200  
✅ `20:08:05` A deep link is answered with the shell (index.html)  
✅ `20:08:05` POST / to the shell: 405 — GET and HEAD only  
✅ `20:08:05` A service worker's script: 404 — never registered from a plugin's site  
✅ `20:08:05` The API as a script source: 403 — code comes from the approved tree only  
✅ `20:08:05` GET /api/e2e-websurf/app/echo on the same host, the same session: 200  
✅ `20:08:05` …the agent half sees the directory's user and roles  
✅ `20:08:05` …an API answer keeps the user surface's own headers (CSP sandbox)  
✅ `20:08:05` …not the shell's  

## Deleted: the site, its vhost and its trees go

✅ `20:08:06` DELETE /api/plugins/e2e-websurf/web-surface  
✅ `20:08:06` The site is gone from GET /api/sites  
✅ `20:08:06` Its tree store is gone  
✅ `20:08:06` Its vhost is gone  
✅ `20:08:06` Nothing of the shell answers on e2e42web.test.lamaste.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `61` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `61` |

ℹ️ `20:08:06` Cleaning up test resources...  
