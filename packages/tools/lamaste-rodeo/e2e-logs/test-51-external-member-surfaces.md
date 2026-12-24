# Lamaste E2E: 51 — External members: a plugin's web surface and audience (Three-VM)

> Started at `2026-12-24 20:19:21 UTC`


## Pre-flight

✅ `20:19:21` Onboarding is complete  
✅ `20:19:21` Agent test-agent is enrolled on the host  
✅ `20:19:21` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:19:21` The agent VM's lamaste-agent has the apphost command  
✅ `20:19:21` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:19:22` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a member and an external member of B

✅ `20:19:22` Domain lamaste-second.local added (201)  
✅ `20:19:22` …pending until activated  
✅ `20:19:22` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:19:22` …the one required record is auth.lamaste-second.local  
✅ `20:19:24` lamaste-second.local is active  
✅ `20:19:25` User e2e51-member created, member of lamaste-second.local  
✅ `20:19:27` User e2e51-ext created, member of lamaste-second.local (external)  
✅ `20:19:27` e2e51-ext is an external member of B  

## The plugin installed, approved, hosted, moved to B

✅ `20:19:27` Fixture built: @lamalibre/e2e-xsurf-server (identity: viewer, editor; web surface e2e51web, tree v1)  
✅ `20:19:36` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xsurf-server, @lamalibre/e2e-xsurf-agent )  
✅ `20:19:36` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:19:37` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:19:37.446Z"})  
✅ `20:19:37` …through its own OIDC client  
✅ `20:19:41` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:19:46` Installed @lamalibre/e2e-xsurf-server@1.0.0  
✅ `20:19:46` Approved  
✅ `20:19:46` PUT /api/plugins/e2e-xsurf/domain {domain: B} (before any surface)  
✅ `20:19:46` …it belongs to B  
✅ `20:19:57` Hosted on test-agent ()  
✅ `20:20:11` The relay's health of the hosting is up  
✅ `20:20:11` Ready: its agent half's first complete sync ended at the head  

## Both entitled as viewers: an external member counts toward the audience

✅ `20:20:11` e2e51-member entitled as viewer  
✅ `20:20:11` e2e51-ext entitled as viewer  
✅ `20:20:11` The audience holds both, active, as viewers — e2e51-ext too  
✅ `20:20:11` …and the agent half's projection, pushed through the tunnel: the plugin knows e2e51-ext and their role  
✅ `20:20:12` …e2e51-ext: viewer  

## An authenticated web surface: the member, not the external member

✅ `20:20:14` POST /api/plugins/e2e-xsurf/web-surface {accessMode: authenticated}  
✅ `20:20:14` …the site e2e51web.lamaste-second.local, authenticated, on B  
✅ `20:20:14` …served  
✅ `20:20:16` e2e51-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:20:18` e2e51-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:20:18` e2e51-member: the shell (tree v1)  
✅ `20:20:18` e2e51-member: the API, as the directory's user with the viewer role  
✅ `20:20:19` e2e51-ext, entitled, on the authenticated shell: 403  
✅ `20:20:19` …the access-request page  
✅ `20:20:19` …not the domain refusal  
✅ `20:20:19` …never a redirect to a sign-in page  
✅ `20:20:19` …never the shell  
✅ `20:20:19` e2e51-ext, entitled, on the authenticated surface: GET /api/e2e-xsurf/app/echo 403  
✅ `20:20:19` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `20:20:19` …never a redirect  
✅ `20:20:19` users.yml names no host for e2e51-ext  

## A restricted web surface: the external member by the site's grant

✅ `20:20:21` POST /api/plugins/e2e-xsurf/web-surface {accessMode: restricted}  
✅ `20:20:21` …the site e2e51web.lamaste-second.local, restricted, on B  
✅ `20:20:21` …served  
✅ `20:20:21` e2e51-ext, without the site's grant, on the restricted shell: 403  
✅ `20:20:21` …the access-request page  
✅ `20:20:21` …not the domain refusal  
✅ `20:20:21` …never a redirect to a sign-in page  
✅ `20:20:21` e2e51-ext, without the site's grant: GET /api/e2e-xsurf/app/echo 403  
✅ `20:20:21` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `20:20:21` …never a redirect  
✅ `20:20:21` e2e51-member, a member without the site's grant, on the restricted shell: 403 (restricted names everyone)  
✅ `20:20:22` Granted site f889e555-849f-4c2f-a314-660ae841b26b to user e2e51-ext  
✅ `20:20:22` users.yml gives e2e51-ext the site's hostname as a group  
✅ `20:20:22` e2e51-ext, granted: the shell — the same session  
✅ `20:20:22` e2e51-ext, granted: GET /api/e2e-xsurf/app/echo 200  
✅ `20:20:22` …the agent half sees the directory's user and their role  
✅ `20:20:22` The site's grant revoked  
✅ `20:20:22` users.yml takes the site's group from e2e51-ext  
✅ `20:20:23` e2e51-ext, the grant revoked: 403 on the shell  
✅ `20:20:23` e2e51-ext, the grant revoked: GET /api/e2e-xsurf/app/echo 403  
✅ `20:20:23` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `20:20:23` …never a redirect  
✅ `20:20:23` Authelia was not restarted by the grant or its revocation  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `71` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `71` |

ℹ️ `20:20:23` Cleaning up test resources...  
