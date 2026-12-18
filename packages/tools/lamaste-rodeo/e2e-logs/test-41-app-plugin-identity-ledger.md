# Lamaste E2E: 41 — App plugin identity ledger across an uninstall (Three-VM)

> Started at `2026-12-18 22:38:22 UTC`


## Pre-flight

✅ `22:38:22` Onboarding is complete  
✅ `22:38:22` Agent test-agent is enrolled on the host  
✅ `22:38:22` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:38:22` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:38:22` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `22:38:22` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `22:38:23` testuser has a directory id (7bf0f10e-cbc9-477a-b268-588aa1768242)  

## Entitled before it is hosted; the moment it is ready, its projection holds them

✅ `22:38:23` Fixture built: @lamalibre/e2e-ledger-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `22:38:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-ledger-server, @lamalibre/e2e-ledger-agent )  
✅ `22:38:33` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:38:34` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:38:34.455Z"})  
✅ `22:38:34` …through its own OIDC client  
✅ `22:38:35` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:38:36` User e2e41-carol created  
✅ `22:38:36` …with a directory id (0c66e55a-3a0a-488c-a1a0-e494e3193c25)  
✅ `22:38:41` Installed @lamalibre/e2e-ledger-server@1.0.0, which declares identity; approved  
✅ `22:38:41` e2e41-carol entitled as viewer, before the plugin is hosted  
✅ `22:38:41` testuser entitled as viewer, before the plugin is hosted  
✅ `22:38:52` Hosted on test-agent ()  
✅ `22:38:52` The agent half answers through the tunnel (its data: instance 34fe3a8a18ca00c5)  
✅ `22:39:08` The relay's health of the hosting is up  
✅ `22:39:08` Ready: its agent half's first complete sync ended at the head of the audience  
✅ `22:39:08` 1.0.0 is ready, nothing behind  
✅ `22:39:08` The projection already holds e2e41-carol: active, viewer  
✅ `22:39:08` …and testuser  

## Uninstalled without purge: the data stays on the agent

✅ `22:39:19` Uninstalled without purge ()  
✅ `22:39:19` The plugin is gone from the relay  
✅ `22:39:19` GET /api/plugins/e2e-ledger/retained-data: test-agent keeps its agent half's data  
✅ `22:39:19` The projection in that data holds e2e41-carol, active  

## Deleted and erased while no agent half runs: the erasure waits for the kept data

✅ `22:39:20` e2e41-carol deleted  
✅ `22:39:20` …and erased by their id  
✅ `22:39:20` The directory scrubbed the tombstone to the bare id  
✅ `22:39:20` The erasure is pending for e2e-ledger, uninstalled as it is: its ledger stayed with its data  
✅ `22:39:20` …marked inactive: no feed reaches the data until the plugin comes back  
✅ `22:39:20` The kept projection still holds e2e41-carol's name: nothing reached it yet  

## Installed and hosted again: the kept data taken back, the erasure replayed

✅ `22:39:24` @lamalibre/e2e-ledger-server@1.0.0 installed again, approved  
✅ `22:39:35` Hosted on test-agent again ()  
✅ `22:39:35` The agent half took back the data the uninstall kept (instance 34fe3a8a18ca00c5)  
✅ `22:39:35` …and the relay no longer records it as retained  
✅ `22:39:35` Ready again: the replay since the hosting reached the head  
✅ `22:39:35` Ready, the projection holds e2e41-carol as the bare id, erased: the replay delivered the erasure  
✅ `22:39:35` …erased at 2026-12-18T22:39:34.965Z  
✅ `22:39:35` …and the plugin's anonymiser (onErase) ran for them  
✅ `22:39:35` testuser is still a viewer: Gatekeeper's grants outlived the uninstall  
✅ `22:39:35` GET /api/plugins/e2e-ledger/identity: no erasure pending  
✅ `22:39:36` GET /api/identity/directory: none pending for e2e41-carol  

## An erasure is sticky: the relay's upsert never brings the user back

✅ `22:39:36` As lamaste-app-e2e-ledger: testuser's row scrubbed as an erasure leaves it — one the relay's ledger does not hold  
✅ `22:39:36` Reconcile 1: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `22:39:36` …the row stays the bare id, erased  
✅ `22:39:36` Reconcile 2: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `22:39:36` …the row stays the bare id, erased  
✅ `22:39:36` …and no hook ran for it (the plugin's anonymiser was never called for testuser)  

## Uninstalled with purge: no data left anywhere, the ledger goes

✅ `22:39:47` Uninstalled with purge ()  
✅ `22:39:47` The plugin is gone from the relay  
✅ `22:39:47` No agent keeps data of e2e-ledger  
✅ `22:39:47` …its data directory, the projection in it, and its account are gone from the agent VM  
✅ `22:39:47` The relay dropped the plugin's identity ledger (journal: Dropped the identity ledger of a plugin no agent keeps data of)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `22:39:47` Cleaning up test resources...  
