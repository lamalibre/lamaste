# Lamaste E2E: 16 — Agent JSON Setup Output (Three-VM)

> Started at `2026-12-19 08:44:26 UTC`


## Pre-flight: check onboarding is complete

✅ `08:44:26` Onboarding is complete  
✅ `08:44:26` lamaste-agent found on agent VM: /usr/bin/lamaste-agent  

## --json requires token

✅ `08:44:27` --json without token emits error event  

## Generate enrollment token on host

✅ `08:44:27` Enrollment token generated for json-test-3vm  

## A copy outside npm's global root refuses, keeping the token

✅ `08:44:28` Setup from a non-global copy emits an error event naming the global install  
✅ `08:44:28` Non-global setup never reached the enrollment step  
✅ `08:44:28` Non-global setup created no agent directory  
✅ `08:44:28` Enrollment token still valid after the refused setup  

## lamaste-agent setup --json on agent VM


## NDJSON line validation

✅ `08:44:31` All 29 lines are valid JSON  
✅ `08:44:31` Step events emitted: 28  

## Complete event validation

✅ `08:44:31` Exactly one complete event emitted  
✅ `08:44:31` Agent label matches: json-test-3vm  
✅ `08:44:31` Panel URL present and uses HTTPS  
✅ `08:44:31` Auth method present: p12  
✅ `08:44:31` Complete event reports bootPersistence: enabled (lingering on)  

## No sensitive data in NDJSON output

✅ `08:44:31` Enrollment token not leaked in NDJSON output  

## Step status validation

✅ `08:44:31` create_directories step present  
✅ `08:44:31` generate_keypair step present  
✅ `08:44:31` enroll_panel step present  
✅ `08:44:31` save_config step present  
✅ `08:44:31` All step events have valid status values  

## Sync timer installed by setup

✅ `08:44:31` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is active after setup  
✅ `08:44:31` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is enabled (survives reboot with lingering)  
✅ `08:44:31` Sync timer first fires 5 seconds after activation  
✅ `08:44:31` Sync timer fires 30 seconds after each run  
✅ `08:44:31` Sync service is a oneshot  
✅ `08:44:31` Sync service runs '<global lamaste-agent> sync --label json-test-3vm --quiet'  
✅ `08:44:31` Sync service logs to the agent's sync.log  

## No tunnel assigned: the chisel client stays stopped

✅ `08:44:41` sync-state.json records the agent idle (no tunnel assigned)  
✅ `08:44:41` sync-state.json records 0 tunnels  
✅ `08:44:41` sync-state.json records no sync error  
✅ `08:45:28` Chisel unit of a tunnel-less agent never started across 45 s of syncs  
✅ `08:45:28` Chisel unit of a tunnel-less agent has not been restarted (NRestarts: 0)  
✅ `08:45:29` Status Sync: line reports no tunnels assigned  

## Cleanup: uninstall test agent

✅ `08:45:29` Agent uninstalled on agent VM  
✅ `08:45:29` Sync timer stopped after uninstall (state: inactive)  
✅ `08:45:29` Sync timer unit file removed by uninstall  
✅ `08:45:30` Agent cert revoked on host  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `38` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `38` |

