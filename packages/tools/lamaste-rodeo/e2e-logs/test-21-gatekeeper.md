# Lamaste E2E: 21 — Gatekeeper Authorization (Three-VM)

> Started at `2026-12-18 22:09:47 UTC`


## Pre-flight

✅ `22:09:47` Onboarding is complete  
✅ `22:09:47` Gatekeeper proxy available  
✅ `22:09:47` Gatekeeper service healthy on port 9294  
✅ `22:09:47` Gatekeeper API secret file exists  
✅ `22:09:48` Gatekeeper secret file has 0600 permissions  

## 1. Group CRUD

✅ `22:09:48` Create group three-vm-devs  
✅ `22:09:48` Create group three-vm-ops  
✅ `22:09:48` Group three-vm-devs has 2 members  

## 2. Grant CRUD and Access Checks

✅ `22:09:48` Create user grant (alice → tunnel-001)  
✅ `22:09:49` Create group grant (three-vm-ops → tunnel-002)  
✅ `22:09:49` Alice has access via direct grant  
✅ `22:09:49` Charlie has access via group grant  
✅ `22:09:49` Bob denied (not in three-vm-ops)  

## 3. Settings and Cache

✅ `22:09:49` Access logging enabled  
✅ `22:09:49` Cache bust  

## 4. Group Cascade Delete

✅ `22:09:49` Cascade deleted 1 grant(s) on group deletion  
✅ `22:09:50` Charlie denied after group deletion  

## 5. Gatekeeper API Secret Enforcement

✅ `22:09:50` Direct gatekeeper API access without secret rejected  

## 6. Cleanup

ℹ️ `22:09:50` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `18` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `18` |

