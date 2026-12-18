# Lamaste E2E: 27 — Enrollment Public Endpoints (Three-VM)

> Started at `2026-12-18 22:12:11 UTC`


## Initialize cleanup-referenced variables


## Pre-flight: onboarding complete

✅ `22:12:11` Onboarding is COMPLETED  

## Admin creates enrollment token for enroll-public-27

✅ `22:12:11` POST /certs/agent/enroll returns 200  
✅ `22:12:11` Token response ok=true  
✅ `22:12:11` Enrollment token value is non-empty  

## Generate CSR on agent VM

✅ `22:12:12` CSR contains BEGIN CERTIFICATE REQUEST marker  

## POST /api/enroll/ from agent VM without mTLS

✅ `22:12:12` POST /api/enroll/ returns ok=true  
✅ `22:12:12` Enroll response .label matches requested label  
✅ `22:12:12` Enroll response .serial is non-empty  
✅ `22:12:12` Enroll response .cert is non-empty  

## Negative: POST /api/enroll/ with invalid token returns 401

✅ `22:12:12` POST /api/enroll/ with invalid token returns 401  

## POST /api/enroll/lookup returns pending token label

✅ `22:12:12` Second enrollment token captured for lookup test  
✅ `22:12:12` POST /api/enroll/lookup returns ok=true  
✅ `22:12:12` Lookup .label matches issued token label  

## Negative: POST /api/enroll/lookup with invalid token returns 401

✅ `22:12:13` POST /api/enroll/lookup with invalid token returns 401  

## DELETE /api/certs/agent/enroll/:label revokes the unused lookup token

✅ `22:12:13` DELETE /certs/agent/enroll/:label returns 200  
✅ `22:12:13` Delete response .revoked=true (unused token was removed)  
✅ `22:12:26` Lookup of revoked token returns 401  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `17` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `17` |

ℹ️ `22:12:27` Cleaning up test resources...  
