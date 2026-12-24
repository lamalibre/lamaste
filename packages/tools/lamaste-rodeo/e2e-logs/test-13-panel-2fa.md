# Lamaste E2E: 13 — Panel Built-in TOTP 2FA (Three-VM)

> Started at `2026-12-24 19:33:09 UTC`


## Pre-flight: check onboarding is complete

✅ `19:33:09` Onboarding complete, domain: test.lamaste.local  

## Default state: 2FA disabled

✅ `19:33:09` 2FA is disabled by default  

## Enable 2FA on host

✅ `19:33:09` Setup returns manual key  
✅ `19:33:09` 2FA enabled after confirm  

## Agent API calls still work without 2FA session

ℹ️ `19:33:12` Agent cannot reach panel — agent cert may not be enrolled yet  

## Admin request without cookie returns 401

✅ `19:33:12` Admin request without session cookie returns 401  

## Admin verifies and gets session cookie

ℹ️ `19:33:12` Waiting 19s for next TOTP window...  
✅ `19:33:31` Admin verified with TOTP code  
✅ `19:33:31` Session cookie received  
✅ `19:33:31` Authenticated request with cookie returns 200  

## Disable 2FA and verify IP restored

ℹ️ `19:33:31` Waiting 30s for next TOTP window...  
✅ `19:34:02` 2FA disabled successfully  
✅ `19:34:04` IP:9292 access restored after disabling 2FA  
✅ `19:34:04` 2FA is disabled at end of test  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `11` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `11` |

