# Lamaste E2E: 51 — External members: a plugin's web surface and audience (Three-VM)

> Started at `2026-12-18 22:51:28 UTC`


## Pre-flight

✅ `22:51:28` Onboarding is complete  
✅ `22:51:29` Agent test-agent is enrolled on the host  
✅ `22:51:29` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:51:29` The agent VM's lamaste-agent has the apphost command  
✅ `22:51:29` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `22:51:29` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a member and an external member of B

✅ `22:51:30` Domain lamaste-second.local added (201)  
✅ `22:51:30` …pending until activated  
✅ `22:51:30` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:51:30` …the one required record is auth.lamaste-second.local  
✅ `22:51:31` lamaste-second.local is active  
✅ `22:51:32` User e2e51-member created, member of lamaste-second.local  
✅ `22:51:34` User e2e51-ext created, member of lamaste-second.local (external)  
✅ `22:51:34` e2e51-ext is an external member of B  

## The plugin installed, approved, hosted, moved to B

✅ `22:51:34` Fixture built: @lamalibre/e2e-xsurf-server (identity: viewer, editor; web surface e2e51web, tree v1)  
✅ `22:51:43` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xsurf-server, @lamalibre/e2e-xsurf-agent )  
✅ `22:51:43` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:51:44` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:51:44.501Z"})  
✅ `22:51:44` …through its own OIDC client  
✅ `22:51:48` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:51:53` Installed @lamalibre/e2e-xsurf-server@1.0.0  
✅ `22:51:53` Approved  
✅ `22:51:53` PUT /api/plugins/e2e-xsurf/domain {domain: B} (before any surface)  
✅ `22:51:53` …it belongs to B  
✅ `22:52:04` Hosted on test-agent ()  
✅ `22:52:21` The relay's health of the hosting is up  
✅ `22:52:21` Ready: its agent half's first complete sync ended at the head  

## Both entitled as viewers: an external member counts toward the audience

✅ `22:52:21` e2e51-member entitled as viewer  
✅ `22:52:21` e2e51-ext entitled as viewer  
✅ `22:52:21` The audience holds both, active, as viewers — e2e51-ext too  
✅ `22:52:21` …and the agent half's projection, pushed through the tunnel: the plugin knows e2e51-ext and their role  
✅ `22:52:21` …e2e51-ext: viewer  

## An authenticated web surface: the member, not the external member

✅ `22:52:23` POST /api/plugins/e2e-xsurf/web-surface {accessMode: authenticated}  
✅ `22:52:23` …the site e2e51web.lamaste-second.local, authenticated, on B  
✅ `22:52:23` …served  
✅ `22:52:26` e2e51-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:52:27` e2e51-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:52:28` e2e51-member: the shell (tree v1)  
✅ `22:52:28` e2e51-member: the API, as the directory's user with the viewer role  
✅ `22:52:28` e2e51-ext, entitled, on the authenticated shell: 403  
✅ `22:52:28` …the access-request page  
✅ `22:52:28` …not the domain refusal  
✅ `22:52:28` …never a redirect to a sign-in page  
✅ `22:52:28` …never the shell  
✅ `22:52:28` e2e51-ext, entitled, on the authenticated surface: GET /api/e2e-xsurf/app/echo 403  
✅ `22:52:28` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `22:52:28` …never a redirect  
✅ `22:52:28` users.yml names no host for e2e51-ext  

## A restricted web surface: the external member by the site's grant

✅ `22:52:30` POST /api/plugins/e2e-xsurf/web-surface {accessMode: restricted}  
✅ `22:52:30` …the site e2e51web.lamaste-second.local, restricted, on B  
✅ `22:52:30` …served  
✅ `22:52:30` e2e51-ext, without the site's grant, on the restricted shell: 403  
✅ `22:52:30` …the access-request page  
✅ `22:52:30` …not the domain refusal  
✅ `22:52:30` …never a redirect to a sign-in page  
✅ `22:52:30` e2e51-ext, without the site's grant: GET /api/e2e-xsurf/app/echo 403  
✅ `22:52:30` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `22:52:30` …never a redirect  
✅ `22:52:31` e2e51-member, a member without the site's grant, on the restricted shell: 403 (restricted names everyone)  
✅ `22:52:31` Granted site 8988b8c9-ee78-45f9-8431-bf097764729e to user e2e51-ext  
✅ `22:52:31` users.yml gives e2e51-ext the site's hostname as a group  
✅ `22:52:31` e2e51-ext, granted: the shell — the same session  
✅ `22:52:31` e2e51-ext, granted: GET /api/e2e-xsurf/app/echo 200  
✅ `22:52:31` …the agent half sees the directory's user and their role  
✅ `22:52:31` The site's grant revoked  
✅ `22:52:32` users.yml takes the site's group from e2e51-ext  
✅ `22:52:32` e2e51-ext, the grant revoked: 403 on the shell  
✅ `22:52:32` e2e51-ext, the grant revoked: GET /api/e2e-xsurf/app/echo 403  
✅ `22:52:32` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `22:52:32` …never a redirect  
✅ `22:52:32` Authelia was not restarted by the grant or its revocation  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `71` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `71` |

ℹ️ `22:52:32` Cleaning up test resources...  
