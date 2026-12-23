# Lamaste E2E: 32 — Agent Panel Relay Auth (Three-VM)

> Started at `2026-12-19 08:54:09 UTC`


## Pre-flight: onboarding complete, test-agent enrolled

✅ `08:54:09` Onboarding is complete  
✅ `08:54:09` test-agent is enrolled  

## Expose the real agent panel

✅ `08:54:09` test-agent granted panel:expose  
✅ `08:54:09` lamaste-agentd is installed on the agent VM  
✅ `08:54:12` lamaste-agent panel --enable exposed the panel  
✅ `08:54:12` The panel tunnel reaches lamaste-agentd from the host's loopback  

## The vhost, the signing key, the public key

✅ `08:54:12` Panel vhost asks the panel to authorize every request  
✅ `08:54:12` Relay signing key is 0600 and the panel user's  
✅ `08:54:12` The agent reads the relay's public key  

## Through the vhost: relay assertions

✅ `08:54:13` Admin certificate: /api/status answered by lamaste-agentd  
✅ `08:54:13` Admin certificate: owner-only /api/plugins → 200  
✅ `08:54:13` A client-sent assertion header is replaced by the panel's  
✅ `08:54:13` test-agent's certificate: /api/status → 200  
✅ `08:54:13` test-agent's certificate: owner-only /api/plugins → 403  
✅ `08:54:13` test-agent's certificate claiming admin in headers is still test-agent  

## From the host's loopback: no header is proof

✅ `08:54:13` Forged admin certificate headers → 401  
✅ `08:54:14` Forged admin headers cannot reach plugin install → 401  
✅ `08:54:14` Forged Authelia identity headers → 401  
✅ `08:54:14` Made-up relay assertion → 401  
✅ `08:54:14` Percent-escaped /api path → 401  

## On the agent VM, as an unprivileged user: no header is proof

✅ `08:54:14` Forged admin certificate headers → 401  
✅ `08:54:14` Forged Remote-User → 401  
✅ `08:54:14` Percent-escaped /api path → 401  
✅ `08:54:15` agentd.token is not readable by other users  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `24` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `24` |

ℹ️ `08:54:15` Cleaning up test resources...  
