# Lamaste E2E: 20 — Agent-Side User Plugin Access (Three-VM)

> Started at `2026-12-18 22:09:46 UTC`


## Pre-flight: check VMs and onboarding

✅ `22:09:46` Onboarding complete  
ℹ️ `22:09:46` Using agent label: test-agent  

## 1. Create agent-side grant

✅ `22:09:46` Agent-side grant created: bd39a3c6-8df3-4cbe-a50f-5d84e904aae5  
✅ `22:09:46` Grant is created unconsumed (used=false): access, kept until revoked  
✅ `22:09:46` Grant target matches: agent:test-agent  

## 2. Verify Authelia access control updated

⏭️ `22:09:46` Authelia not installed — skipping config verification  

## 3. Plugin tunnel validation

✅ `22:09:47` Plugin tunnel without pluginName/agentLabel rejected (400)  
✅ `22:09:47` Plugin tunnel with reserved route 'api' rejected (400)  
✅ `22:09:47` Plugin tunnel with invalid pluginName rejected (400)  

## 4. Revoke agent-side grant

✅ `22:09:47` Agent-side grant revoked successfully  
✅ `22:09:47` Revoked grant no longer in list  

## 5. Cleanup

✅ `22:09:47` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `10` |
| **Failed** | `0` |
| **Skipped** | `1` |
| **Total** | `11` |

