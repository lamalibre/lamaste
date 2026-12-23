# Lamaste E2E: 39 — App plugin identity feed (Three-VM)

> Started at `2026-12-19 09:08:30 UTC`


## Pre-flight

✅ `09:08:30` Onboarding is complete  
✅ `09:08:31` Agent test-agent is enrolled on the host  
✅ `09:08:31` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:08:31` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:08:31` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `09:08:31` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:08:32` testuser has a directory id (ba6bce86-d930-4c35-9d50-31644a69f79c)  
✅ `09:08:32` The panel's directory has an id (630e2649-6b7c-429b-86e7-020b80d8d44a)  

## Fixtures, the stand-in Feria; both plugins installed and hosted

✅ `09:08:33` Fixtures built: @lamalibre/e2e-idfeed-server (identity: viewer, editor; displayName, email) and @lamalibre/e2e-idplain-server (no identity)  
✅ `09:08:49` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idfeed-server, @lamalibre/e2e-idfeed-agent, @lamalibre/e2e-idplain-server, @lamalibre/e2e-idplain-agent )  
✅ `09:08:49` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:08:50` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:08:50.556Z"})  
✅ `09:08:50` …through its own OIDC client  
✅ `09:08:51` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:08:56` Installed @lamalibre/e2e-idfeed-server@1.0.0  
✅ `09:08:56` …its identity block: roles editor and viewer, attributes displayName and email  
✅ `09:08:56` …approved with its agent half  
✅ `09:09:01` Installed @lamalibre/e2e-idplain-server@1.0.0, no identity  
✅ `09:09:12` e2e-idfeed hosted on test-agent ()  
✅ `09:09:12` e2e-idplain hosted on test-agent ()  
✅ `09:09:25` The relay's health of e2e-idfeed is up  
✅ `09:09:25` The relay's health of e2e-idplain is up  

## Ready: its agent half's first complete sync reached the head; it follows the directory

✅ `09:09:25` e2e-idfeed is ready for its users  
✅ `09:09:26` 1.0.0 is ready; its agent half follows directory 630e2649-6b7c-429b-86e7-020b80d8d44a  
✅ `09:09:26` …its cursor at the head of the audience: ready means synced, not merely answering  
✅ `09:09:26` The panel synced it at 2026-12-19T09:09:23.914Z  
✅ `09:09:26` GET /api/e2e-idfeed/e2e/projection: the agent half's projection follows the same directory  
✅ `09:09:26` …and holds no member: no one is entitled yet  

## Entitled: testuser as viewer, a group's member as editor

✅ `09:09:27` User e2e39-bob created  
✅ `09:09:27` …with a directory id (0e40ed35-423c-49f7-aa18-7b01574d7c3e)  
✅ `09:09:27` Group e2e39-editors created  
✅ `09:09:27` …with e2e39-bob in it  
✅ `09:09:28` testuser entitled as viewer  
✅ `09:09:28` …named by the directory's id  
✅ `09:09:28` e2e39-editors entitled as editor  
✅ `09:09:28` The agent half's projection holds both, pushed through the tunnel  
✅ `09:09:28` testuser: viewer, active  
✅ `09:09:28` …with the directory's display name and address — both declared  
✅ `09:09:28` e2e39-bob: editor through the group, active  
✅ `09:09:28` …E2E Bob, e2e39-bob@example.test  
✅ `09:09:28` The panel sees its agent half at the head of the audience  
✅ `09:09:29` The audience: two active members  

## Revoked: removed, unentitled, the last attributes kept

✅ `09:09:29` testuser's role revoked  
✅ `09:09:29` The agent half: testuser removed, unentitled  
✅ `09:09:29` …no roles, the last attributes it received kept  
✅ `09:09:29` …removed at 2026-12-19T09:09:29.218Z  
✅ `09:09:29` The panel's audience: remove/unentitled with the last attributes  

## Disabled: still a member, status disabled

✅ `09:09:30` e2e39-bob disabled, the same id  
✅ `09:09:30` The agent half: e2e39-bob disabled, still an editor  
✅ `09:09:30` The audience: one disabled member, none active  

## Deleted: removed, deleted, the last display name kept

✅ `09:09:31` e2e39-bob deleted; Gatekeeper dropped their grants and memberships  
✅ `09:09:31` The agent half: e2e39-bob removed, deleted  
✅ `09:09:31` …no roles, the last display name kept  
✅ `09:09:31` e2e39-editors no longer has them  
✅ `09:09:32` The directory keeps their tombstone  

## Erased while the agent half is stopped: queued, then caught up

✅ `09:09:32` The agent half is stopped: its socket and its service (nothing holds its port)  
✅ `09:09:32` e2e39-bob erased by their id  
✅ `09:09:32` The directory scrubbed the tombstone to the bare id  
✅ `09:09:32` …and the erasure is pending for e2e-idfeed  
✅ `09:09:32` GET /api/plugins/e2e-idfeed/identity: pending erasure 0e40ed35-423c-49f7-aa18-7b01574d7c3e  
✅ `09:09:32` …its agent half is behind (1 change)  
✅ `09:09:33` The audience: remove/erased, nothing but the id  
✅ `09:09:33` The panel tried and could not deliver it: other: read ECONNRESET  
ℹ️ `09:09:33` The agent half's socket started again; nothing asks the panel to sync  
✅ `09:10:09` The agent half caught up on its own (health back up, or the minute's retry)  
✅ `09:10:10` The agent half scrubbed the row to the bare id  
✅ `09:10:10` …erased at 2026-12-19T09:10:07.039Z  
✅ `09:10:10` …and ran the plugin's anonymiser (onErase)  
✅ `09:10:10` No erasure pending for e2e-idfeed: its cursor passed it  
✅ `09:10:10` GET /api/identity/directory: none pending for the user  

## Reconcile: nothing to find; then a tampered projection

✅ `09:10:10` testuser entitled as viewer again  
✅ `09:10:10` The agent half: testuser a member again  
✅ `09:10:11` POST /api/plugins/e2e-idfeed/identity/sync {reconcile}: a replay that finds no mismatch  
✅ `09:10:11` …recorded: lastMismatches 0  
✅ `09:10:11` Tampered with as lamaste-app-e2e-idfeed: testuser given the editor role, a member slipped in  
✅ `09:10:11` …the agent half now believes testuser is an editor  
✅ `09:10:11` …and holds a member the directory never named  
✅ `09:10:11` The next reconcile reports 2 mismatches  
✅ `09:10:11` …recorded on the feed's state  
✅ `09:10:12` …and audited (identity.reconcile.mismatches)  
✅ `09:10:12` The replay put testuser back: viewer  
✅ `09:10:12` …and removed the member the directory never named  
✅ `09:10:12` The reconcile after that finds nothing  
✅ `09:10:12` …and audits nothing  

## A plugin without identity is never sent any

✅ `09:10:12` GET /api/plugins/e2e-idplain/audience: 400  
✅ `09:10:12` …no_identity  
✅ `09:10:12` GET /api/plugins/e2e-idplain/entitlements: 400  
✅ `09:10:12` …no_identity  
✅ `09:10:13` POST /api/plugins/e2e-idplain/identity/sync: 400 (no_identity)  
✅ `09:10:13` PUT /api/plugins/e2e-idplain/entitlements: 400 — no roles to give  
✅ `09:10:13` GET /api/plugins/e2e-idplain/identity: nothing declared, no feed  
✅ `09:10:13` Its agent half's request log: not one /admin/identity request  
✅ `09:10:13` …though it answered the relay's health probes all along (7 logged)  
✅ `09:10:13` …while e2e-idfeed's agent half was sent 23 identity calls  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `92` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `92` |

ℹ️ `09:10:13` Cleaning up test resources...  
