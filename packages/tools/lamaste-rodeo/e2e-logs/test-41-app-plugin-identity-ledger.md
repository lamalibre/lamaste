# Lamaste E2E: 41 — App plugin identity ledger across an uninstall (Three-VM)

> Started at `2026-12-24 20:05:43 UTC`


## Pre-flight

✅ `20:05:43` Onboarding is complete  
✅ `20:05:43` Agent test-agent is enrolled on the host  
✅ `20:05:43` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:05:43` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:05:43` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  
✅ `20:05:44` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:05:44` testuser has a directory id (126e09f2-c842-4489-bda4-133d40596c0f)  

## Entitled before it is hosted; the moment it is ready, its projection holds them

✅ `20:05:45` Fixture built: @lamalibre/e2e-ledger-server (identity: viewer, editor; displayName, email) and its agent package  
✅ `20:05:54` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-ledger-server, @lamalibre/e2e-ledger-agent )  
✅ `20:05:54` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:05:55` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:05:55.642Z"})  
✅ `20:05:55` …through its own OIDC client  
✅ `20:05:56` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:05:58` User e2e41-carol created  
✅ `20:05:58` …with a directory id (b5be6622-b184-474c-8fb9-7bb222c32bbf)  
✅ `20:06:02` Installed @lamalibre/e2e-ledger-server@1.0.0, which declares identity; approved  
✅ `20:06:02` e2e41-carol entitled as viewer, before the plugin is hosted  
✅ `20:06:02` testuser entitled as viewer, before the plugin is hosted  
✅ `20:06:13` Hosted on test-agent ()  
✅ `20:06:13` The agent half answers through the tunnel (its data: instance b6132bf5f72e8cd9)  
✅ `20:06:26` The relay's health of the hosting is up  
✅ `20:06:26` Ready: its agent half's first complete sync ended at the head of the audience  
✅ `20:06:26` 1.0.0 is ready, nothing behind  
✅ `20:06:27` The projection already holds e2e41-carol: active, viewer  
✅ `20:06:27` …and testuser  

## Uninstalled without purge: the data stays on the agent

✅ `20:06:37` Uninstalled without purge ()  
✅ `20:06:38` The plugin is gone from the relay  
✅ `20:06:38` GET /api/plugins/e2e-ledger/retained-data: test-agent keeps its agent half's data  
✅ `20:06:38` The projection in that data holds e2e41-carol, active  

## Deleted and erased while no agent half runs: the erasure waits for the kept data

✅ `20:06:38` e2e41-carol deleted  
✅ `20:06:38` …and erased by their id  
✅ `20:06:38` The directory scrubbed the tombstone to the bare id  
✅ `20:06:38` The erasure is pending for e2e-ledger, uninstalled as it is: its ledger stayed with its data  
✅ `20:06:38` …marked inactive: no feed reaches the data until the plugin comes back  
✅ `20:06:39` The kept projection still holds e2e41-carol's name: nothing reached it yet  

## Installed and hosted again: the kept data taken back, the erasure replayed

✅ `20:06:43` @lamalibre/e2e-ledger-server@1.0.0 installed again, approved  
✅ `20:06:54` Hosted on test-agent again ()  
✅ `20:06:54` The agent half took back the data the uninstall kept (instance b6132bf5f72e8cd9)  
✅ `20:06:54` …and the relay no longer records it as retained  
✅ `20:06:54` Ready again: the replay since the hosting reached the head  
✅ `20:06:54` Ready, the projection holds e2e41-carol as the bare id, erased: the replay delivered the erasure  
✅ `20:06:54` …erased at 2026-12-24T20:06:53.456Z  
✅ `20:06:54` …and the plugin's anonymiser (onErase) ran for them  
✅ `20:06:54` testuser is still a viewer: Gatekeeper's grants outlived the uninstall  
✅ `20:06:54` GET /api/plugins/e2e-ledger/identity: no erasure pending  
✅ `20:06:54` GET /api/identity/directory: none pending for e2e41-carol  

## An erasure is sticky: the relay's upsert never brings the user back

✅ `20:06:55` As lamaste-app-e2e-ledger: testuser's row scrubbed as an erasure leaves it — one the relay's ledger does not hold  
✅ `20:06:55` Reconcile 1: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `20:06:55` …the row stays the bare id, erased  
✅ `20:06:55` Reconcile 2: the relay's upsert of testuser contradicts the erasure — reported (1 mismatch)  
✅ `20:06:55` …the row stays the bare id, erased  
✅ `20:06:55` …and no hook ran for it (the plugin's anonymiser was never called for testuser)  

## Uninstalled with purge: no data left anywhere, the ledger goes

✅ `20:07:06` Uninstalled with purge ()  
✅ `20:07:06` The plugin is gone from the relay  
✅ `20:07:06` No agent keeps data of e2e-ledger  
✅ `20:07:06` …its data directory, the projection in it, and its account are gone from the agent VM  
✅ `20:07:07` The relay dropped the plugin's identity ledger (journal: Dropped the identity ledger of a plugin no agent keeps data of)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `20:07:07` Cleaning up test resources...  
