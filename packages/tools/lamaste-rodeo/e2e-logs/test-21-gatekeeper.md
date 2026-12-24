# Lamaste E2E: 21 — Gatekeeper Authorization (Three-VM)

> Started at `2026-12-24 19:36:36 UTC`


## Pre-flight

✅ `19:36:36` Onboarding is complete  
✅ `19:36:36` Gatekeeper proxy available  
✅ `19:36:36` Gatekeeper service healthy on port 9294  
✅ `19:36:36` Gatekeeper API secret file exists  
✅ `19:36:36` Gatekeeper secret file has 0600 permissions  

## 1. Group CRUD

✅ `19:36:37` Create group three-vm-devs  
✅ `19:36:37` Create group three-vm-ops  
✅ `19:36:37` Group three-vm-devs has 2 members  

## 2. Grant CRUD and Access Checks

✅ `19:36:37` Create user grant (alice → tunnel-001)  
✅ `19:36:37` Create group grant (three-vm-ops → tunnel-002)  
✅ `19:36:37` Alice has access via direct grant  
✅ `19:36:38` Charlie has access via group grant  
✅ `19:36:38` Bob denied (not in three-vm-ops)  

## 3. Settings and Cache

✅ `19:36:38` Access logging enabled  
✅ `19:36:38` Cache bust  

## 4. Group Cascade Delete

✅ `19:36:38` Cascade deleted 1 grant(s) on group deletion  
✅ `19:36:38` Charlie denied after group deletion  

## 5. Gatekeeper API Secret Enforcement

✅ `19:36:39` Direct gatekeeper API access without secret rejected  

## 6. Cleanup

ℹ️ `19:36:39` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `18` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `18` |

