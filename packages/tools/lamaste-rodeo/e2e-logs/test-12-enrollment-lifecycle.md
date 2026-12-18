# Lamaste E2E: 12 — Enrollment Token Lifecycle (Three-VM)

> Started at `2026-12-18 22:06:21 UTC`


## Pre-flight: check onboarding is complete

✅ `22:06:21` Onboarding is complete  

## Admin auth mode defaults to p12

✅ `22:06:21` Admin auth mode is p12  

## Create enrollment token on host

✅ `22:06:21` Token created  
✅ `22:06:21` Token value present (64 chars)  

## Public enrollment reachable from agent VM without mTLS

✅ `22:06:21` Enrollment endpoint reachable from agent VM without mTLS (HTTP 401)  

## Generate CSR on agent VM and enroll

✅ `22:06:22` Agent enrolled successfully  
✅ `22:06:22` Enrolled label matches  
✅ `22:06:22` Enrollment returns serial  

## Token replay rejected

✅ `22:06:22` Token replay rejected with 401  

## Enrolled agent in registry with hardware-bound method

✅ `22:06:22` Agent shows enrollmentMethod: hardware-bound  

## Verify lamaste-agent status shows enrolled agent

✅ `22:06:22` lamaste-agent status shows config present  
✅ `22:06:22` lamaste-agent status has a Sync: line  
✅ `22:06:22` Status Sync: line reports the timer installed  
✅ `22:06:22` Status Sync: line reports no failing sync  
✅ `22:06:22` Status Sync: line reports the timer running its program (last run under 120 s ago)  
✅ `22:06:22` Status Chisel: line shows the pinned release 1.12.0  
✅ `22:06:22` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is enabled  
✅ `22:06:23` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `22:06:23` Chisel unit is not running while the agent carries no tunnel (state: inactive)  
✅ `22:06:23` Agent config file exists after setup  

## Clean up: revoke test agent

✅ `22:06:24` Cleaned up test agent and temp files  

## Admin upgrade endpoint is locked down (B9)

✅ `22:06:24` Panel-initiated admin upgrade returns 503  
✅ `22:06:24` Error message references `lamaste-server reset-admin` recovery path  
✅ `22:06:24` Admin auth mode still p12 after refused upgrade  

## P12 rotation lockdown

✅ `22:06:25` P12 rotation blocked (HTTP 503)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

