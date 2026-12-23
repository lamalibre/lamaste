# Lamaste E2E: 42 — App plugin web surface (Three-VM)

> Started at `2026-12-19 09:15:51 UTC`


## Pre-flight

✅ `09:15:51` Onboarding is complete  
✅ `09:15:51` Agent test-agent is enrolled on the host  
✅ `09:15:52` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:15:52` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:15:52` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e42web.test.lamaste.local  
✅ `09:15:52` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:15:52` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `09:15:53` Fixture built: @lamalibre/e2e-websurf-server 1.0.0 with tree v1  
✅ `09:16:02` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-websurf-server, @lamalibre/e2e-websurf-agent )  
✅ `09:16:03` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:16:04` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:16:04.122Z"})  
✅ `09:16:04` …through its own OIDC client  
✅ `09:16:05` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:16:07` User e2e42-viewer created  
✅ `09:16:09` User e2e42-norole created — to hold no role in the plugin  
✅ `09:16:13` Installed @lamalibre/e2e-websurf-server@1.0.0  
✅ `09:16:13` Its web tree is part of what waits for approval — the digest of tree v1  
✅ `09:16:13` Not served, owns no site: not approved  
✅ `09:16:13` Offered: e2e42web, authenticated, free  
✅ `09:16:14` Nothing of it in the relay's tree store  

## Created: 503 until served; the sites API does not manage it

✅ `09:16:15` POST /api/plugins/e2e-websurf/web-surface  
✅ `09:16:15` …the site e2e42web.test.lamaste.local, authenticated  
✅ `09:16:15` A second one is refused (409 exists)  
✅ `09:16:15` Not approved yet: every request answered 503  
✅ `09:16:15` GET /api/sites lists it with its owner, not served  
✅ `09:16:15` PATCH /api/sites/9228b91e-e56e-4903-9952-44272f7b646f: refused (409)  
✅ `09:16:16` Its files are not listed through the sites API (409)  
✅ `09:16:16` …nor is it deleted there (409)  

## Approved and hosted: the approved tree served

✅ `09:16:16` Approved: its agent half, identity block and web tree  
✅ `09:16:16` The approval served tree v1 from the store (current → its digest)  
✅ `09:16:27` Hosted on test-agent ()  
✅ `09:16:27` Served: approved, hosted, its tree current  
✅ `09:16:27` Ready: its agent half's first complete sync ended at the head  
✅ `09:16:27` Without a session: a page goes to the login  
✅ `09:16:27` …the sign-in portal, back to e2e42web.test.lamaste.local  
✅ `09:16:28` …the API on the same host: a JSON 401, never a redirect  
✅ `09:16:33` e2e42-viewer signed in from the visitor VM  
✅ `09:16:35` e2e42-norole signed in  
✅ `09:16:35` e2e42-norole, without a role in the plugin: 403  
✅ `09:16:35` …the access-request page  
✅ `09:16:35` …never the shell  
✅ `09:16:35` e2e42-viewer entitled as viewer  
✅ `09:16:35` …an active member of the audience  

## Signed in with a role: the shell and the API, one session

✅ `09:16:35` GET / as e2e42-viewer: index.html of tree v1  
✅ `09:16:35` …under the web surface's CSP: nothing from another origin, no inline script  
✅ `09:16:35` …revalidated on every load (no-cache)  
✅ `09:16:35` …never framed  
✅ `09:16:35` …no other host learns from it whether the viewer may use the plugin  
✅ `09:16:35` Its script app-v1.js: 200  
✅ `09:16:36` A deep link is answered with the shell (index.html)  
✅ `09:16:36` POST / to the shell: 405 — GET and HEAD only  
✅ `09:16:36` A service worker's script: 404 — never registered from a plugin's site  
✅ `09:16:36` The API as a script source: 403 — code comes from the approved tree only  
✅ `09:16:36` GET /api/e2e-websurf/app/echo on the same host, the same session: 200  
✅ `09:16:36` …the agent half sees the directory's user and roles  
✅ `09:16:36` …an API answer keeps the user surface's own headers (CSP sandbox)  
✅ `09:16:36` …not the shell's  

## Deleted: the site, its vhost and its trees go

✅ `09:16:36` DELETE /api/plugins/e2e-websurf/web-surface  
✅ `09:16:37` The site is gone from GET /api/sites  
✅ `09:16:37` Its tree store is gone  
✅ `09:16:37` Its vhost is gone  
✅ `09:16:37` Nothing of the shell answers on e2e42web.test.lamaste.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `61` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `61` |

ℹ️ `09:16:37` Cleaning up test resources...  
