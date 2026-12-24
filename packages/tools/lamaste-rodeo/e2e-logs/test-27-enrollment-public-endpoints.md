# Lamaste E2E: 27 — Enrollment Public Endpoints (Three-VM)

> Started at `2026-12-24 19:38:49 UTC`


## Initialize cleanup-referenced variables


## Pre-flight: onboarding complete

✅ `19:38:49` Onboarding is COMPLETED  

## Admin creates enrollment token for enroll-public-27

✅ `19:38:49` POST /certs/agent/enroll returns 200  
✅ `19:38:49` Token response ok=true  
✅ `19:38:49` Enrollment token value is non-empty  

## Generate CSR on agent VM

✅ `19:38:49` CSR contains BEGIN CERTIFICATE REQUEST marker  

## POST /api/enroll/ from agent VM without mTLS

✅ `19:38:50` POST /api/enroll/ returns ok=true  
✅ `19:38:50` Enroll response .label matches requested label  
✅ `19:38:50` Enroll response .serial is non-empty  
✅ `19:38:50` Enroll response .cert is non-empty  

## Negative: POST /api/enroll/ with invalid token returns 401

✅ `19:38:50` POST /api/enroll/ with invalid token returns 401  

## POST /api/enroll/lookup returns pending token label

✅ `19:38:50` Second enrollment token captured for lookup test  
✅ `19:38:51` POST /api/enroll/lookup returns ok=true  
✅ `19:38:51` Lookup .label matches issued token label  

## Negative: POST /api/enroll/lookup with invalid token returns 401

✅ `19:38:51` POST /api/enroll/lookup with invalid token returns 401  

## DELETE /api/certs/agent/enroll/:label revokes the unused lookup token

✅ `19:38:51` DELETE /certs/agent/enroll/:label returns 200  
✅ `19:38:51` Delete response .revoked=true (unused token was removed)  
✅ `19:39:05` Lookup of revoked token returns 401  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `17` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `17` |

ℹ️ `19:39:05` Cleaning up test resources...  
