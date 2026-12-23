# Lamaste E2E: 15 — Panel Expose (Three-VM)

> Started at `2026-12-19 08:43:28 UTC`


## Pre-flight: re-extract admin PEM from P12

✅ `08:43:32` Admin cert reset and PEM re-extracted from P12  
✅ `08:43:32` Panel is healthy  

## Pre-flight: verify onboarding is complete


## Grant test-agent panel:expose

ℹ️ `08:43:32` test-agent capabilities before the test: ["tunnels:read","tunnels:write","services:read","services:write","system:read","identity:read","identity:query"]  
✅ `08:43:32` test-agent granted panel:expose  

## Extract test-agent's certificate on the agent VM

✅ `08:43:33` Extracted certificate is test-agent's (CN=agent:test-agent)  

## Check panel status before expose

✅ `08:43:33` Panel not exposed initially  

## Expose agent panel via API (agent's own certificate)

✅ `08:43:34` Expose panel returned ok: true  
✅ `08:43:34` Tunnel type is 'panel'  
✅ `08:43:34` Panel subdomain matches agent-<label>  
✅ `08:43:34` Panel tunnel is carried by test-agent  
✅ `08:43:34` Panel tunnel FQDN is agent-test-agent.test.lamaste.local  
ℹ️ `08:43:34` Exposed panel tunnel: agent-test-agent.test.lamaste.local (ID: ca2e6579-788c-49e2-b818-c8c7dc0cdccd)  

## Verify mTLS nginx vhost on host

✅ `08:43:34` mTLS panel vhost exists in sites-enabled  
✅ `08:43:34` No Authelia app vhost created for panel tunnel  
✅ `08:43:35` nginx -t passes after panel expose  
✅ `08:43:35` Panel vhost asks the panel to authorize every request  
✅ `08:43:35` Panel vhost forwards the relay assertion  

## Verify agent-panel-status after expose

✅ `08:43:35` Panel shows as enabled  
✅ `08:43:35` Status FQDN matches  

## Start panel HTTP server on agent — the sync timer carries it

✅ `08:43:35` Added agent-test-agent.test.lamaste.local to agent /etc/hosts  
✅ `08:43:38` Panel HTTP server running on agent at port 9393  
ℹ️ `08:43:38` Waiting for the sync timer to carry the panel tunnel...  
✅ `08:43:52` Panel tunnel carried within 60 seconds with no lamaste-agent update  

## Verify panel content through chisel tunnel (direct)

✅ `08:43:52` Direct tunnel traffic returns panel content  

## Verify mTLS vhost serves panel via FQDN (no Authelia needed)

✅ `08:43:52` mTLS vhost serves panel content via FQDN  
✅ `08:43:52` Panel content served through the mTLS vhost  
✅ `08:43:52` Panel FQDN rejects access without mTLS cert (HTTP 400)  

## Retract panel tunnel

✅ `08:43:53` Retract panel returned ok: true  

## Verify vhost removed after retract

✅ `08:43:55` mTLS panel vhost removed after retract  
✅ `08:43:56` nginx -t passes after panel retract  

## Verify status after retract

✅ `08:43:56` Panel shows as disabled after retract  
✅ `08:43:56` Panel content not accessible via FQDN after retract  
✅ `08:44:24` Agent's chisel client no longer carries the retracted panel's remote (sync timer)  
✅ `08:44:25` Panel port closed on the host after retract  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `31` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `31` |

ℹ️ `08:44:25` Cleaning up test resources...  
