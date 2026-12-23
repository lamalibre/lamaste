# Lamaste E2E: 25 — User Access OTP Flow (Three-VM)

> Started at `2026-12-19 08:47:38 UTC`


## Pre-flight: onboarding + domain

✅ `08:47:38` Onboarding is complete  
ℹ️ `08:47:38` Using domain: test.lamaste.local  
ℹ️ `08:47:38` Test user: testuser  

## Admin creates a local grant for testuser

✅ `08:47:38` Grant created with .ok === true  
✅ `08:47:38` Grant has an id  
✅ `08:47:38` Local grant is NOT auto-consumed (used=false)  
ℹ️ `08:47:38` Created grant: d87dce6f-ece1-40c2-be1b-d4cc26422c5e  

## Authelia first-factor + TOTP as testuser

✅ `08:47:39` TOTP reset returned otpauth URI  
✅ `08:48:02` Authelia first-factor returns OK  
✅ `08:48:02` Authelia second-factor (TOTP) returns OK  

## GET /api/user-access/authorize → OTP in redirect fragment

✅ `08:48:03` /authorize returns HTTP 302  
✅ `08:48:03` Location redirects to lamalibre://callback  
✅ `08:48:03` Redirect fragment carries token=  
✅ `08:48:03` Redirect fragment carries the nonce we submitted  
✅ `08:48:03` OTP_TOKEN matches [a-f0-9]{64}  

## POST /api/user-access/exchange → Bearer session token

✅ `08:48:03` /exchange returns HTTP 200  
✅ `08:48:03` Exchange response has .ok === true  
✅ `08:48:03` Exchange response carries a sessionToken  
✅ `08:48:03` Exchange response echoes our username  
✅ `08:48:03` Second exchange (same OTP) returns 401 — single-use  

## GET /api/user-access/plugins with Bearer session

✅ `08:48:03` /plugins returns HTTP 200  
✅ `08:48:03` Granted plugin appears in the response  
✅ `08:48:04` /plugins without Bearer is 401  

## POST /api/user-access/enroll with Bearer — consume grant

✅ `08:48:04` /enroll returns HTTP 200  
✅ `08:48:04` /enroll returns an enrollmentToken  
✅ `08:48:04` /enroll returns a label derived from username+plugin  
✅ `08:48:04` /enroll echoes the plugin name  
ℹ️ `08:48:04` Enrollment minted label: testuser-herd  
✅ `08:48:04` Replay /enroll (same grantId) returns non-200 — grant consumed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

ℹ️ `08:48:04` Cleaning up test resources...  
