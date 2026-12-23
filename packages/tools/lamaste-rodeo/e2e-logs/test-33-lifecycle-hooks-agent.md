# Lamaste E2E: 33 — Lifecycle hooks on both machines (Three-VM)

> Started at `2026-12-19 08:54:17 UTC`


## Pre-flight

✅ `08:54:17` Onboarding is complete  
✅ `08:54:18` Agent test-agent is enrolled on the host  
✅ `08:54:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `08:54:18` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install and approve the hooks fixture

✅ `08:54:23` Stand-in registry is up on the host VM  
✅ `08:54:27` Fixture installed; its relay hooks wait for approval  
✅ `08:54:27` The install shows the six agent stages  
✅ `08:54:27` Approved: the runner holds the module  

## Host: install pipeline across the machines

✅ `08:54:38` The hosting operation succeeded  
✅ `08:54:38` Step: relay install:pre-tunnel  
✅ `08:54:38` Step: reserve port, secret and capability  
✅ `08:54:38` Step: agent install:pre-tunnel  
✅ `08:54:38` Step: grant the tunnel and wait for the agent half  
✅ `08:54:38` Step: agent install:post-tunnel  
✅ `08:54:38` Step: relay install:post-tunnel  
✅ `08:54:38` Step: activate  
✅ `08:54:38` The agent's pre-tunnel stage finished before the tunnel was granted  
✅ `08:54:39` The agent half ran install:pre-tunnel  
✅ `08:54:39` The agent half ran install:post-tunnel  
✅ `08:54:39` The agent's sync ran the pre-tunnel job (sync.log)  
✅ `08:54:39` The hosting is active  
✅ `08:54:39` Sandbox: a relay hook cannot read Lamaste's files  
✅ `08:54:39` Sandbox: a relay hook cannot spawn a process  
✅ `08:54:39` Sandbox: a relay hook has no network  
✅ `08:54:39` Sandbox: a relay hook sees an empty environment  

## Request hook across the tunnel

✅ `08:54:39` The token planted on the agent VM is redacted by the relay  
✅ `08:54:39` …and never leaves the relay  

## tunnel:down and tunnel:up on both machines

✅ `08:54:49` Health is up  
✅ `08:54:50` The agent's tunnel client is stopped  
✅ `08:55:19` Relay: health down  
✅ `08:55:20` Relay: reason tunnel  
✅ `08:55:20` Relay: tunnel:down ran (reason tunnel)  
✅ `08:55:20` Relay: the plugin's fallback answers while down  
✅ `08:55:20` …with the plugin's body  
✅ `08:55:20` Agent: the sync told the agent half tunnel:down (reason tunnel)  
✅ `08:55:41` Relay: health up again  
✅ `08:55:42` Relay: tunnel:up ran  
✅ `08:55:42` Agent: the sync told the agent half tunnel:up  
✅ `08:55:42` Requests reach the agent half again  
✅ `08:55:42` sync.log records the tunnel hooks  

## Unhost: uninstall pipeline across the machines

✅ `08:55:49` The unhosting operation succeeded  
✅ `08:55:49` Step: relay uninstall:pre-teardown  
✅ `08:55:49` Step: agent uninstall:pre-teardown  
✅ `08:55:49` Step: remove the tunnel  
✅ `08:55:49` Step: agent uninstall:post-teardown  
✅ `08:55:49` Step: revoke the secret and the capability  
✅ `08:55:49` Step: relay uninstall:post-teardown  
✅ `08:55:49` The agent's post-teardown ran after the tunnel went and before the secret was revoked  
✅ `08:55:50` The agent half ran uninstall:pre-teardown  
✅ `08:55:50` The agent half ran uninstall:post-teardown  
✅ `08:55:50` Unhosted: no hosting record  
✅ `08:55:50` Unhosted: no tunnel  
✅ `08:55:50` Unhosted: no host capability  
✅ `08:55:50` Unhosted: the sync timer removed the agent's plugin config  

## A failing agent install:post-tunnel rolls back

✅ `08:56:12` The operation rolled back  
✅ `08:56:12` agent install:post-tunnel failed  
✅ `08:56:12` …with the agent half's reason  
✅ `08:56:12` Rollback: the agent half's uninstall:pre-teardown ran  
✅ `08:56:12` Rollback: the agent half's uninstall:post-teardown ran  
✅ `08:56:12` The agent half saw phase rollback (pre-teardown)  
✅ `08:56:12` The agent half saw phase rollback (post-teardown)  
✅ `08:56:12` The relay's uninstall stages ran with phase rollback  
✅ `08:56:12` Rolled back: no hosting record  
✅ `08:56:12` Rolled back: no tunnel  
✅ `08:56:13` Rolled back: no host capability  
✅ `08:56:13` Rolled back: the sync timer removed the agent's plugin config  

## A failing agent install:pre-tunnel leaves nothing

✅ `08:56:21` The operation failed  
✅ `08:56:21` …at the agent's pre-tunnel stage  
✅ `08:56:21` The tunnel was never granted  
✅ `08:56:21` The agent half was asked (and refused)  
✅ `08:56:21` The agent side, whose own stage failed, is not asked to undo anything  
✅ `08:56:21` The relay's pre stage was rolled back  
✅ `08:56:21` Failed before the tunnel: no hosting record  
✅ `08:56:21` Failed before the tunnel: no tunnel  
✅ `08:56:21` Failed before the tunnel: no host capability  
✅ `08:56:22` Failed before the tunnel: the sync timer removed the agent's plugin config  

## Uninstall

✅ `08:56:23` The plugin is uninstalled  
✅ `08:56:23` Its hook runner is gone  
✅ `08:56:23` Its hook modules are removed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `78` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `78` |

ℹ️ `08:56:23` Cleaning up test resources...  
