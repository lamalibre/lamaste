# Lamaste E2E: 12 — Enrollment Token Lifecycle (Three-VM)

> Started at `2026-12-19 08:42:10 UTC`


## Pre-flight: check onboarding is complete

✅ `08:42:10` Onboarding is complete  

## Admin auth mode defaults to p12

✅ `08:42:10` Admin auth mode is p12  

## Create enrollment token on host

✅ `08:42:11` Token created  
✅ `08:42:11` Token value present (64 chars)  

## Public enrollment reachable from agent VM without mTLS

✅ `08:42:11` Enrollment endpoint reachable from agent VM without mTLS (HTTP 401)  

## Generate CSR on agent VM and enroll

✅ `08:42:11` Agent enrolled successfully  
✅ `08:42:11` Enrolled label matches  
✅ `08:42:11` Enrollment returns serial  

## Token replay rejected

✅ `08:42:12` Token replay rejected with 401  

## Enrolled agent in registry with hardware-bound method

✅ `08:42:12` Agent shows enrollmentMethod: hardware-bound  

## Verify lamaste-agent status shows enrolled agent

✅ `08:42:12` lamaste-agent status shows config present  
✅ `08:42:12` lamaste-agent status has a Sync: line  
✅ `08:42:12` Status Sync: line reports the timer installed  
✅ `08:42:12` Status Sync: line reports no failing sync  
✅ `08:42:12` Status Sync: line reports the timer running its program (last run under 120 s ago)  
✅ `08:42:12` Status Chisel: line shows the pinned release 1.12.0  
✅ `08:42:12` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is enabled  
✅ `08:42:12` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `08:42:13` Chisel unit is not running while the agent carries no tunnel (state: inactive)  
✅ `08:42:13` Agent config file exists after setup  

## Clean up: revoke test agent

✅ `08:42:14` Cleaned up test agent and temp files  

## Admin upgrade endpoint is locked down (B9)

✅ `08:42:15` Panel-initiated admin upgrade returns 503  
✅ `08:42:15` Error message references `lamaste-server reset-admin` recovery path  
✅ `08:42:15` Admin auth mode still p12 after refused upgrade  

## P12 rotation lockdown

✅ `08:42:15` P12 rotation blocked (HTTP 503)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

