# Lamaste E2E: 48 — Multi-domain relay: a plugin's user surface on another domain (Three-VM)

> Started at `2026-12-24 20:16:43 UTC`


## Pre-flight

✅ `20:16:43` Onboarding is complete  
✅ `20:16:43` Agent test-agent is enrolled on the host  
✅ `20:16:43` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:16:44` The agent VM's lamaste-agent has the apphost command  
✅ `20:16:44` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:16:44` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a member of A and a customer of B; the plugin installed on A

✅ `20:16:45` Domain lamaste-second.local added (201)  
✅ `20:16:45` …pending until activated  
✅ `20:16:46` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:16:46` …the one required record is auth.lamaste-second.local  
✅ `20:16:47` lamaste-second.local is active  
✅ `20:16:49` User e2e48-member created, member of test.lamaste.local  
✅ `20:16:52` User e2e48-cust created, member of lamaste-second.local  
✅ `20:16:52` Both have a directory id  
✅ `20:16:56` Fixture built: @lamalibre/e2e-mdsurf-server (identity: viewer, editor) and its agent package  
✅ `20:17:09` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-mdsurf-server, @lamalibre/e2e-mdsurf-agent )  
✅ `20:17:09` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:17:10` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:17:10.375Z"})  
✅ `20:17:10` …through its own OIDC client  
✅ `20:17:14` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:17:19` Installed @lamalibre/e2e-mdsurf-server@1.0.0  
✅ `20:17:19` …it belongs to the primary domain A  
✅ `20:17:19` Approved  
✅ `20:17:30` Hosted on test-agent ()  
✅ `20:17:50` The relay's health of the hosting is up  
✅ `20:17:50` Ready: its agent half's first complete sync ended at the head  

## Bound to an authenticated tunnel on A; the member entitled

✅ `20:17:52` Tunnel e2e48us.test.lamaste.local (authenticated), carried by test-agent  
✅ `20:17:53` PUT /api/tunnels/2ba3e0a5-48bc-4a3c-925f-4feffb0f165f/user-surface {route: e2e-mdsurf}  
✅ `20:17:53` …served  
✅ `20:17:53` e2e48-member entitled as viewer  
✅ `20:17:54` …an active member of the audience  

## The member reaches the agent half; the customer of B gets JSON not_a_member

✅ `20:17:56` e2e48-member signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:17:57` e2e48-cust signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:17:57` GET /api/e2e-mdsurf/app/echo as e2e48-member: 200  
✅ `20:17:57` …the caller the panel signed  
✅ `20:17:58` GET /api/e2e-mdsurf/app/echo as e2e48-cust (a member of B only): 403  
✅ `20:17:58` …JSON {error: not_a_member}  
✅ `20:17:58` …never a redirect  
✅ `20:17:58` …and nothing of another user  

## The plugin cannot move to B while it is served on A

✅ `20:17:58` PUT /api/plugins/e2e-mdsurf/domain {domain: B}: 409 while bound on A  
✅ `20:17:58` …surface_bound  
✅ `20:17:58` …it still belongs to A  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `42` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `42` |

ℹ️ `20:17:58` Cleaning up test resources...  
