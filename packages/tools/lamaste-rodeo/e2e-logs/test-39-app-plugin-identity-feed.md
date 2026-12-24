# Lamaste E2E: 39 — App plugin identity feed (Three-VM)

> Started at `2026-12-24 19:59:27 UTC`


## Pre-flight

✅ `19:59:27` Onboarding is complete  
✅ `19:59:27` Agent test-agent is enrolled on the host  
✅ `19:59:28` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:59:28` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:59:28` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `19:59:28` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `19:59:28` testuser has a directory id (126e09f2-c842-4489-bda4-133d40596c0f)  
✅ `19:59:28` The panel's directory has an id (c4f29463-3e8a-4314-8d4d-f3cb12d203dd)  

## Fixtures, the stand-in Feria; both plugins installed and hosted

✅ `19:59:29` Fixtures built: @lamalibre/e2e-idfeed-server (identity: viewer, editor; displayName, email) and @lamalibre/e2e-idplain-server (no identity)  
✅ `19:59:46` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-idfeed-server, @lamalibre/e2e-idfeed-agent, @lamalibre/e2e-idplain-server, @lamalibre/e2e-idplain-agent )  
✅ `19:59:46` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:59:48` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:59:48.007Z"})  
✅ `19:59:48` …through its own OIDC client  
✅ `19:59:48` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `19:59:53` Installed @lamalibre/e2e-idfeed-server@1.0.0  
✅ `19:59:53` …its identity block: roles editor and viewer, attributes displayName and email  
✅ `19:59:54` …approved with its agent half  
✅ `19:59:58` Installed @lamalibre/e2e-idplain-server@1.0.0, no identity  
✅ `20:00:12` e2e-idfeed hosted on test-agent ()  
✅ `20:00:12` e2e-idplain hosted on test-agent ()  
✅ `20:00:25` The relay's health of e2e-idfeed is up  
✅ `20:00:25` The relay's health of e2e-idplain is up  

## Ready: its agent half's first complete sync reached the head; it follows the directory

✅ `20:00:25` e2e-idfeed is ready for its users  
✅ `20:00:26` 1.0.0 is ready; its agent half follows directory c4f29463-3e8a-4314-8d4d-f3cb12d203dd  
✅ `20:00:26` …its cursor at the head of the audience: ready means synced, not merely answering  
✅ `20:00:26` The panel synced it at 2026-12-24T20:00:23.804Z  
✅ `20:00:26` GET /api/e2e-idfeed/e2e/projection: the agent half's projection follows the same directory  
✅ `20:00:26` …and holds no member: no one is entitled yet  

## Entitled: testuser as viewer, a group's member as editor

✅ `20:00:27` User e2e39-bob created  
✅ `20:00:27` …with a directory id (1b973a5e-539d-4e21-95b5-ac35e70b0cac)  
✅ `20:00:27` Group e2e39-editors created  
✅ `20:00:27` …with e2e39-bob in it  
✅ `20:00:28` testuser entitled as viewer  
✅ `20:00:28` …named by the directory's id  
✅ `20:00:28` e2e39-editors entitled as editor  
✅ `20:00:28` The agent half's projection holds both, pushed through the tunnel  
✅ `20:00:28` testuser: viewer, active  
✅ `20:00:28` …with the directory's display name and address — both declared  
✅ `20:00:28` e2e39-bob: editor through the group, active  
✅ `20:00:28` …E2E Bob, e2e39-bob@example.test  
✅ `20:00:28` The panel sees its agent half at the head of the audience  
✅ `20:00:28` The audience: two active members  

## Revoked: removed, unentitled, the last attributes kept

✅ `20:00:29` testuser's role revoked  
✅ `20:00:29` The agent half: testuser removed, unentitled  
✅ `20:00:29` …no roles, the last attributes it received kept  
✅ `20:00:29` …removed at 2026-12-24T20:00:29.038Z  
✅ `20:00:29` The panel's audience: remove/unentitled with the last attributes  

## Disabled: still a member, status disabled

✅ `20:00:30` e2e39-bob disabled, the same id  
✅ `20:00:30` The agent half: e2e39-bob disabled, still an editor  
✅ `20:00:30` The audience: one disabled member, none active  

## Deleted: removed, deleted, the last display name kept

✅ `20:00:31` e2e39-bob deleted; Gatekeeper dropped their grants and memberships  
✅ `20:00:31` The agent half: e2e39-bob removed, deleted  
✅ `20:00:31` …no roles, the last display name kept  
✅ `20:00:31` e2e39-editors no longer has them  
✅ `20:00:31` The directory keeps their tombstone  

## Erased while the agent half is stopped: queued, then caught up

✅ `20:00:31` The agent half is stopped: its socket and its service (nothing holds its port)  
✅ `20:00:32` e2e39-bob erased by their id  
✅ `20:00:32` The directory scrubbed the tombstone to the bare id  
✅ `20:00:32` …and the erasure is pending for e2e-idfeed  
✅ `20:00:32` GET /api/plugins/e2e-idfeed/identity: pending erasure 1b973a5e-539d-4e21-95b5-ac35e70b0cac  
✅ `20:00:32` …its agent half is behind (1 change)  
✅ `20:00:32` The audience: remove/erased, nothing but the id  
✅ `20:00:32` The panel tried and could not deliver it: other: read ECONNRESET  
ℹ️ `20:00:32` The agent half's socket started again; nothing asks the panel to sync  
✅ `20:00:39` The agent half caught up on its own (health back up, or the minute's retry)  
✅ `20:00:39` The agent half scrubbed the row to the bare id  
✅ `20:00:39` …erased at 2026-12-24T20:00:37.674Z  
✅ `20:00:39` …and ran the plugin's anonymiser (onErase)  
✅ `20:00:39` No erasure pending for e2e-idfeed: its cursor passed it  
✅ `20:00:40` GET /api/identity/directory: none pending for the user  

## Reconcile: nothing to find; then a tampered projection

✅ `20:00:40` testuser entitled as viewer again  
✅ `20:00:40` The agent half: testuser a member again  
✅ `20:00:40` POST /api/plugins/e2e-idfeed/identity/sync {reconcile}: a replay that finds no mismatch  
✅ `20:00:40` …recorded: lastMismatches 0  
✅ `20:00:40` Tampered with as lamaste-app-e2e-idfeed: testuser given the editor role, a member slipped in  
✅ `20:00:40` …the agent half now believes testuser is an editor  
✅ `20:00:41` …and holds a member the directory never named  
✅ `20:00:41` The next reconcile reports 2 mismatches  
✅ `20:00:41` …recorded on the feed's state  
✅ `20:00:41` …and audited (identity.reconcile.mismatches)  
✅ `20:00:41` The replay put testuser back: viewer  
✅ `20:00:41` …and removed the member the directory never named  
✅ `20:00:41` The reconcile after that finds nothing  
✅ `20:00:41` …and audits nothing  

## A plugin without identity is never sent any

✅ `20:00:41` GET /api/plugins/e2e-idplain/audience: 400  
✅ `20:00:41` …no_identity  
✅ `20:00:42` GET /api/plugins/e2e-idplain/entitlements: 400  
✅ `20:00:42` …no_identity  
✅ `20:00:42` POST /api/plugins/e2e-idplain/identity/sync: 400 (no_identity)  
✅ `20:00:42` PUT /api/plugins/e2e-idplain/entitlements: 400 — no roles to give  
✅ `20:00:42` GET /api/plugins/e2e-idplain/identity: nothing declared, no feed  
✅ `20:00:42` Its agent half's request log: not one /admin/identity request  
✅ `20:00:42` …though it answered the relay's health probes all along (4 logged)  
✅ `20:00:42` …while e2e-idfeed's agent half was sent 23 identity calls  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `92` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `92` |

ℹ️ `20:00:42` Cleaning up test resources...  
