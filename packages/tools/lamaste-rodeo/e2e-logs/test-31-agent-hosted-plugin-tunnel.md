# Lamaste E2E: 31 — Agent-hosted plugin through the internal tunnel (Three-VM)

> Started at `2026-12-18 22:14:43 UTC`


## Pre-flight

✅ `22:14:43` Onboarding is complete  
✅ `22:14:43` Agent test-agent is enrolled on the host  
✅ `22:14:43` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `22:14:43` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install, enable, host on test-agent

✅ `22:14:48` Stand-in registry is up on the host VM  
✅ `22:14:55` Fixture installed as agent-hosted  
✅ `22:14:55` Plugin enabled  
✅ `22:14:56` Hosting on test-agent started as an operation  
✅ `22:14:56` Port 21000 assigned from the internal range  

## The agent's sync timer fetches and acknowledges the plugin config

✅ `22:15:25` Plugin config file appeared on the agent VM within 90 seconds  
✅ `22:15:25` The file names the plugin  
✅ `22:15:26` The file carries the assigned port  
✅ `22:15:26` The file is 0600  
✅ `22:15:26` The agent acknowledged the secret  
✅ `22:15:26` The host records the acknowledgement  
✅ `22:15:26` sync.log records the fetch  

## Forwarding through the internal tunnel

✅ `22:15:30` Agent half listens on the agent VM's 127.0.0.1:21000  
✅ `22:15:30` The host's loopback port 21000 reaches the agent half through chisel  
✅ `22:15:30` The hosting operation succeeded once the agent half answered through the tunnel  
✅ `22:15:30` The hosting is active  
✅ `22:15:30` GET /api/e2e-app-plugin/ping reaches the agent half across VMs  
✅ `22:15:30` The caller assertion names the admin  
✅ `22:15:30` No cookie crosses the tunnel  
✅ `22:15:30` The admin bundle comes from the agent half  
✅ `22:15:30` The user surface is out of the forwarder's reach: 401 without a relay assertion  
✅ `22:15:50` Health is up  

## Secret rotation across the tunnel

✅ `22:15:50` Rotation pending  
✅ `22:15:50` Calls keep working while the rotation is pending  
✅ `22:16:00` The sync timer fetched and acknowledged the new secret within 90 seconds  
✅ `22:16:01` The agent's file carries the new secret  
✅ `22:16:01` sync.log records the rotation's fetch as well  
✅ `22:16:01` Calls work on the new secret  

## Health: application down

✅ `22:16:02` A stopped agent half behind a live tunnel is a 502  
✅ `22:16:29` Health reports down within 60 seconds  
✅ `22:16:29` The tunnel is up, the application is down: reason app  
✅ `22:16:49` Health is up again with the agent half back  

## Health: tunnel down

✅ `22:16:49` The agent's tunnel client is stopped  
✅ `22:17:19` Health reports down within 75 seconds  
✅ `22:17:19` Nothing listens on the relay port: reason tunnel  
✅ `22:17:19` The forwarder answers 502 with reason tunnel  
✅ `22:17:40` Health is up again once the tunnel client runs  

## Clear the hosting

✅ `22:17:43` Hosting removed  
✅ `22:17:44` The internal tunnel is gone  
✅ `22:18:06` The sync timer removed the agent's plugin config file  
✅ `22:18:07` sync.log records the removal  
✅ `22:18:07` The relay port no longer reaches the agent half  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `45` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `45` |

ℹ️ `22:18:07` Cleaning up test resources...  
