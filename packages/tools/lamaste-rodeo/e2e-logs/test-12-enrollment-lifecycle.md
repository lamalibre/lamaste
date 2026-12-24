# Lamaste E2E: 12 — Enrollment Token Lifecycle (Three-VM)

> Started at `2026-12-24 19:33:04 UTC`


## Pre-flight: check onboarding is complete

✅ `19:33:04` Onboarding is complete  

## Admin auth mode defaults to p12

✅ `19:33:04` Admin auth mode is p12  

## Create enrollment token on host

✅ `19:33:05` Token created  
✅ `19:33:05` Token value present (64 chars)  

## Public enrollment reachable from agent VM without mTLS

✅ `19:33:05` Enrollment endpoint reachable from agent VM without mTLS (HTTP 401)  

## Generate CSR on agent VM and enroll

✅ `19:33:05` Agent enrolled successfully  
✅ `19:33:05` Enrolled label matches  
✅ `19:33:05` Enrollment returns serial  

## Token replay rejected

✅ `19:33:06` Token replay rejected with 401  

## Enrolled agent in registry with hardware-bound method

✅ `19:33:06` Agent shows enrollmentMethod: hardware-bound  

## Verify lamaste-agent status shows enrolled agent

✅ `19:33:06` lamaste-agent status shows config present  
✅ `19:33:06` lamaste-agent status has a Sync: line  
✅ `19:33:06` Status Sync: line reports the timer installed  
✅ `19:33:06` Status Sync: line reports no failing sync  
✅ `19:33:06` Status Sync: line reports the timer running its program (last run under 120 s ago)  
✅ `19:33:06` Status Chisel: line shows the pinned release 1.12.0  
✅ `19:33:06` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is enabled  
✅ `19:33:06` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `19:33:07` Chisel unit is not running while the agent carries no tunnel (state: inactive)  
✅ `19:33:07` Agent config file exists after setup  

## Clean up: revoke test agent

✅ `19:33:08` Cleaned up test agent and temp files  

## Admin upgrade endpoint is locked down (B9)

✅ `19:33:08` Panel-initiated admin upgrade returns 503  
✅ `19:33:08` Error message references `lamaste-server reset-admin` recovery path  
✅ `19:33:09` Admin auth mode still p12 after refused upgrade  

## P12 rotation lockdown

✅ `19:33:09` P12 rotation blocked (HTTP 503)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

