# Lamaste E2E: 33 — Lifecycle hooks on both machines (Three-VM)

> Started at `2026-12-24 19:45:20 UTC`


## Pre-flight

✅ `19:45:20` Onboarding is complete  
✅ `19:45:20` Agent test-agent is enrolled on the host  
✅ `19:45:20` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `19:45:21` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install and approve the hooks fixture

✅ `19:45:25` Stand-in registry is up on the host VM  
✅ `19:45:29` Fixture installed; its relay hooks wait for approval  
✅ `19:45:29` The install shows the six agent stages  
✅ `19:45:30` Approved: the runner holds the module  

## Host: install pipeline across the machines

✅ `19:45:41` The hosting operation succeeded  
✅ `19:45:41` Step: relay install:pre-tunnel  
✅ `19:45:41` Step: reserve port, secret and capability  
✅ `19:45:41` Step: agent install:pre-tunnel  
✅ `19:45:41` Step: grant the tunnel and wait for the agent half  
✅ `19:45:41` Step: agent install:post-tunnel  
✅ `19:45:41` Step: relay install:post-tunnel  
✅ `19:45:41` Step: activate  
✅ `19:45:41` The agent's pre-tunnel stage finished before the tunnel was granted  
✅ `19:45:41` The agent half ran install:pre-tunnel  
✅ `19:45:41` The agent half ran install:post-tunnel  
✅ `19:45:41` The agent's sync ran the pre-tunnel job (sync.log)  
✅ `19:45:41` The hosting is active  
✅ `19:45:41` Sandbox: a relay hook cannot read Lamaste's files  
✅ `19:45:41` Sandbox: a relay hook cannot spawn a process  
✅ `19:45:41` Sandbox: a relay hook has no network  
✅ `19:45:41` Sandbox: a relay hook sees an empty environment  

## Request hook across the tunnel

✅ `19:45:41` The token planted on the agent VM is redacted by the relay  
✅ `19:45:41` …and never leaves the relay  

## tunnel:down and tunnel:up on both machines

✅ `19:46:00` Health is up  
✅ `19:46:01` The agent's tunnel client is stopped  
✅ `19:46:31` Relay: health down  
✅ `19:46:31` Relay: reason tunnel  
✅ `19:46:31` Relay: tunnel:down ran (reason tunnel)  
✅ `19:46:31` Relay: the plugin's fallback answers while down  
✅ `19:46:31` …with the plugin's body  
✅ `19:46:32` Agent: the sync told the agent half tunnel:down (reason tunnel)  
✅ `19:46:49` Relay: health up again  
✅ `19:46:49` Relay: tunnel:up ran  
✅ `19:46:49` Agent: the sync told the agent half tunnel:up  
✅ `19:46:50` Requests reach the agent half again  
✅ `19:46:50` sync.log records the tunnel hooks  

## Unhost: uninstall pipeline across the machines

✅ `19:46:57` The unhosting operation succeeded  
✅ `19:46:57` Step: relay uninstall:pre-teardown  
✅ `19:46:57` Step: agent uninstall:pre-teardown  
✅ `19:46:57` Step: remove the tunnel  
✅ `19:46:57` Step: agent uninstall:post-teardown  
✅ `19:46:57` Step: revoke the secret and the capability  
✅ `19:46:57` Step: relay uninstall:post-teardown  
✅ `19:46:57` The agent's post-teardown ran after the tunnel went and before the secret was revoked  
✅ `19:46:57` The agent half ran uninstall:pre-teardown  
✅ `19:46:57` The agent half ran uninstall:post-teardown  
✅ `19:46:57` Unhosted: no hosting record  
✅ `19:46:57` Unhosted: no tunnel  
✅ `19:46:58` Unhosted: no host capability  
✅ `19:46:58` Unhosted: the sync timer removed the agent's plugin config  

## A failing agent install:post-tunnel rolls back

✅ `19:47:15` The operation rolled back  
✅ `19:47:15` agent install:post-tunnel failed  
✅ `19:47:15` …with the agent half's reason  
✅ `19:47:15` Rollback: the agent half's uninstall:pre-teardown ran  
✅ `19:47:15` Rollback: the agent half's uninstall:post-teardown ran  
✅ `19:47:16` The agent half saw phase rollback (pre-teardown)  
✅ `19:47:16` The agent half saw phase rollback (post-teardown)  
✅ `19:47:16` The relay's uninstall stages ran with phase rollback  
✅ `19:47:16` Rolled back: no hosting record  
✅ `19:47:16` Rolled back: no tunnel  
✅ `19:47:16` Rolled back: no host capability  
✅ `19:47:16` Rolled back: the sync timer removed the agent's plugin config  

## A failing agent install:pre-tunnel leaves nothing

✅ `19:47:24` The operation failed  
✅ `19:47:24` …at the agent's pre-tunnel stage  
✅ `19:47:24` The tunnel was never granted  
✅ `19:47:24` The agent half was asked (and refused)  
✅ `19:47:24` The agent side, whose own stage failed, is not asked to undo anything  
✅ `19:47:24` The relay's pre stage was rolled back  
✅ `19:47:24` Failed before the tunnel: no hosting record  
✅ `19:47:24` Failed before the tunnel: no tunnel  
✅ `19:47:24` Failed before the tunnel: no host capability  
✅ `19:47:25` Failed before the tunnel: the sync timer removed the agent's plugin config  

## Uninstall

✅ `19:47:25` The plugin is uninstalled  
✅ `19:47:26` Its hook runner is gone  
✅ `19:47:26` Its hook modules are removed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `78` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `78` |

ℹ️ `19:47:26` Cleaning up test resources...  
