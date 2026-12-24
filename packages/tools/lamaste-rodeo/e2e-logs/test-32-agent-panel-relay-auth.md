# Lamaste E2E: 32 — Agent Panel Relay Auth (Three-VM)

> Started at `2026-12-24 19:45:12 UTC`


## Pre-flight: onboarding complete, test-agent enrolled

✅ `19:45:12` Onboarding is complete  
✅ `19:45:13` test-agent is enrolled  

## Expose the real agent panel

✅ `19:45:13` test-agent granted panel:expose  
✅ `19:45:13` lamaste-agentd is installed on the agent VM  
✅ `19:45:15` lamaste-agent panel --enable exposed the panel  
✅ `19:45:15` The panel tunnel reaches lamaste-agentd from the host's loopback  

## The vhost, the signing key, the public key

✅ `19:45:15` Panel vhost asks the panel to authorize every request  
✅ `19:45:15` Relay signing key is 0600 and the panel user's  
✅ `19:45:16` The agent reads the relay's public key  

## Through the vhost: relay assertions

✅ `19:45:16` Admin certificate: /api/status answered by lamaste-agentd  
✅ `19:45:16` Admin certificate: owner-only /api/plugins → 200  
✅ `19:45:16` A client-sent assertion header is replaced by the panel's  
✅ `19:45:16` test-agent's certificate: /api/status → 200  
✅ `19:45:16` test-agent's certificate: owner-only /api/plugins → 403  
✅ `19:45:17` test-agent's certificate claiming admin in headers is still test-agent  

## From the host's loopback: no header is proof

✅ `19:45:17` Forged admin certificate headers → 401  
✅ `19:45:17` Forged admin headers cannot reach plugin install → 401  
✅ `19:45:17` Forged Authelia identity headers → 401  
✅ `19:45:17` Made-up relay assertion → 401  
✅ `19:45:17` Percent-escaped /api path → 401  

## On the agent VM, as an unprivileged user: no header is proof

✅ `19:45:17` Forged admin certificate headers → 401  
✅ `19:45:17` Forged Remote-User → 401  
✅ `19:45:17` Percent-escaped /api path → 401  
✅ `19:45:18` agentd.token is not readable by other users  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `24` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `24` |

ℹ️ `19:45:18` Cleaning up test resources...  
