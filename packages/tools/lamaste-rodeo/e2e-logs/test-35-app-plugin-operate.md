# Lamaste E2E: 35 — App plugin agent half: rotation, reboot, update (Three-VM)

> Started at `2026-12-19 08:59:22 UTC`


## Pre-flight

✅ `08:59:22` Onboarding is complete  
✅ `08:59:22` Agent test-agent is enrolled on the host  
✅ `08:59:22` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `08:59:23` The agent VM's lamaste-agent has the apphost command  
ℹ️ `08:59:23` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install and host the plugin (1.0.0)

✅ `08:59:23` Fixtures built: @lamalibre/e2e-apphost-ops-server 1.0.0, 1.1.0 and 1.2.0 (a bad release) with their agent packages  
✅ `08:59:45` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-ops-server, @lamalibre/e2e-apphost-ops-agent )  
✅ `08:59:45` The agent VM reaches it at http://10.13.37.1:4874  
✅ `08:59:47` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T08:59:47.015Z"})  
✅ `08:59:47` …through its own OIDC client  
✅ `08:59:48` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `08:59:53` Installed @lamalibre/e2e-apphost-ops-server@1.0.0 and approved its agent half  
✅ `09:00:03` Hosted on test-agent ()  
✅ `09:00:04` Agent half 1.0.0 answers through the tunnel as lamaste-app-e2e-apphost-ops  

## A rotation reaches the service's copy before it is acknowledged

✅ `09:00:04` lamalibre-app-e2e-apphost-ops.socket listens on 127.0.0.1:21000 (since Sat 2026-12-19 11:59:54 +03)  
✅ `09:00:04` The service's copy holds the current secret  
✅ `09:00:04` Rotation pending  
✅ `09:00:04` A new secret was issued  
✅ `09:00:04` Calls keep working while the rotation is pending  
✅ `09:00:07` The relay has the new secret acknowledged  
✅ `09:00:07` …and by then the service's copy held it: written before the acknowledgement  
✅ `09:00:08` /etc/lamalibre/apps/e2e-apphost-ops/plugin-config.json carries the new secret  
✅ `09:00:08` …the one the agent holds  
✅ `09:00:08` …still 0600, the account's  
✅ `09:00:08` The service was not restarted: it re-reads its config on a signature it cannot verify  
✅ `09:00:08` The socket unit's file is unchanged: a rotation does not move the port  
✅ `09:00:08` …and the socket kept listening (active since Sat 2026-12-19 11:59:54 +03)  
✅ `09:00:08` The agent's sync delivered it (sync.log)  
✅ `09:00:08` Calls work on the new secret  

## Systemd holds the port: the agent half stopped, restarted or killed

✅ `09:00:08` While the agent half runs, nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000  
✅ `09:00:08` systemctl stop lamalibre-app-e2e-apphost-ops.service: sampled while it stayed stopped  
✅ `09:00:08` lamalibre-app-e2e-apphost-ops.socket stays active, listening on 127.0.0.1:21000  
✅ `09:00:08` ss: systemd (pid 1) alone holds the port  
✅ `09:00:08` …and nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000: no window to take it  
✅ `09:00:09` A connection to the port finds the agent half again: systemd started it for the connection waiting on its socket  
✅ `09:00:09` lamalibre-app-e2e-apphost-ops.service is active again (MainPID 35882)  
✅ `09:00:09` The pages answer through the tunnel  
✅ `09:00:13` systemctl restart: a new agent half (MainPID 35882 → 36206)  
✅ `09:00:22` kill -9: Restart=always brings a new one (MainPID 36206 → 36521)  
✅ `09:00:35` The client made 118 requests across the restart and the kill (longest wait 5380 ms)  
✅ `09:00:35` …none refused: the port was never closed  
✅ `09:00:35` …every answer the agent half's (401 to a bare call)  
✅ `09:00:35` …at most the requests in flight at the two stops cut ({})  
✅ `09:00:36` lamalibre-app-e2e-apphost-ops.socket listened throughout: active since Sat 2026-12-19 11:59:54 +03  
✅ `09:00:36` The new agent half was handed the same listening socket (descriptor 3)  
✅ `09:00:36` The pages answer  

## A reboot of the agent VM brings it all back

ℹ️ `09:00:36` Restarting lamaste-agent  
✅ `09:00:54` The agent VM is back  
✅ `09:00:54` lamalibre-app-e2e-apphost-ops.service started at boot  
✅ `09:00:54` The tunnel is up again: the pages answer  
✅ `09:00:54` Agent half 1.0.0, as lamaste-app-e2e-apphost-ops  
✅ `09:00:54` Its data survived the reboot  
✅ `09:00:54` …and it was started again (start 5)  
✅ `09:00:54` …on systemd's socket, descriptor 3  
✅ `09:00:54` Its process is lamaste-app-e2e-apphost-ops's  
✅ `09:00:55` The service's copy kept the rotated secret  
✅ `09:00:55` lamalibre-app-e2e-apphost-ops.socket came back at boot, listening on 127.0.0.1:21000  
✅ `09:00:55` ss: the listening socket is systemd's and the agent half's (MainPID 653)  
✅ `09:00:55` The agent half's descriptor 3 is that socket  
✅ `09:00:55` The agent's sync timer runs again  
✅ `09:00:55` The relay's health of the hosting is up  

## Update to 1.1.0: approved, the new agent half first

✅ `09:00:55` The update waits for approval: its agent half changed  
✅ `09:00:55` …pinned to the integrity of @lamalibre/e2e-apphost-ops-agent@1.1.0  
✅ `09:00:56` Until it is approved, 1.0.0 stays  
✅ `09:01:04` The update succeeded ()  
✅ `09:01:04` Step: agent install:pre-tunnel  
✅ `09:01:04` Step: install the new agent half  
✅ `09:01:04` Step: install the new version  
✅ `09:01:04` Step: agent install:post-tunnel  
✅ `09:01:04` The agent half was switched before the relay package  
✅ `09:01:04` current → 1.1.0, previous → 1.0.0  
✅ `09:01:04` Both versions are kept  
✅ `09:01:04` lamalibre-app-e2e-apphost-ops.service is active  
✅ `09:01:04` …as a new process (MainPID 653 → 1484)  
✅ `09:01:04` …on the same socket: lamalibre-app-e2e-apphost-ops.socket listened throughout the update (since Sat 2026-12-19 12:00:51 +03)  
✅ `09:01:04` The pages come from 1.1.0  
✅ `09:01:04` …which found the data 1.0.0 left  
✅ `09:01:04` The relay package is 1.1.0  
✅ `09:01:04` The relay records agent half 1.1.0  
✅ `09:01:05` 1.0.0 answered the pre stage  
✅ `09:01:05` 1.1.0 answered the post stage  
✅ `09:01:05` Audit: plugin.agent-half.installed for the upgrade  

## Update to 1.2.0: its post stage fails, 1.1.0 comes back

✅ `09:01:05` 1.2.0 waits for approval  
✅ `09:01:20` The update was rolled back  
✅ `09:01:20` …because the 1.2.0 agent half refused its post stage  
✅ `09:01:20` 1.2.0 had been installed and activated  
✅ `09:01:20` Its post stage failed  
✅ `09:01:20` The relay package was restored  
✅ `09:01:20` The previous agent half was activated  
✅ `09:01:20` current → 1.1.0 again (previous → 1.2.0)  
✅ `09:01:20` Only the current and the previous version are kept  
✅ `09:01:20` lamalibre-app-e2e-apphost-ops.service is active  
✅ `09:01:20` …as a new process again (MainPID 1484 → 2283)  
✅ `09:01:20` …on the socket from boot: it listened through 1.2.0 and the rollback  
✅ `09:01:20` The pages come from 1.1.0  
✅ `09:01:20` …with the data kept throughout  
✅ `09:01:20` The relay package is 1.1.0 again  
✅ `09:01:20` The relay records agent half 1.1.0  
✅ `09:01:21` 1.1.0's approval stands  
✅ `09:01:21` 1.2.0 was asked, and refused  
✅ `09:01:21` Audit: plugin.agent-half.activated 1.1.0  
✅ `09:01:21` Audit: plugin.update.reverted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `100` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `100` |

ℹ️ `09:01:21` Cleaning up test resources...  
