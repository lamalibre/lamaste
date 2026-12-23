# Lamaste E2E: 27 — Enrollment Public Endpoints (Three-VM)

> Started at `2026-12-19 08:48:12 UTC`


## Initialize cleanup-referenced variables


## Pre-flight: onboarding complete

✅ `08:48:12` Onboarding is COMPLETED  

## Admin creates enrollment token for enroll-public-27

✅ `08:48:12` POST /certs/agent/enroll returns 200  
✅ `08:48:12` Token response ok=true  
✅ `08:48:12` Enrollment token value is non-empty  

## Generate CSR on agent VM

✅ `08:48:12` CSR contains BEGIN CERTIFICATE REQUEST marker  

## POST /api/enroll/ from agent VM without mTLS

✅ `08:48:13` POST /api/enroll/ returns ok=true  
✅ `08:48:13` Enroll response .label matches requested label  
✅ `08:48:13` Enroll response .serial is non-empty  
✅ `08:48:13` Enroll response .cert is non-empty  

## Negative: POST /api/enroll/ with invalid token returns 401

✅ `08:48:13` POST /api/enroll/ with invalid token returns 401  

## POST /api/enroll/lookup returns pending token label

✅ `08:48:13` Second enrollment token captured for lookup test  
✅ `08:48:14` POST /api/enroll/lookup returns ok=true  
✅ `08:48:14` Lookup .label matches issued token label  

## Negative: POST /api/enroll/lookup with invalid token returns 401

✅ `08:48:14` POST /api/enroll/lookup with invalid token returns 401  

## DELETE /api/certs/agent/enroll/:label revokes the unused lookup token

✅ `08:48:14` DELETE /certs/agent/enroll/:label returns 200  
✅ `08:48:14` Delete response .revoked=true (unused token was removed)  
✅ `08:48:28` Lookup of revoked token returns 401  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `17` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `17` |

ℹ️ `08:48:28` Cleaning up test resources...  
