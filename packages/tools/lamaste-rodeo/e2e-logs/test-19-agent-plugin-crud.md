# Lamaste E2E: 19 — Agent Plugin CRUD

> Started at `2026-12-19 08:45:40 UTC`


## Pre-flight: check onboarding is complete

✅ `08:45:40` Onboarding is complete  

## Start agent panel service

✅ `08:45:41` lamaste-agentd is installed on the agent VM  
✅ `08:45:43` Agent panel started on port 9393  

## GET /plugins — empty list

✅ `08:45:43` Plugin list is initially empty  

## Install validation — missing body

✅ `08:45:43` Install without packageName returns 400  

## Install validation — non-lamalibre scope

✅ `08:45:43` Install with non-@lamalibre/ scope returns 400  

## Plugin name validation — reserved names

✅ `08:45:43` Reserved name 'plugins' rejected  
✅ `08:45:43` Reserved name 'agents' rejected  

## Plugin name validation — invalid characters

✅ `08:45:44` Name with dots rejected  
✅ `08:45:44` Name with slashes rejected  
✅ `08:45:44` Uppercase name rejected  

## Operations on nonexistent plugin

✅ `08:45:44` Enable nonexistent plugin returns 400  
✅ `08:45:44` Disable nonexistent plugin returns 400  
✅ `08:45:44` Delete nonexistent plugin returns 400  

## Check-update and bundle for nonexistent plugin

✅ `08:45:45` Check-update nonexistent returns 400  
✅ `08:45:45` Bundle nonexistent returns 404  

## Auth validation — requests without credentials

✅ `08:45:45` Request without credentials returns 401  
✅ `08:45:45` Health endpoint accessible without auth  

## Auth validation — forged certificate headers

✅ `08:45:45` Forged agent certificate headers are refused (401)  
✅ `08:45:45` Forged admin certificate headers are refused (401)  
✅ `08:45:45` Percent-escaped /api path without credentials is refused (401)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `21` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `21` |

