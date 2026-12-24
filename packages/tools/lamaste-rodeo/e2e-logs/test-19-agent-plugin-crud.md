# Lamaste E2E: 19 — Agent Plugin CRUD

> Started at `2026-12-24 19:36:31 UTC`


## Pre-flight: check onboarding is complete

✅ `19:36:31` Onboarding is complete  

## Start agent panel service

✅ `19:36:31` lamaste-agentd is installed on the agent VM  
✅ `19:36:32` Agent panel started on port 9393  

## GET /plugins — empty list

✅ `19:36:32` Plugin list is initially empty  

## Install validation — missing body

✅ `19:36:32` Install without packageName returns 400  

## Install validation — non-lamalibre scope

✅ `19:36:32` Install with non-@lamalibre/ scope returns 400  

## Plugin name validation — reserved names

✅ `19:36:33` Reserved name 'plugins' rejected  
✅ `19:36:33` Reserved name 'agents' rejected  

## Plugin name validation — invalid characters

✅ `19:36:33` Name with dots rejected  
✅ `19:36:33` Name with slashes rejected  
✅ `19:36:33` Uppercase name rejected  

## Operations on nonexistent plugin

✅ `19:36:33` Enable nonexistent plugin returns 400  
✅ `19:36:33` Disable nonexistent plugin returns 400  
✅ `19:36:34` Delete nonexistent plugin returns 400  

## Check-update and bundle for nonexistent plugin

✅ `19:36:34` Check-update nonexistent returns 400  
✅ `19:36:34` Bundle nonexistent returns 404  

## Auth validation — requests without credentials

✅ `19:36:34` Request without credentials returns 401  
✅ `19:36:34` Health endpoint accessible without auth  

## Auth validation — forged certificate headers

✅ `19:36:34` Forged agent certificate headers are refused (401)  
✅ `19:36:34` Forged admin certificate headers are refused (401)  
✅ `19:36:34` Percent-escaped /api path without credentials is refused (401)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `21` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `21` |

