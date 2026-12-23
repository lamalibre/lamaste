# Lamaste E2E: 31 — Agent-hosted plugin through the internal tunnel (Three-VM)

> Started at `2026-12-19 08:50:44 UTC`


## Pre-flight

✅ `08:50:44` Onboarding is complete  
✅ `08:50:44` Agent test-agent is enrolled on the host  
✅ `08:50:44` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `08:50:44` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install, enable, host on test-agent

✅ `08:50:49` Stand-in registry is up on the host VM  
✅ `08:50:57` Fixture installed as agent-hosted  
✅ `08:50:57` Plugin enabled  
✅ `08:50:57` Hosting on test-agent started as an operation  
✅ `08:50:57` Port 21000 assigned from the internal range  

## The agent's sync timer fetches and acknowledges the plugin config

✅ `08:51:27` Plugin config file appeared on the agent VM within 90 seconds  
✅ `08:51:27` The file names the plugin  
✅ `08:51:27` The file carries the assigned port  
✅ `08:51:27` The file is 0600  
✅ `08:51:27` The agent acknowledged the secret  
✅ `08:51:28` The host records the acknowledgement  
✅ `08:51:28` sync.log records the fetch  

## Forwarding through the internal tunnel

✅ `08:51:31` Agent half listens on the agent VM's 127.0.0.1:21000  
✅ `08:51:31` The host's loopback port 21000 reaches the agent half through chisel  
✅ `08:51:32` The hosting operation succeeded once the agent half answered through the tunnel  
✅ `08:51:32` The hosting is active  
✅ `08:51:32` GET /api/e2e-app-plugin/ping reaches the agent half across VMs  
✅ `08:51:32` The caller assertion names the admin  
✅ `08:51:32` No cookie crosses the tunnel  
✅ `08:51:32` The admin bundle comes from the agent half  
✅ `08:51:32` The user surface is out of the forwarder's reach: 401 without a relay assertion  
✅ `08:51:49` Health is up  

## Secret rotation across the tunnel

✅ `08:51:49` Rotation pending  
✅ `08:51:49` Calls keep working while the rotation is pending  
✅ `08:52:03` The sync timer fetched and acknowledged the new secret within 90 seconds  
✅ `08:52:03` The agent's file carries the new secret  
✅ `08:52:03` sync.log records the rotation's fetch as well  
✅ `08:52:04` Calls work on the new secret  

## Health: application down

✅ `08:52:05` A stopped agent half behind a live tunnel is a 502  
✅ `08:52:28` Health reports down within 60 seconds  
✅ `08:52:28` The tunnel is up, the application is down: reason app  
✅ `08:52:48` Health is up again with the agent half back  

## Health: tunnel down

✅ `08:52:49` The agent's tunnel client is stopped  
✅ `08:53:19` Health reports down within 75 seconds  
✅ `08:53:19` Nothing listens on the relay port: reason tunnel  
✅ `08:53:19` The forwarder answers 502 with reason tunnel  
✅ `08:53:40` Health is up again once the tunnel client runs  

## Clear the hosting

✅ `08:53:44` Hosting removed  
✅ `08:53:44` The internal tunnel is gone  
✅ `08:54:04` The sync timer removed the agent's plugin config file  
✅ `08:54:04` sync.log records the removal  
✅ `08:54:04` The relay port no longer reaches the agent half  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `45` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `45` |

ℹ️ `08:54:04` Cleaning up test resources...  
