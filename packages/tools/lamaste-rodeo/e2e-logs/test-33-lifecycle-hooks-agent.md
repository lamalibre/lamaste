# Lamaste E2E: 33 — Lifecycle hooks on both machines (Three-VM)

> Started at `2026-12-18 22:18:17 UTC`


## Pre-flight

✅ `22:18:17` Onboarding is complete  
✅ `22:18:18` Agent test-agent is enrolled on the host  
✅ `22:18:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
ℹ️ `22:18:18` Agent VM's @lamalibre/lamaste: /usr/lib/node_modules/@lamalibre/lamaste-agent/node_modules/@lamalibre/lamaste  

## Install and approve the hooks fixture

✅ `22:18:22` Stand-in registry is up on the host VM  
✅ `22:18:26` Fixture installed; its relay hooks wait for approval  
✅ `22:18:26` The install shows the six agent stages  
✅ `22:18:27` Approved: the runner holds the module  

## Host: install pipeline across the machines

✅ `22:18:38` The hosting operation succeeded  
✅ `22:18:38` Step: relay install:pre-tunnel  
✅ `22:18:38` Step: reserve port, secret and capability  
✅ `22:18:38` Step: agent install:pre-tunnel  
✅ `22:18:38` Step: grant the tunnel and wait for the agent half  
✅ `22:18:38` Step: agent install:post-tunnel  
✅ `22:18:38` Step: relay install:post-tunnel  
✅ `22:18:38` Step: activate  
✅ `22:18:38` The agent's pre-tunnel stage finished before the tunnel was granted  
✅ `22:18:38` The agent half ran install:pre-tunnel  
✅ `22:18:38` The agent half ran install:post-tunnel  
✅ `22:18:38` The agent's sync ran the pre-tunnel job (sync.log)  
✅ `22:18:38` The hosting is active  
✅ `22:18:38` Sandbox: a relay hook cannot read Lamaste's files  
✅ `22:18:38` Sandbox: a relay hook cannot spawn a process  
✅ `22:18:38` Sandbox: a relay hook has no network  
✅ `22:18:38` Sandbox: a relay hook sees an empty environment  

## Request hook across the tunnel

✅ `22:18:38` The token planted on the agent VM is redacted by the relay  
✅ `22:18:38` …and never leaves the relay  

## tunnel:down and tunnel:up on both machines

✅ `22:18:48` Health is up  
✅ `22:18:49` The agent's tunnel client is stopped  
✅ `22:19:18` Relay: health down  
✅ `22:19:19` Relay: reason tunnel  
✅ `22:19:19` Relay: tunnel:down ran (reason tunnel)  
✅ `22:19:19` Relay: the plugin's fallback answers while down  
✅ `22:19:19` …with the plugin's body  
✅ `22:19:19` Agent: the sync told the agent half tunnel:down (reason tunnel)  
✅ `22:19:40` Relay: health up again  
✅ `22:19:40` Relay: tunnel:up ran  
✅ `22:19:40` Agent: the sync told the agent half tunnel:up  
✅ `22:19:40` Requests reach the agent half again  
✅ `22:19:40` sync.log records the tunnel hooks  

## Unhost: uninstall pipeline across the machines

✅ `22:19:47` The unhosting operation succeeded  
✅ `22:19:47` Step: relay uninstall:pre-teardown  
✅ `22:19:47` Step: agent uninstall:pre-teardown  
✅ `22:19:47` Step: remove the tunnel  
✅ `22:19:47` Step: agent uninstall:post-teardown  
✅ `22:19:47` Step: revoke the secret and the capability  
✅ `22:19:47` Step: relay uninstall:post-teardown  
✅ `22:19:47` The agent's post-teardown ran after the tunnel went and before the secret was revoked  
✅ `22:19:48` The agent half ran uninstall:pre-teardown  
✅ `22:19:48` The agent half ran uninstall:post-teardown  
✅ `22:19:48` Unhosted: no hosting record  
✅ `22:19:48` Unhosted: no tunnel  
✅ `22:19:48` Unhosted: no host capability  
✅ `22:19:48` Unhosted: the sync timer removed the agent's plugin config  

## A failing agent install:post-tunnel rolls back

✅ `22:20:09` The operation rolled back  
✅ `22:20:09` agent install:post-tunnel failed  
✅ `22:20:09` …with the agent half's reason  
✅ `22:20:09` Rollback: the agent half's uninstall:pre-teardown ran  
✅ `22:20:09` Rollback: the agent half's uninstall:post-teardown ran  
✅ `22:20:09` The agent half saw phase rollback (pre-teardown)  
✅ `22:20:09` The agent half saw phase rollback (post-teardown)  
✅ `22:20:09` The relay's uninstall stages ran with phase rollback  
✅ `22:20:09` Rolled back: no hosting record  
✅ `22:20:10` Rolled back: no tunnel  
✅ `22:20:10` Rolled back: no host capability  
✅ `22:20:10` Rolled back: the sync timer removed the agent's plugin config  

## A failing agent install:pre-tunnel leaves nothing

✅ `22:20:18` The operation failed  
✅ `22:20:18` …at the agent's pre-tunnel stage  
✅ `22:20:18` The tunnel was never granted  
✅ `22:20:18` The agent half was asked (and refused)  
✅ `22:20:18` The agent side, whose own stage failed, is not asked to undo anything  
✅ `22:20:18` The relay's pre stage was rolled back  
✅ `22:20:18` Failed before the tunnel: no hosting record  
✅ `22:20:18` Failed before the tunnel: no tunnel  
✅ `22:20:18` Failed before the tunnel: no host capability  
✅ `22:20:18` Failed before the tunnel: the sync timer removed the agent's plugin config  

## Uninstall

✅ `22:20:19` The plugin is uninstalled  
✅ `22:20:19` Its hook runner is gone  
✅ `22:20:19` Its hook modules are removed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `78` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `78` |

ℹ️ `22:20:19` Cleaning up test resources...  
