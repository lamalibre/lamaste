# Lamaste E2E: 41 — App plugin identity ledger across an uninstall (Three-VM)

> Started at `2026-12-19 09:14:21 UTC`


## Pre-flight

✅ `09:14:21` Onboarding is complete  
✅ `09:14:22` Agent test-agent is enrolled on the host  
✅ `09:14:22` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:14:22` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:14:22` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `09:14:22` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:14:22` testuser has a directory id (ba6bce86-d930-4c35-9d50-31644a69f79c)  

## Entitled before it is hosted; the moment it is ready, its projection holds them

✅ `09:14:23` Fixture built: @lamalibre/e2e-ledger-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `09:14:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-ledger-server, @lamalibre/e2e-ledger-agent )  
✅ `09:14:33` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:14:34` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:14:34.540Z"})  
✅ `09:14:34` …through its own OIDC client  
✅ `09:14:35` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:14:37` User e2e41-carol created  
✅ `09:14:37` …with a directory id (836a1dde-377a-44de-94b0-bba5e642c51f)  
✅ `09:14:42` Installed @lamalibre/e2e-ledger-server@1.0.0, which declares identity; approved  
✅ `09:14:42` e2e41-carol entitled as viewer, before the plugin is hosted  
✅ `09:14:42` testuser entitled as viewer, before the plugin is hosted  
✅ `09:14:53` Hosted on test-agent ()  
✅ `09:14:53` The agent half answers through the tunnel (its data: instance d652ecb89bb19cb3)  
✅ `09:15:06` The relay's health of the hosting is up  
✅ `09:15:06` Ready: its agent half's first complete sync ended at the head of the audience  
✅ `09:15:07` 1.0.0 is ready, nothing behind  
✅ `09:15:07` The projection already holds e2e41-carol: active, viewer  
✅ `09:15:07` …and testuser  

## Uninstalled without purge: the data stays on the agent

✅ `09:15:18` Uninstalled without purge ()  
✅ `09:15:18` The plugin is gone from the relay  
✅ `09:15:18` GET /api/plugins/e2e-ledger/retained-data: test-agent keeps its agent half's data  
✅ `09:15:18` The projection in that data holds e2e41-carol, active  

## Deleted and erased while no agent half runs: the erasure waits for the kept data

✅ `09:15:18` e2e41-carol deleted  
✅ `09:15:19` …and erased by their id  
✅ `09:15:19` The directory scrubbed the tombstone to the bare id  
✅ `09:15:19` The erasure is pending for e2e-ledger, uninstalled as it is: its ledger stayed with its data  
✅ `09:15:19` …marked inactive: no feed reaches the data until the plugin comes back  
✅ `09:15:19` The kept projection still holds e2e41-carol's name: nothing reached it yet  

## Installed and hosted again: the kept data taken back, the erasure replayed

✅ `09:15:23` @lamalibre/e2e-ledger-server@1.0.0 installed again, approved  
✅ `09:15:34` Hosted on test-agent again ()  
✅ `09:15:34` The agent half took back the data the uninstall kept (instance d652ecb89bb19cb3)  
✅ `09:15:34` …and the relay no longer records it as retained  
✅ `09:15:34` Ready again: the replay since the hosting reached the head  
✅ `09:15:35` Ready, the projection holds e2e41-carol as the bare id, erased: the replay delivered the erasure  
✅ `09:15:35` …erased at 2026-12-19T09:15:34.157Z  
✅ `09:15:35` …and the plugin's anonymiser (onErase) ran for them  
✅ `09:15:35` testuser is still a viewer: Gatekeeper's grants outlived the uninstall  
✅ `09:15:35` GET /api/plugins/e2e-ledger/identity: no erasure pending  
✅ `09:15:35` GET /api/identity/directory: none pending for e2e41-carol  

## An erasure is sticky: the relay's upsert never brings the user back

✅ `09:15:35` As lamaste-app-e2e-ledger: testuser's row scrubbed as an erasure leaves it — one the relay's ledger does not hold  
✅ `09:15:35` Reconcile 1: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `09:15:35` …the row stays the bare id, erased  
✅ `09:15:36` Reconcile 2: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `09:15:36` …the row stays the bare id, erased  
✅ `09:15:36` …and no hook ran for it (the plugin's anonymiser was never called for testuser)  

## Uninstalled with purge: no data left anywhere, the ledger goes

✅ `09:15:47` Uninstalled with purge ()  
✅ `09:15:47` The plugin is gone from the relay  
✅ `09:15:47` No agent keeps data of e2e-ledger  
✅ `09:15:48` …its data directory, the projection in it, and its account are gone from the agent VM  
✅ `09:15:48` The relay dropped the plugin's identity ledger (journal: Dropped the identity ledger of a plugin no agent keeps data of)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `09:15:48` Cleaning up test resources...  
