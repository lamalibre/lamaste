# Lamaste E2E: 39 — App plugin identity feed (Three-VM)

> Started at `2026-12-18 22:32:13 UTC`


## Pre-flight

✅ `22:32:13` Onboarding is complete  
✅ `22:32:13` Agent test-agent is enrolled on the host  
✅ `22:32:13` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:32:14` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:32:14` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `22:32:14` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `22:32:14` testuser has a directory id (7bf0f10e-cbc9-477a-b268-588aa1768242)  
✅ `22:32:14` The panel's directory has an id (eb3dd3cc-54f4-4ffe-8357-30bee26116b3)  

## Fixtures, the stand-in Feria; both plugins installed and hosted

✅ `22:32:15` Fixtures built: @lamalibre/e2e-idfeed-server (identity: viewer, editor; displayName, email) and @lamalibre/e2e-idplain-server (no identity)  
✅ `22:32:30` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idfeed-server, @lamalibre/e2e-idfeed-agent, @lamalibre/e2e-idplain-server, @lamalibre/e2e-idplain-agent )  
✅ `22:32:30` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:32:31` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:32:31.602Z"})  
✅ `22:32:31` …through its own OIDC client  
✅ `22:32:32` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:32:37` Installed @lamalibre/e2e-idfeed-server@1.0.0  
✅ `22:32:37` …its identity block: roles editor and viewer, attributes displayName and email  
✅ `22:32:37` …approved with its agent half  
✅ `22:32:41` Installed @lamalibre/e2e-idplain-server@1.0.0, no identity  
✅ `22:32:52` e2e-idfeed hosted on test-agent ()  
✅ `22:32:52` e2e-idplain hosted on test-agent ()  
✅ `22:33:05` The relay's health of e2e-idfeed is up  
✅ `22:33:05` The relay's health of e2e-idplain is up  

## Ready: its agent half's first complete sync reached the head; it follows the directory

✅ `22:33:05` e2e-idfeed is ready for its users  
✅ `22:33:05` 1.0.0 is ready; its agent half follows directory eb3dd3cc-54f4-4ffe-8357-30bee26116b3  
✅ `22:33:05` …its cursor at the head of the audience: ready means synced, not merely answering  
✅ `22:33:05` The panel synced it at 2026-12-18T22:33:04.069Z  
✅ `22:33:05` GET /api/e2e-idfeed/e2e/projection: the agent half's projection follows the same directory  
✅ `22:33:05` …and holds no member: no one is entitled yet  

## Entitled: testuser as viewer, a group's member as editor

✅ `22:33:07` User e2e39-bob created  
✅ `22:33:07` …with a directory id (e95ac345-c08f-4c35-84c2-827664cae743)  
✅ `22:33:08` Group e2e39-editors created  
✅ `22:33:08` …with e2e39-bob in it  
✅ `22:33:08` testuser entitled as viewer  
✅ `22:33:08` …named by the directory's id  
✅ `22:33:08` e2e39-editors entitled as editor  
✅ `22:33:08` The agent half's projection holds both, pushed through the tunnel  
✅ `22:33:08` testuser: viewer, active  
✅ `22:33:08` …with the directory's display name and address — both declared  
✅ `22:33:08` e2e39-bob: editor through the group, active  
✅ `22:33:08` …E2E Bob, e2e39-bob@example.test  
✅ `22:33:08` The panel sees its agent half at the head of the audience  
✅ `22:33:09` The audience: two active members  

## Revoked: removed, unentitled, the last attributes kept

✅ `22:33:09` testuser's role revoked  
✅ `22:33:09` The agent half: testuser removed, unentitled  
✅ `22:33:09` …no roles, the last attributes it received kept  
✅ `22:33:09` …removed at 2026-12-18T22:33:09.258Z  
✅ `22:33:09` The panel's audience: remove/unentitled with the last attributes  

## Disabled: still a member, status disabled

✅ `22:33:10` e2e39-bob disabled, the same id  
✅ `22:33:10` The agent half: e2e39-bob disabled, still an editor  
✅ `22:33:10` The audience: one disabled member, none active  

## Deleted: removed, deleted, the last display name kept

✅ `22:33:11` e2e39-bob deleted; Gatekeeper dropped their grants and memberships  
✅ `22:33:11` The agent half: e2e39-bob removed, deleted  
✅ `22:33:11` …no roles, the last display name kept  
✅ `22:33:11` e2e39-editors no longer has them  
✅ `22:33:11` The directory keeps their tombstone  

## Erased while the agent half is stopped: queued, then caught up

✅ `22:33:11` The agent half is stopped: its socket and its service (nothing holds its port)  
✅ `22:33:12` e2e39-bob erased by their id  
✅ `22:33:12` The directory scrubbed the tombstone to the bare id  
✅ `22:33:12` …and the erasure is pending for e2e-idfeed  
✅ `22:33:12` GET /api/plugins/e2e-idfeed/identity: pending erasure e95ac345-c08f-4c35-84c2-827664cae743  
✅ `22:33:12` …its agent half is behind (1 change)  
✅ `22:33:12` The audience: remove/erased, nothing but the id  
✅ `22:33:12` The panel tried and could not deliver it: other: read ECONNRESET  
ℹ️ `22:33:12` The agent half's socket started again; nothing asks the panel to sync  
✅ `22:34:08` The agent half caught up on its own (health back up, or the minute's retry)  
✅ `22:34:08` The agent half scrubbed the row to the bare id  
✅ `22:34:08` …erased at 2026-12-18T22:34:07.390Z  
✅ `22:34:09` …and ran the plugin's anonymiser (onErase)  
✅ `22:34:09` No erasure pending for e2e-idfeed: its cursor passed it  
✅ `22:34:09` GET /api/identity/directory: none pending for the user  

## Reconcile: nothing to find; then a tampered projection

✅ `22:34:09` testuser entitled as viewer again  
✅ `22:34:09` The agent half: testuser a member again  
✅ `22:34:09` POST /api/plugins/e2e-idfeed/identity/sync {reconcile}: a replay that finds no mismatch  
✅ `22:34:09` …recorded: lastMismatches 0  
✅ `22:34:10` Tampered with as lamaste-app-e2e-idfeed: testuser given the editor role, a member slipped in  
✅ `22:34:10` …the agent half now believes testuser is an editor  
✅ `22:34:10` …and holds a member the directory never named  
✅ `22:34:10` The next reconcile reports 2 mismatches  
✅ `22:34:10` …recorded on the feed's state  
✅ `22:34:10` …and audited (identity.reconcile.mismatches)  
✅ `22:34:10` The replay put testuser back: viewer  
✅ `22:34:10` …and removed the member the directory never named  
✅ `22:34:10` The reconcile after that finds nothing  
✅ `22:34:11` …and audits nothing  

## A plugin without identity is never sent any

✅ `22:34:11` GET /api/plugins/e2e-idplain/audience: 400  
✅ `22:34:11` …no_identity  
✅ `22:34:11` GET /api/plugins/e2e-idplain/entitlements: 400  
✅ `22:34:11` …no_identity  
✅ `22:34:11` POST /api/plugins/e2e-idplain/identity/sync: 400 (no_identity)  
✅ `22:34:11` PUT /api/plugins/e2e-idplain/entitlements: 400 — no roles to give  
✅ `22:34:11` GET /api/plugins/e2e-idplain/identity: nothing declared, no feed  
✅ `22:34:11` Its agent half's request log: not one /admin/identity request  
✅ `22:34:11` …though it answered the relay's health probes all along (9 logged)  
✅ `22:34:11` …while e2e-idfeed's agent half was sent 23 identity calls  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `92` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `92` |

ℹ️ `22:34:11` Cleaning up test resources...  
