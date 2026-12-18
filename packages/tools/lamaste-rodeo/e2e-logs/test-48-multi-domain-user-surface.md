# Lamaste E2E: 48 — Multi-domain relay: a plugin's user surface on another domain (Three-VM)

> Started at `2026-12-18 22:49:13 UTC`


## Pre-flight

✅ `22:49:13` Onboarding is complete  
✅ `22:49:13` Agent test-agent is enrolled on the host  
✅ `22:49:13` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:49:13` The agent VM's lamaste-agent has the apphost command  
✅ `22:49:13` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `22:49:14` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a member of A and a customer of B; the plugin installed on A

✅ `22:49:14` Domain lamaste-second.local added (201)  
✅ `22:49:14` …pending until activated  
✅ `22:49:14` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:49:14` …the one required record is auth.lamaste-second.local  
✅ `22:49:16` lamaste-second.local is active  
✅ `22:49:17` User e2e48-member created, member of test.lamaste.local  
✅ `22:49:19` User e2e48-cust created, member of lamaste-second.local  
✅ `22:49:19` Both have a directory id  
✅ `22:49:19` Fixture built: @lamalibre/e2e-mdsurf-server (identity: viewer, editor) and its agent package  
✅ `22:49:28` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-mdsurf-server, @lamalibre/e2e-mdsurf-agent )  
✅ `22:49:28` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:49:29` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:49:29.325Z"})  
✅ `22:49:29` …through its own OIDC client  
✅ `22:49:33` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:49:37` Installed @lamalibre/e2e-mdsurf-server@1.0.0  
✅ `22:49:38` …it belongs to the primary domain A  
✅ `22:49:38` Approved  
✅ `22:49:48` Hosted on test-agent ()  
✅ `22:50:01` The relay's health of the hosting is up  
✅ `22:50:01` Ready: its agent half's first complete sync ended at the head  

## Bound to an authenticated tunnel on A; the member entitled

✅ `22:50:03` Tunnel e2e48us.test.lamaste.local (authenticated), carried by test-agent  
✅ `22:50:05` PUT /api/tunnels/934c3d2e-e613-4c27-9505-3dfc52ae550b/user-surface {route: e2e-mdsurf}  
✅ `22:50:05` …served  
✅ `22:50:05` e2e48-member entitled as viewer  
✅ `22:50:05` …an active member of the audience  

## The member reaches the agent half; the customer of B gets JSON not_a_member

✅ `22:50:07` e2e48-member signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:50:09` e2e48-cust signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:50:09` GET /api/e2e-mdsurf/app/echo as e2e48-member: 200  
✅ `22:50:09` …the caller the panel signed  
✅ `22:50:09` GET /api/e2e-mdsurf/app/echo as e2e48-cust (a member of B only): 403  
✅ `22:50:09` …JSON {error: not_a_member}  
✅ `22:50:09` …never a redirect  
✅ `22:50:09` …and nothing of another user  

## The plugin cannot move to B while it is served on A

✅ `22:50:09` PUT /api/plugins/e2e-mdsurf/domain {domain: B}: 409 while bound on A  
✅ `22:50:09` …surface_bound  
✅ `22:50:09` …it still belongs to A  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `42` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `42` |

ℹ️ `22:50:09` Cleaning up test resources...  
