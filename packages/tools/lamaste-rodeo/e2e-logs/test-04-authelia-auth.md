# Lamaste E2E: 04 — Authelia Authentication (Three-VM)

> Started at `2026-12-24 19:30:37 UTC`


## Pre-flight: verify onboarding is complete


## Create tunnel and establish connection

✅ `19:30:37` Tunnel creation returned ok: true  
✅ `19:30:37` Tunnel has an ID  
✅ `19:30:37` Tunnel is owned by test-agent  
ℹ️ `19:30:37` Created tunnel ID: 1c75f6af-37ec-4cbf-b521-c52c54fedf2c  
ℹ️ `19:30:41` Waiting for Chisel tunnel to establish...  
✅ `19:30:41` Chisel tunnel established  

## Test: unauthenticated access is redirected (from visitor VM)

✅ `19:30:41` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `19:30:41` Redirect points to Authelia portal (auth.test.lamaste.local)  

## Test: authenticated access succeeds (from visitor VM)

✅ `19:30:41` TOTP reset returned otpauth URI  
✅ `19:30:41` Extracted TOTP secret from otpauth URI  
✅ `19:31:03` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP) from visitor VM

ℹ️ `19:31:03` Generated TOTP code: 052022  
✅ `19:31:03` Second factor authentication succeeded (TOTP accepted)  
✅ `19:31:03` Authenticated request returns tunnel content  
✅ `19:31:03` Authenticated request returns HTTP 200  

## Test: invalid auth cookie is rejected (from visitor VM)

✅ `19:31:03` Invalid auth cookie rejected (HTTP 302)  
✅ `19:31:03` Invalid auth cookie does not return tunnel content  

## Test: Authelia portal is accessible (from visitor VM)

✅ `19:31:04` Authelia portal accessible at https://auth.test.lamaste.local (HTTP 200)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `15` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `15` |

ℹ️ `19:31:04` Cleaning up test resources...  
