# Lamaste E2E: 13 — Panel Built-in TOTP 2FA (Three-VM)

> Started at `2026-12-19 08:42:15 UTC`


## Pre-flight: check onboarding is complete

✅ `08:42:16` Onboarding complete, domain: test.lamaste.local  

## Default state: 2FA disabled

✅ `08:42:16` 2FA is disabled by default  

## Enable 2FA on host

✅ `08:42:16` Setup returns manual key  
✅ `08:42:16` 2FA enabled after confirm  

## Agent API calls still work without 2FA session

ℹ️ `08:42:19` Agent cannot reach panel — agent cert may not be enrolled yet  

## Admin request without cookie returns 401

✅ `08:42:19` Admin request without session cookie returns 401  

## Admin verifies and gets session cookie

ℹ️ `08:42:19` Waiting 12s for next TOTP window...  
✅ `08:42:31` Admin verified with TOTP code  
✅ `08:42:31` Session cookie received  
✅ `08:42:31` Authenticated request with cookie returns 200  

## Disable 2FA and verify IP restored

ℹ️ `08:42:31` Waiting 30s for next TOTP window...  
✅ `08:43:02` 2FA disabled successfully  
✅ `08:43:04` IP:9292 access restored after disabling 2FA  
✅ `08:43:04` 2FA is disabled at end of test  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `11` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `11` |

