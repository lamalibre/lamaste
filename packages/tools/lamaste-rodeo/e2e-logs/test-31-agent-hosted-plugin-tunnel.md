# Lamaste E2E: 31 — Agent-hosted plugin through the internal tunnel (Three-VM)

> Started at `2026-12-24 19:41:40 UTC`


## Pre-flight

✅ `19:41:40` Onboarding is complete  
✅ `19:41:41` Agent test-agent is enrolled on the host  
✅ `19:41:41` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `19:41:41` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install, enable, host on test-agent

✅ `19:41:45` Stand-in registry is up on the host VM  
✅ `19:41:56` Fixture installed as agent-hosted  
✅ `19:41:56` Plugin enabled  
✅ `19:41:56` Hosting on test-agent started as an operation  
✅ `19:41:57` Port 21000 assigned from the internal range  

## The agent's sync timer fetches and acknowledges the plugin config

✅ `19:42:25` Plugin config file appeared on the agent VM within 90 seconds  
✅ `19:42:25` The file names the plugin  
✅ `19:42:25` The file carries the assigned port  
✅ `19:42:25` The file is 0600  
✅ `19:42:25` The agent acknowledged the secret  
✅ `19:42:25` The host records the acknowledgement  
✅ `19:42:25` sync.log records the fetch  

## Forwarding through the internal tunnel

✅ `19:42:29` Agent half listens on the agent VM's 127.0.0.1:21000  
✅ `19:42:29` The host's loopback port 21000 reaches the agent half through chisel  
✅ `19:42:29` The hosting operation succeeded once the agent half answered through the tunnel  
✅ `19:42:29` The hosting is active  
✅ `19:42:29` GET /api/e2e-app-plugin/ping reaches the agent half across VMs  
✅ `19:42:29` The caller assertion names the admin  
✅ `19:42:29` No cookie crosses the tunnel  
✅ `19:42:29` The admin bundle comes from the agent half  
✅ `19:42:29` The user surface is out of the forwarder's reach: 401 without a relay assertion  
✅ `19:42:39` Health is up  

## Secret rotation across the tunnel

✅ `19:42:39` Rotation pending  
✅ `19:42:40` Calls keep working while the rotation is pending  
✅ `19:43:03` The sync timer fetched and acknowledged the new secret within 90 seconds  
✅ `19:43:03` The agent's file carries the new secret  
✅ `19:43:03` sync.log records the rotation's fetch as well  
✅ `19:43:03` Calls work on the new secret  

## Health: application down

✅ `19:43:04` A stopped agent half behind a live tunnel is a 502  
✅ `19:43:30` Health reports down within 60 seconds  
✅ `19:43:30` The tunnel is up, the application is down: reason app  
✅ `19:43:51` Health is up again with the agent half back  

## Health: tunnel down

✅ `19:43:55` The agent's tunnel client is stopped  
✅ `19:44:18` Health reports down within 75 seconds  
✅ `19:44:19` Nothing listens on the relay port: reason tunnel  
✅ `19:44:20` The forwarder answers 502 with reason tunnel  
✅ `19:44:38` Health is up again once the tunnel client runs  

## Clear the hosting

✅ `19:44:42` Hosting removed  
✅ `19:44:42` The internal tunnel is gone  
✅ `19:45:08` The sync timer removed the agent's plugin config file  
✅ `19:45:08` sync.log records the removal  
✅ `19:45:08` The relay port no longer reaches the agent half  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `45` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `45` |

ℹ️ `19:45:08` Cleaning up test resources...  
