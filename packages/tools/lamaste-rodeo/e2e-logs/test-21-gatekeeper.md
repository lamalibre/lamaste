# Lamaste E2E: 21 — Gatekeeper Authorization (Three-VM)

> Started at `2026-12-19 08:45:47 UTC`


## Pre-flight

✅ `08:45:47` Onboarding is complete  
✅ `08:45:47` Gatekeeper proxy available  
✅ `08:45:48` Gatekeeper service healthy on port 9294  
✅ `08:45:48` Gatekeeper API secret file exists  
✅ `08:45:48` Gatekeeper secret file has 0600 permissions  

## 1. Group CRUD

✅ `08:45:48` Create group three-vm-devs  
✅ `08:45:48` Create group three-vm-ops  
✅ `08:45:49` Group three-vm-devs has 2 members  

## 2. Grant CRUD and Access Checks

✅ `08:45:49` Create user grant (alice → tunnel-001)  
✅ `08:45:49` Create group grant (three-vm-ops → tunnel-002)  
✅ `08:45:49` Alice has access via direct grant  
✅ `08:45:49` Charlie has access via group grant  
✅ `08:45:49` Bob denied (not in three-vm-ops)  

## 3. Settings and Cache

✅ `08:45:50` Access logging enabled  
✅ `08:45:50` Cache bust  

## 4. Group Cascade Delete

✅ `08:45:50` Cascade deleted 1 grant(s) on group deletion  
✅ `08:45:50` Charlie denied after group deletion  

## 5. Gatekeeper API Secret Enforcement

✅ `08:45:50` Direct gatekeeper API access without secret rejected  

## 6. Cleanup

ℹ️ `08:45:51` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `18` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `18` |

