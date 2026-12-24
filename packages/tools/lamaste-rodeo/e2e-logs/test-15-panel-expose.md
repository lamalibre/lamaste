# Lamaste E2E: 15 — Panel Expose (Three-VM)

> Started at `2026-12-24 19:34:29 UTC`


## Pre-flight: re-extract admin PEM from P12

✅ `19:34:32` Admin cert reset and PEM re-extracted from P12  
✅ `19:34:32` Panel is healthy  

## Pre-flight: verify onboarding is complete


## Grant test-agent panel:expose

ℹ️ `19:34:33` test-agent capabilities before the test: ["tunnels:read","tunnels:write","services:read","services:write","system:read","identity:read","identity:query"]  
✅ `19:34:33` test-agent granted panel:expose  

## Extract test-agent's certificate on the agent VM

✅ `19:34:33` Extracted certificate is test-agent's (CN=agent:test-agent)  

## Check panel status before expose

✅ `19:34:33` Panel not exposed initially  

## Expose agent panel via API (agent's own certificate)

✅ `19:34:34` Expose panel returned ok: true  
✅ `19:34:34` Tunnel type is 'panel'  
✅ `19:34:34` Panel subdomain matches agent-<label>  
✅ `19:34:34` Panel tunnel is carried by test-agent  
✅ `19:34:34` Panel tunnel FQDN is agent-test-agent.test.lamaste.local  
ℹ️ `19:34:34` Exposed panel tunnel: agent-test-agent.test.lamaste.local (ID: 382ddff7-e393-4e3b-a4ee-cb55c907b562)  

## Verify mTLS nginx vhost on host

✅ `19:34:34` mTLS panel vhost exists in sites-enabled  
✅ `19:34:34` No Authelia app vhost created for panel tunnel  
✅ `19:34:35` nginx -t passes after panel expose  
✅ `19:34:35` Panel vhost asks the panel to authorize every request  
✅ `19:34:35` Panel vhost forwards the relay assertion  

## Verify agent-panel-status after expose

✅ `19:34:35` Panel shows as enabled  
✅ `19:34:35` Status FQDN matches  

## Start panel HTTP server on agent — the sync timer carries it

✅ `19:34:35` Added agent-test-agent.test.lamaste.local to agent /etc/hosts  
✅ `19:34:38` Panel HTTP server running on agent at port 9393  
ℹ️ `19:34:38` Waiting for the sync timer to carry the panel tunnel...  
✅ `19:34:49` Panel tunnel carried within 60 seconds with no lamaste-agent update  

## Verify panel content through chisel tunnel (direct)

✅ `19:34:49` Direct tunnel traffic returns panel content  

## Verify mTLS vhost serves panel via FQDN (no Authelia needed)

✅ `19:34:49` mTLS vhost serves panel content via FQDN  
✅ `19:34:49` Panel content served through the mTLS vhost  
✅ `19:34:49` Panel FQDN rejects access without mTLS cert (HTTP 400)  

## Retract panel tunnel

✅ `19:34:50` Retract panel returned ok: true  

## Verify vhost removed after retract

✅ `19:34:52` mTLS panel vhost removed after retract  
✅ `19:34:53` nginx -t passes after panel retract  

## Verify status after retract

✅ `19:34:53` Panel shows as disabled after retract  
✅ `19:34:53` Panel content not accessible via FQDN after retract  
✅ `19:35:21` Agent's chisel client no longer carries the retracted panel's remote (sync timer)  
✅ `19:35:21` Panel port closed on the host after retract  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `31` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `31` |

ℹ️ `19:35:21` Cleaning up test resources...  
