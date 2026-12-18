# Lamaste E2E: 04 — Authelia Authentication (Three-VM)

> Started at `2026-12-18 22:03:37 UTC`


## Pre-flight: verify onboarding is complete


## Create tunnel and establish connection

✅ `22:03:37` Tunnel creation returned ok: true  
✅ `22:03:37` Tunnel has an ID  
✅ `22:03:37` Tunnel is owned by test-agent  
ℹ️ `22:03:37` Created tunnel ID: 5848ede1-a7fc-45c7-9c53-da4f0fc5c824  
ℹ️ `22:03:41` Waiting for Chisel tunnel to establish...  
✅ `22:03:41` Chisel tunnel established  

## Test: unauthenticated access is redirected (from visitor VM)

✅ `22:03:41` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `22:03:41` Redirect points to Authelia portal (auth.test.lamaste.local)  

## Test: authenticated access succeeds (from visitor VM)

✅ `22:03:41` TOTP reset returned otpauth URI  
✅ `22:03:41` Extracted TOTP secret from otpauth URI  
✅ `22:04:02` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP) from visitor VM

ℹ️ `22:04:02` Generated TOTP code: 084725  
✅ `22:04:03` Second factor authentication succeeded (TOTP accepted)  
✅ `22:04:03` Authenticated request returns tunnel content  
✅ `22:04:03` Authenticated request returns HTTP 200  

## Test: invalid auth cookie is rejected (from visitor VM)

✅ `22:04:03` Invalid auth cookie rejected (HTTP 302)  
✅ `22:04:03` Invalid auth cookie does not return tunnel content  

## Test: Authelia portal is accessible (from visitor VM)

✅ `22:04:03` Authelia portal accessible at https://auth.test.lamaste.local (HTTP 200)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `15` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `15` |

ℹ️ `22:04:03` Cleaning up test resources...  
