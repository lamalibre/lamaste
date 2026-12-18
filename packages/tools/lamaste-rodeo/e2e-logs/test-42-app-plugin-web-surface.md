# Lamaste E2E: 42 — App plugin web surface (Three-VM)

> Started at `2026-12-18 22:39:50 UTC`


## Pre-flight

✅ `22:39:51` Onboarding is complete  
✅ `22:39:51` Agent test-agent is enrolled on the host  
✅ `22:39:51` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:39:51` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:39:51` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e42web.test.lamaste.local  
✅ `22:39:51` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `22:39:51` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, the stand-in Feria, the users; the plugin installed, not approved

✅ `22:39:52` Fixture built: @lamalibre/e2e-websurf-server 1.0.0 with tree v1  
✅ `22:40:01` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-websurf-server, @lamalibre/e2e-websurf-agent )  
✅ `22:40:01` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:40:02` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:40:02.519Z"})  
✅ `22:40:02` …through its own OIDC client  
✅ `22:40:03` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:40:05` User e2e42-viewer created  
✅ `22:40:06` User e2e42-norole created — to hold no role in the plugin  
✅ `22:40:10` Installed @lamalibre/e2e-websurf-server@1.0.0  
✅ `22:40:10` Its web tree is part of what waits for approval — the digest of tree v1  
✅ `22:40:11` Not served, owns no site: not approved  
✅ `22:40:11` Offered: e2e42web, authenticated, free  
✅ `22:40:11` Nothing of it in the relay's tree store  

## Created: 503 until served; the sites API does not manage it

✅ `22:40:12` POST /api/plugins/e2e-websurf/web-surface  
✅ `22:40:12` …the site e2e42web.test.lamaste.local, authenticated  
✅ `22:40:12` A second one is refused (409 exists)  
✅ `22:40:12` Not approved yet: every request answered 503  
✅ `22:40:12` GET /api/sites lists it with its owner, not served  
✅ `22:40:12` PATCH /api/sites/14b54246-e33e-4643-8764-632ae2e096f8: refused (409)  
✅ `22:40:12` Its files are not listed through the sites API (409)  
✅ `22:40:13` …nor is it deleted there (409)  

## Approved and hosted: the approved tree served

✅ `22:40:13` Approved: its agent half, identity block and web tree  
✅ `22:40:13` The approval served tree v1 from the store (current → its digest)  
✅ `22:40:23` Hosted on test-agent ()  
✅ `22:40:23` Served: approved, hosted, its tree current  
✅ `22:40:23` Ready: its agent half's first complete sync ended at the head  
✅ `22:40:24` Without a session: a page goes to the login  
✅ `22:40:24` …the sign-in portal, back to e2e42web.test.lamaste.local  
✅ `22:40:24` …the API on the same host: a JSON 401, never a redirect  
✅ `22:40:33` e2e42-viewer signed in from the visitor VM  
✅ `22:40:35` e2e42-norole signed in  
✅ `22:40:35` e2e42-norole, without a role in the plugin: 403  
✅ `22:40:35` …the access-request page  
✅ `22:40:35` …never the shell  
✅ `22:40:35` e2e42-viewer entitled as viewer  
✅ `22:40:35` …an active member of the audience  

## Signed in with a role: the shell and the API, one session

✅ `22:40:35` GET / as e2e42-viewer: index.html of tree v1  
✅ `22:40:35` …under the web surface's CSP: nothing from another origin, no inline script  
✅ `22:40:35` …revalidated on every load (no-cache)  
✅ `22:40:35` …never framed  
✅ `22:40:35` …no other host learns from it whether the viewer may use the plugin  
✅ `22:40:35` Its script app-v1.js: 200  
✅ `22:40:35` A deep link is answered with the shell (index.html)  
✅ `22:40:35` POST / to the shell: 405 — GET and HEAD only  
✅ `22:40:36` A service worker's script: 404 — never registered from a plugin's site  
✅ `22:40:36` The API as a script source: 403 — code comes from the approved tree only  
✅ `22:40:36` GET /api/e2e-websurf/app/echo on the same host, the same session: 200  
✅ `22:40:36` …the agent half sees the directory's user and roles  
✅ `22:40:36` …an API answer keeps the user surface's own headers (CSP sandbox)  
✅ `22:40:36` …not the shell's  

## Deleted: the site, its vhost and its trees go

✅ `22:40:36` DELETE /api/plugins/e2e-websurf/web-surface  
✅ `22:40:36` The site is gone from GET /api/sites  
✅ `22:40:36` Its tree store is gone  
✅ `22:40:36` Its vhost is gone  
✅ `22:40:36` Nothing of the shell answers on e2e42web.test.lamaste.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `61` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `61` |

ℹ️ `22:40:36` Cleaning up test resources...  
