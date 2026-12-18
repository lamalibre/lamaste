# Lamaste E2E: 32 — Agent Panel Relay Auth (Three-VM)

> Started at `2026-12-18 22:18:11 UTC`


## Pre-flight: onboarding complete, test-agent enrolled

✅ `22:18:11` Onboarding is complete  
✅ `22:18:11` test-agent is enrolled  

## Expose the real agent panel

✅ `22:18:11` test-agent granted panel:expose  
✅ `22:18:11` lamaste-agentd is installed on the agent VM  
✅ `22:18:13` lamaste-agent panel --enable exposed the panel  
✅ `22:18:13` The panel tunnel reaches lamaste-agentd from the host's loopback  

## The vhost, the signing key, the public key

✅ `22:18:13` Panel vhost asks the panel to authorize every request  
✅ `22:18:13` Relay signing key is 0600 and the panel user's  
✅ `22:18:14` The agent reads the relay's public key  

## Through the vhost: relay assertions

✅ `22:18:14` Admin certificate: /api/status answered by lamaste-agentd  
✅ `22:18:14` Admin certificate: owner-only /api/plugins → 200  
✅ `22:18:14` A client-sent assertion header is replaced by the panel's  
✅ `22:18:14` test-agent's certificate: /api/status → 200  
✅ `22:18:14` test-agent's certificate: owner-only /api/plugins → 403  
✅ `22:18:14` test-agent's certificate claiming admin in headers is still test-agent  

## From the host's loopback: no header is proof

✅ `22:18:15` Forged admin certificate headers → 401  
✅ `22:18:15` Forged admin headers cannot reach plugin install → 401  
✅ `22:18:15` Forged Authelia identity headers → 401  
✅ `22:18:15` Made-up relay assertion → 401  
✅ `22:18:15` Percent-escaped /api path → 401  

## On the agent VM, as an unprivileged user: no header is proof

✅ `22:18:15` Forged admin certificate headers → 401  
✅ `22:18:15` Forged Remote-User → 401  
✅ `22:18:15` Percent-escaped /api path → 401  
✅ `22:18:15` agentd.token is not readable by other users  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `24` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `24` |

ℹ️ `22:18:15` Cleaning up test resources...  
