# Lamaste E2E: 25 — User Access OTP Flow (Three-VM)

> Started at `2026-12-18 22:11:37 UTC`


## Pre-flight: onboarding + domain

✅ `22:11:37` Onboarding is complete  
ℹ️ `22:11:37` Using domain: test.lamaste.local  
ℹ️ `22:11:37` Test user: testuser  

## Admin creates a local grant for testuser

✅ `22:11:37` Grant created with .ok === true  
✅ `22:11:37` Grant has an id  
✅ `22:11:37` Local grant is NOT auto-consumed (used=false)  
ℹ️ `22:11:37` Created grant: 1959c2db-3cd1-452c-901a-9819b54549f5  

## Authelia first-factor + TOTP as testuser

✅ `22:11:38` TOTP reset returned otpauth URI  
✅ `22:12:02` Authelia first-factor returns OK  
✅ `22:12:02` Authelia second-factor (TOTP) returns OK  

## GET /api/user-access/authorize → OTP in redirect fragment

✅ `22:12:02` /authorize returns HTTP 302  
✅ `22:12:02` Location redirects to lamalibre://callback  
✅ `22:12:02` Redirect fragment carries token=  
✅ `22:12:02` Redirect fragment carries the nonce we submitted  
✅ `22:12:02` OTP_TOKEN matches [a-f0-9]{64}  

## POST /api/user-access/exchange → Bearer session token

✅ `22:12:03` /exchange returns HTTP 200  
✅ `22:12:03` Exchange response has .ok === true  
✅ `22:12:03` Exchange response carries a sessionToken  
✅ `22:12:03` Exchange response echoes our username  
✅ `22:12:03` Second exchange (same OTP) returns 401 — single-use  

## GET /api/user-access/plugins with Bearer session

✅ `22:12:03` /plugins returns HTTP 200  
✅ `22:12:03` Granted plugin appears in the response  
✅ `22:12:03` /plugins without Bearer is 401  

## POST /api/user-access/enroll with Bearer — consume grant

✅ `22:12:03` /enroll returns HTTP 200  
✅ `22:12:03` /enroll returns an enrollmentToken  
✅ `22:12:03` /enroll returns a label derived from username+plugin  
✅ `22:12:03` /enroll echoes the plugin name  
ℹ️ `22:12:03` Enrollment minted label: testuser-herd  
✅ `22:12:03` Replay /enroll (same grantId) returns non-200 — grant consumed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `25` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `25` |

ℹ️ `22:12:03` Cleaning up test resources...  
