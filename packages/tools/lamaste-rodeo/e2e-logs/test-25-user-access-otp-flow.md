# Lamaste E2E: 25 — User Access OTP Flow (Three-VM)

> Started at `2026-12-24 19:38:27 UTC`


## Pre-flight: onboarding + domain

✅ `19:38:27` Onboarding is complete  
ℹ️ `19:38:27` Using domain: test.lamaste.local  
ℹ️ `19:38:27` Test user: testuser  

## Admin creates a local grant for testuser

✅ `19:38:27` Grant created with .ok === true  
✅ `19:38:27` Grant has an id  
✅ `19:38:27` Local grant is NOT auto-consumed (used=false)  
ℹ️ `19:38:27` Created grant: 34c0e6b1-88b4-4c77-93c8-709d8e74d058  

## Authelia first-factor + TOTP as testuser

✅ `19:38:28` TOTP reset returned otpauth URI  
✅ `19:38:32` Authelia first-factor returns OK  
✅ `19:38:32` Authelia second-factor (TOTP) returns OK  

## GET /api/user-access/authorize → OTP in redirect fragment

✅ `19:38:33` /authorize returns HTTP 302  
✅ `19:38:33` Location redirects to lamalibre://callback  
✅ `19:38:33` Redirect fragment carries token=  
✅ `19:38:33` Redirect fragment carries the nonce we submitted  
✅ `19:38:33` OTP_TOKEN matches [a-f0-9]{64}  

## POST /api/user-access/exchange → Bearer session token

✅ `19:38:33` /exchange returns HTTP 200  
✅ `19:38:33` Exchange response has .ok === true  
✅ `19:38:33` Exchange response carries a sessionToken  
✅ `19:38:33` Exchange response echoes our username  
✅ `19:38:33` Second exchange (same OTP) returns 401 — single-use  

## GET /api/user-access/plugins with Bearer session

✅ `19:38:33` /plugins returns HTTP 200  
✅ `19:38:33` Granted plugin appears in the response  
✅ `19:38:33` /plugins without Bearer is 401  

## POST /api/user-access/enroll with Bearer — consume grant

✅ `19:38:34` /enroll returns HTTP 200  
✅ `19:38:34` /enroll returns an enrollmentToken  
✅ `19:38:34` /enroll returns a label derived from username+plugin  
✅ `19:38:34` /enroll echoes the plugin name  
ℹ️ `19:38:34` Enrollment minted label: testuser-herd  
✅ `19:38:34` Replay /enroll (same grantId) returns non-200 — grant consumed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

ℹ️ `19:38:34` Cleaning up test resources...  
