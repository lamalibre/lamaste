# Lamaste E2E: 15 — Panel Expose (Three-VM)

> Started at `2026-12-18 22:07:28 UTC`


## Pre-flight: re-extract admin PEM from P12

✅ `22:07:34` Admin cert reset and PEM re-extracted from P12  
✅ `22:07:34` Panel is healthy  

## Pre-flight: verify onboarding is complete


## Grant test-agent panel:expose

ℹ️ `22:07:34` test-agent capabilities before the test: ["tunnels:read","tunnels:write","services:read","services:write","system:read","identity:read","identity:query"]  
✅ `22:07:34` test-agent granted panel:expose  

## Extract test-agent's certificate on the agent VM

✅ `22:07:35` Extracted certificate is test-agent's (CN=agent:test-agent)  

## Check panel status before expose

✅ `22:07:35` Panel not exposed initially  

## Expose agent panel via API (agent's own certificate)

✅ `22:07:36` Expose panel returned ok: true  
✅ `22:07:36` Tunnel type is 'panel'  
✅ `22:07:36` Panel subdomain matches agent-<label>  
✅ `22:07:36` Panel tunnel is carried by test-agent  
✅ `22:07:36` Panel tunnel FQDN is agent-test-agent.test.lamaste.local  
ℹ️ `22:07:36` Exposed panel tunnel: agent-test-agent.test.lamaste.local (ID: c430d024-befc-4334-b50f-02aba90670f4)  

## Verify mTLS nginx vhost on host

✅ `22:07:36` mTLS panel vhost exists in sites-enabled  
✅ `22:07:36` No Authelia app vhost created for panel tunnel  
✅ `22:07:36` nginx -t passes after panel expose  
✅ `22:07:36` Panel vhost asks the panel to authorize every request  
✅ `22:07:36` Panel vhost forwards the relay assertion  

## Verify agent-panel-status after expose

✅ `22:07:36` Panel shows as enabled  
✅ `22:07:36` Status FQDN matches  

## Start panel HTTP server on agent — the sync timer carries it

✅ `22:07:37` Added agent-test-agent.test.lamaste.local to agent /etc/hosts  
✅ `22:07:39` Panel HTTP server running on agent at port 9393  
ℹ️ `22:07:39` Waiting for the sync timer to carry the panel tunnel...  
✅ `22:08:00` Panel tunnel carried within 60 seconds with no lamaste-agent update  

## Verify panel content through chisel tunnel (direct)

✅ `22:08:00` Direct tunnel traffic returns panel content  

## Verify mTLS vhost serves panel via FQDN (no Authelia needed)

✅ `22:08:00` mTLS vhost serves panel content via FQDN  
✅ `22:08:00` Panel content served through the mTLS vhost  
✅ `22:08:00` Panel FQDN rejects access without mTLS cert (HTTP 400)  

## Retract panel tunnel

✅ `22:08:01` Retract panel returned ok: true  

## Verify vhost removed after retract

✅ `22:08:03` mTLS panel vhost removed after retract  
✅ `22:08:04` nginx -t passes after panel retract  

## Verify status after retract

✅ `22:08:04` Panel shows as disabled after retract  
✅ `22:08:04` Panel content not accessible via FQDN after retract  
✅ `22:08:32` Agent's chisel client no longer carries the retracted panel's remote (sync timer)  
✅ `22:08:32` Panel port closed on the host after retract  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `31` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `31` |

ℹ️ `22:08:32` Cleaning up test resources...  
