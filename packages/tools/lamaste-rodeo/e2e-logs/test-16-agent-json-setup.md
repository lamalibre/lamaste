# Lamaste E2E: 16 — Agent JSON Setup Output (Three-VM)

> Started at `2026-12-18 22:08:33 UTC`


## Pre-flight: check onboarding is complete

✅ `22:08:33` Onboarding is complete  
✅ `22:08:33` lamaste-agent found on agent VM: /usr/bin/lamaste-agent  

## --json requires token

✅ `22:08:34` --json without token emits error event  

## Generate enrollment token on host

✅ `22:08:34` Enrollment token generated for json-test-3vm  

## A copy outside npm's global root refuses, keeping the token

✅ `22:08:34` Setup from a non-global copy emits an error event naming the global install  
✅ `22:08:34` Non-global setup never reached the enrollment step  
✅ `22:08:34` Non-global setup created no agent directory  
✅ `22:08:35` Enrollment token still valid after the refused setup  

## lamaste-agent setup --json on agent VM


## NDJSON line validation

✅ `22:08:37` All 29 lines are valid JSON  
✅ `22:08:37` Step events emitted: 28  

## Complete event validation

✅ `22:08:37` Exactly one complete event emitted  
✅ `22:08:37` Agent label matches: json-test-3vm  
✅ `22:08:37` Panel URL present and uses HTTPS  
✅ `22:08:37` Auth method present: p12  
✅ `22:08:37` Complete event reports bootPersistence: enabled (lingering on)  

## No sensitive data in NDJSON output

✅ `22:08:37` Enrollment token not leaked in NDJSON output  

## Step status validation

✅ `22:08:37` create_directories step present  
✅ `22:08:37` generate_keypair step present  
✅ `22:08:37` enroll_panel step present  
✅ `22:08:37` save_config step present  
✅ `22:08:37` All step events have valid status values  

## Sync timer installed by setup

✅ `22:08:37` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is active after setup  
✅ `22:08:37` Sync timer lamalibre-lamaste-sync-json-test-3vm.timer is enabled (survives reboot with lingering)  
✅ `22:08:37` Sync timer first fires 5 seconds after activation  
✅ `22:08:37` Sync timer fires 30 seconds after each run  
✅ `22:08:37` Sync service is a oneshot  
✅ `22:08:37` Sync service runs '<global lamaste-agent> sync --label json-test-3vm --quiet'  
✅ `22:08:37` Sync service logs to the agent's sync.log  

## No tunnel assigned: the chisel client stays stopped

✅ `22:08:47` sync-state.json records the agent idle (no tunnel assigned)  
✅ `22:08:47` sync-state.json records 0 tunnels  
✅ `22:08:47` sync-state.json records no sync error  
✅ `22:09:34` Chisel unit of a tunnel-less agent never started across 45 s of syncs  
✅ `22:09:34` Chisel unit of a tunnel-less agent has not been restarted (NRestarts: 0)  
✅ `22:09:34` Status Sync: line reports no tunnels assigned  

## Cleanup: uninstall test agent

✅ `22:09:34` Agent uninstalled on agent VM  
✅ `22:09:34` Sync timer stopped after uninstall (state: inactive)  
✅ `22:09:35` Sync timer unit file removed by uninstall  
✅ `22:09:36` Agent cert revoked on host  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `38` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `38` |

