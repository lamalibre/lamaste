# Lamaste E2E: 16 — Agent JSON Setup Output (Three-VM)

> Started at `2026-12-24 19:35:22 UTC`


## Pre-flight: check onboarding is complete

✅ `19:35:22` Onboarding is complete  
✅ `19:35:22` lamaste-agent found on agent VM: /usr/bin/lamaste-agent  

## --json requires token

✅ `19:35:23` --json without token emits error event  

## Generate enrollment token on host

✅ `19:35:23` Enrollment token generated for json-test-3vm  

## A copy outside npm's global root refuses, keeping the token

✅ `19:35:23` Setup from a non-global copy emits an error event naming the global install  
✅ `19:35:23` Non-global setup never reached the enrollment step  
✅ `19:35:24` Non-global setup created no agent directory  
✅ `19:35:24` Enrollment token still valid after the refused setup  

## lamaste-agent setup --json on agent VM


## NDJSON line validation

✅ `19:35:25` All 29 lines are valid JSON  
✅ `19:35:25` Step events emitted: 28  

## Complete event validation

✅ `19:35:25` Exactly one complete event emitted  
✅ `19:35:25` Agent label matches: json-test-3vm  
✅ `19:35:25` Panel URL present and uses HTTPS  
✅ `19:35:25` Auth method present: p12  
✅ `19:35:25` Complete event reports bootPersistence: enabled (lingering on)  

## No sensitive data in NDJSON output

✅ `19:35:25` Enrollment token not leaked in NDJSON output  

## Step status validation

✅ `19:35:25` create_directories step present  
✅ `19:35:25` generate_keypair step present  
✅ `19:35:25` enroll_panel step present  
✅ `19:35:25` save_config step present  
✅ `19:35:25` All step events have valid status values  

## Sync timer installed by setup

✅ `19:35:25` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is active after setup  
✅ `19:35:25` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is enabled (survives reboot with lingering)  
✅ `19:35:26` Sync timer first fires 5 seconds after activation  
✅ `19:35:26` Sync timer fires 30 seconds after each run  
✅ `19:35:26` Sync service is a oneshot  
✅ `19:35:26` Sync service runs '<global lamaste-agent> sync --label json-test-3vm --quiet'  
✅ `19:35:26` Sync service logs to the agent's sync.log  

## No tunnel assigned: the chisel client stays stopped

✅ `19:35:35` sync-state.json records the agent idle (no tunnel assigned)  
✅ `19:35:35` sync-state.json records 0 tunnels  
✅ `19:35:35` sync-state.json records no sync error  
✅ `19:36:22` Chisel unit of a tunnel-less agent never started across 45 s of syncs  
✅ `19:36:22` Chisel unit of a tunnel-less agent has not been restarted (NRestarts: 0)  
✅ `19:36:23` Status Sync: line reports no tunnels assigned  

## Cleanup: uninstall test agent

✅ `19:36:23` Agent uninstalled on agent VM  
✅ `19:36:23` Sync timer stopped after uninstall (state: inactive)  
✅ `19:36:23` Sync timer unit file removed by uninstall  
✅ `19:36:24` Agent cert revoked on host  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `38` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `38` |

