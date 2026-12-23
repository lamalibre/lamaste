# Lamaste E2E: 51 — External members: a plugin's web surface and audience (Three-VM)

> Started at `2026-12-19 09:28:17 UTC`


## Pre-flight

✅ `09:28:18` Onboarding is complete  
✅ `09:28:18` Agent test-agent is enrolled on the host  
✅ `09:28:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:28:18` The agent VM's lamaste-agent has the apphost command  
✅ `09:28:18` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `09:28:19` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a member and an external member of B

✅ `09:28:20` Domain lamaste-second.local added (201)  
✅ `09:28:20` …pending until activated  
✅ `09:28:20` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:28:20` …the one required record is auth.lamaste-second.local  
✅ `09:28:21` lamaste-second.local is active  
✅ `09:28:23` User e2e51-member created, member of lamaste-second.local  
✅ `09:28:24` User e2e51-ext created, member of lamaste-second.local (external)  
✅ `09:28:24` e2e51-ext is an external member of B  

## The plugin installed, approved, hosted, moved to B

✅ `09:28:24` Fixture built: @lamalibre/e2e-xsurf-server (identity: viewer, editor; web surface e2e51web, tree v1)  
✅ `09:28:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xsurf-server, @lamalibre/e2e-xsurf-agent )  
✅ `09:28:34` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:28:35` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:28:35.222Z"})  
✅ `09:28:35` …through its own OIDC client  
✅ `09:28:39` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:28:44` Installed @lamalibre/e2e-xsurf-server@1.0.0  
✅ `09:28:44` Approved  
✅ `09:28:44` PUT /api/plugins/e2e-xsurf/domain {domain: B} (before any surface)  
✅ `09:28:45` …it belongs to B  
✅ `09:28:55` Hosted on test-agent ()  
✅ `09:29:09` The relay's health of the hosting is up  
✅ `09:29:09` Ready: its agent half's first complete sync ended at the head  

## Both entitled as viewers: an external member counts toward the audience

✅ `09:29:09` e2e51-member entitled as viewer  
✅ `09:29:09` e2e51-ext entitled as viewer  
✅ `09:29:10` The audience holds both, active, as viewers — e2e51-ext too  
✅ `09:29:10` …and the agent half's projection, pushed through the tunnel: the plugin knows e2e51-ext and their role  
✅ `09:29:10` …e2e51-ext: viewer  

## An authenticated web surface: the member, not the external member

✅ `09:29:12` POST /api/plugins/e2e-xsurf/web-surface {accessMode: authenticated}  
✅ `09:29:12` …the site e2e51web.lamaste-second.local, authenticated, on B  
✅ `09:29:12` …served  
✅ `09:29:15` e2e51-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:29:16` e2e51-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:29:17` e2e51-member: the shell (tree v1)  
✅ `09:29:17` e2e51-member: the API, as the directory's user with the viewer role  
✅ `09:29:17` e2e51-ext, entitled, on the authenticated shell: 403  
✅ `09:29:17` …the access-request page  
✅ `09:29:17` …not the domain refusal  
✅ `09:29:17` …never a redirect to a sign-in page  
✅ `09:29:17` …never the shell  
✅ `09:29:17` e2e51-ext, entitled, on the authenticated surface: GET /api/e2e-xsurf/app/echo 403  
✅ `09:29:17` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `09:29:17` …never a redirect  
✅ `09:29:18` users.yml names no host for e2e51-ext  

## A restricted web surface: the external member by the site's grant

✅ `09:29:20` POST /api/plugins/e2e-xsurf/web-surface {accessMode: restricted}  
✅ `09:29:20` …the site e2e51web.lamaste-second.local, restricted, on B  
✅ `09:29:20` …served  
✅ `09:29:20` e2e51-ext, without the site's grant, on the restricted shell: 403  
✅ `09:29:20` …the access-request page  
✅ `09:29:20` …not the domain refusal  
✅ `09:29:20` …never a redirect to a sign-in page  
✅ `09:29:20` e2e51-ext, without the site's grant: GET /api/e2e-xsurf/app/echo 403  
✅ `09:29:21` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `09:29:21` …never a redirect  
✅ `09:29:21` e2e51-member, a member without the site's grant, on the restricted shell: 403 (restricted names everyone)  
✅ `09:29:21` Granted site 01b408e1-cda8-4136-b9d8-6298a4d5a1a1 to user e2e51-ext  
✅ `09:29:21` users.yml gives e2e51-ext the site's hostname as a group  
✅ `09:29:21` e2e51-ext, granted: the shell — the same session  
✅ `09:29:21` e2e51-ext, granted: GET /api/e2e-xsurf/app/echo 200  
✅ `09:29:21` …the agent half sees the directory's user and their role  
✅ `09:29:22` The site's grant revoked  
✅ `09:29:22` users.yml takes the site's group from e2e51-ext  
✅ `09:29:22` e2e51-ext, the grant revoked: 403 on the shell  
✅ `09:29:22` e2e51-ext, the grant revoked: GET /api/e2e-xsurf/app/echo 403  
✅ `09:29:22` …JSON {error: forbidden} — granted access only, not 'not a member'  
✅ `09:29:22` …never a redirect  
✅ `09:29:22` Authelia was not restarted by the grant or its revocation  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `71` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `71` |

ℹ️ `09:29:22` Cleaning up test resources...  
