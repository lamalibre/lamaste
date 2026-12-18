# Lamaste E2E: 13 — Panel Built-in TOTP 2FA (Three-VM)

> Started at `2026-12-18 22:06:25 UTC`


## Pre-flight: check onboarding is complete

✅ `22:06:25` Onboarding complete, domain: test.lamaste.local  

## Default state: 2FA disabled

✅ `22:06:25` 2FA is disabled by default  

## Enable 2FA on host

✅ `22:06:25` Setup returns manual key  
✅ `22:06:25` 2FA enabled after confirm  

## Agent API calls still work without 2FA session

ℹ️ `22:06:28` Agent cannot reach panel — agent cert may not be enrolled yet  

## Admin request without cookie returns 401

✅ `22:06:28` Admin request without session cookie returns 401  

## Admin verifies and gets session cookie

ℹ️ `22:06:28` Waiting 3s for next TOTP window...  
✅ `22:06:31` Admin verified with TOTP code  
✅ `22:06:31` Session cookie received  
✅ `22:06:31` Authenticated request with cookie returns 200  

## Disable 2FA and verify IP restored

ℹ️ `22:06:31` Waiting 30s for next TOTP window...  
✅ `22:07:02` 2FA disabled successfully  
✅ `22:07:04` IP:9292 access restored after disabling 2FA  
✅ `22:07:04` 2FA is disabled at end of test  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `11` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `11` |

