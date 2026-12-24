# Lamaste E2E: 20 — Agent-Side User Plugin Access (Three-VM)

> Started at `2026-12-24 19:36:35 UTC`


## Pre-flight: check VMs and onboarding

✅ `19:36:35` Onboarding complete  
ℹ️ `19:36:35` Using agent label: test-agent  

## 1. Create agent-side grant

✅ `19:36:35` Agent-side grant created: 585d657e-1b22-4c3b-bc03-9ec295d4fe36  
✅ `19:36:35` Grant is created unconsumed (used=false): access, kept until revoked  
✅ `19:36:35` Grant target matches: agent:test-agent  

## 2. Verify Authelia access control updated

⏭️ `19:36:35` Authelia not installed — skipping config verification  

## 3. Plugin tunnel validation

✅ `19:36:36` Plugin tunnel without pluginName/agentLabel rejected (400)  
✅ `19:36:36` Plugin tunnel with reserved route 'api' rejected (400)  
✅ `19:36:36` Plugin tunnel with invalid pluginName rejected (400)  

## 4. Revoke agent-side grant

✅ `19:36:36` Agent-side grant revoked successfully  
✅ `19:36:36` Revoked grant no longer in list  

## 5. Cleanup

✅ `19:36:36` Cleanup complete  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `10` |
| **Failed** | `0` |
| **Skipped** | `1` |
| **Total** | `11` |

