# Lamaste E2E: 20 — Agent-Side User Plugin Access (Three-VM)

> Started at `2026-12-19 08:45:46 UTC`


## Pre-flight: check VMs and onboarding

✅ `08:45:46` Onboarding complete  
ℹ️ `08:45:46` Using agent label: test-agent  

## 1. Create agent-side grant

✅ `08:45:46` Agent-side grant created: a53bf3a1-9083-45c6-bdd8-b59d75b580ad  
✅ `08:45:46` Grant is created unconsumed (used=false): access, kept until revoked  
✅ `08:45:46` Grant target matches: agent:test-agent  

## 2. Verify Authelia access control updated

⏭️ `08:45:46` Authelia not installed — skipping config verification  

## 3. Plugin tunnel validation

✅ `08:45:47` Plugin tunnel without pluginName/agentLabel rejected (400)  
✅ `08:45:47` Plugin tunnel with reserved route 'api' rejected (400)  
✅ `08:45:47` Plugin tunnel with invalid pluginName rejected (400)  

## 4. Revoke agent-side grant

✅ `08:45:47` Agent-side grant revoked successfully  
✅ `08:45:47` Revoked grant no longer in list  

## 5. Cleanup

✅ `08:45:47` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `10` |
| **Failed** | `0` |
| **Skipped** | `1` |
| **Total** | `11` |

