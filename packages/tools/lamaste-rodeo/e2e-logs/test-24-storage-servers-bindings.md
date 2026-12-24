# Lamaste E2E: 24 — Storage Servers and Bindings (Three-VM)

> Started at `2026-12-24 19:38:25 UTC`


## Initialize cleanup trap variables


## Pre-flight: check onboarding is complete

✅ `19:38:25` Onboarding is complete on host VM  

## Generate UUID for storage server

ℹ️ `19:38:25` Generated storage server id: 30d3dca3-c5ef-4f35-8c35-b7b20af56177  
✅ `19:38:25` Generated storage server UUID is non-empty  

## Initial storage servers list

✅ `19:38:25` Initial GET /api/storage/servers returns .servers as an array  

## Register storage server (fake credentials)

✅ `19:38:25` POST /api/storage/servers response .id matches request id  
✅ `19:38:25` POST /api/storage/servers response .label matches request  
✅ `19:38:25` POST /api/storage/servers response .bucket matches request  
✅ `19:38:25` POST /api/storage/servers response has .registeredAt  
✅ `19:38:25` POST /api/storage/servers response redacts accessKey  
✅ `19:38:25` POST /api/storage/servers response redacts secretKey  

## List after register includes new server

✅ `19:38:26` Newly registered server appears in GET /api/storage/servers  
✅ `19:38:26` GET /api/storage/servers does not leak accessKey  

## Duplicate register returns 409

✅ `19:38:26` Re-registering same UUID returns 409 Conflict  

## Invalid body returns 4xx

✅ `19:38:26` POST /api/storage/servers with non-uuid id rejected with 4xx/5xx  

## List bindings (initial)

✅ `19:38:26` GET /api/storage/bindings returns .bindings as array  

## Binding for missing plugin returns 404

✅ `19:38:26` POST /api/storage/bindings for plugin not in registry returns 404  

## Binding with invalid plugin name returns 4xx

✅ `19:38:26` POST /api/storage/bindings with invalid pluginName rejected with 4xx/5xx  

## GET binding for unbound plugin returns 404

✅ `19:38:26` GET /api/storage/bindings/:pluginName for unbound plugin returns 404  

## Delete storage server

✅ `19:38:27` DELETE /api/storage/servers/:id returns ok:true  

## Delete already-removed server returns 404

✅ `19:38:27` DELETE /api/storage/servers/:id for unknown id returns 404  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `19` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `19` |

ℹ️ `19:38:27` Cleaning up test resources...  
