# Lamaste E2E: 24 — Storage Servers and Bindings (Three-VM)

> Started at `2026-12-18 22:11:35 UTC`


## Initialize cleanup trap variables


## Pre-flight: check onboarding is complete

✅ `22:11:36` Onboarding is complete on host VM  

## Generate UUID for storage server

ℹ️ `22:11:36` Generated storage server id: 0ba53579-d538-4518-8628-f8b8a8ef3415  
✅ `22:11:36` Generated storage server UUID is non-empty  

## Initial storage servers list

✅ `22:11:36` Initial GET /api/storage/servers returns .servers as an array  

## Register storage server (fake credentials)

✅ `22:11:36` POST /api/storage/servers response .id matches request id  
✅ `22:11:36` POST /api/storage/servers response .label matches request  
✅ `22:11:36` POST /api/storage/servers response .bucket matches request  
✅ `22:11:36` POST /api/storage/servers response has .registeredAt  
✅ `22:11:36` POST /api/storage/servers response redacts accessKey  
✅ `22:11:36` POST /api/storage/servers response redacts secretKey  

## List after register includes new server

✅ `22:11:36` Newly registered server appears in GET /api/storage/servers  
✅ `22:11:36` GET /api/storage/servers does not leak accessKey  

## Duplicate register returns 409

✅ `22:11:36` Re-registering same UUID returns 409 Conflict  

## Invalid body returns 4xx

✅ `22:11:36` POST /api/storage/servers with non-uuid id rejected with 4xx/5xx  

## List bindings (initial)

✅ `22:11:36` GET /api/storage/bindings returns .bindings as array  

## Binding for missing plugin returns 404

✅ `22:11:37` POST /api/storage/bindings for plugin not in registry returns 404  

## Binding with invalid plugin name returns 4xx

✅ `22:11:37` POST /api/storage/bindings with invalid pluginName rejected with 4xx/5xx  

## GET binding for unbound plugin returns 404

✅ `22:11:37` GET /api/storage/bindings/:pluginName for unbound plugin returns 404  

## Delete storage server

✅ `22:11:37` DELETE /api/storage/servers/:id returns ok:true  

## Delete already-removed server returns 404

✅ `22:11:37` DELETE /api/storage/servers/:id for unknown id returns 404  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `19` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `19` |

ℹ️ `22:11:37` Cleaning up test resources...  
