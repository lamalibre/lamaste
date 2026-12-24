# Lamaste E2E: 35 — App plugin agent half: rotation, reboot, update (Three-VM)

> Started at `2026-12-24 19:50:19 UTC`


## Pre-flight

✅ `19:50:19` Onboarding is complete  
✅ `19:50:19` Agent test-agent is enrolled on the host  
✅ `19:50:20` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:50:20` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:50:20` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install and host the plugin (1.0.0)

✅ `19:50:20` Fixtures built: @lamalibre/e2e-apphost-ops-server 1.0.0, 1.1.0 and 1.2.0 (a bad release) with their agent packages  
✅ `19:50:42` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-ops-server, @lamalibre/e2e-apphost-ops-agent )  
✅ `19:50:42` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:50:43` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:50:43.639Z"})  
✅ `19:50:43` …through its own OIDC client  
✅ `19:50:44` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `19:50:49` Installed @lamalibre/e2e-apphost-ops-server@1.0.0 and approved its agent half  
✅ `19:51:00` Hosted on test-agent ()  
✅ `19:51:00` Agent half 1.0.0 answers through the tunnel as lamaste-app-e2e-apphost-ops  

## A rotation reaches the service's copy before it is acknowledged

✅ `19:51:00` lamalibre-app-e2e-apphost-ops.socket listens on 127.0.0.1:21000 (since Thu 2026-12-24 22:50:50 +03)  
✅ `19:51:00` The service's copy holds the current secret  
✅ `19:51:01` Rotation pending  
✅ `19:51:01` A new secret was issued  
✅ `19:51:01` Calls keep working while the rotation is pending  
✅ `19:51:04` The relay has the new secret acknowledged  
✅ `19:51:04` …and by then the service's copy held it: written before the acknowledgement  
✅ `19:51:04` /etc/lamalibre/apps/e2e-apphost-ops/plugin-config.json carries the new secret  
✅ `19:51:04` …the one the agent holds  
✅ `19:51:04` …still 0600, the account's  
✅ `19:51:04` The service was not restarted: it re-reads its config on a signature it cannot verify  
✅ `19:51:04` The socket unit's file is unchanged: a rotation does not move the port  
✅ `19:51:04` …and the socket kept listening (active since Thu 2026-12-24 22:50:50 +03)  
✅ `19:51:04` The agent's sync delivered it (sync.log)  
✅ `19:51:04` Calls work on the new secret  

## Systemd holds the port: the agent half stopped, restarted or killed

✅ `19:51:04` While the agent half runs, nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000  
✅ `19:51:04` systemctl stop lamalibre-app-e2e-apphost-ops.service: sampled while it stayed stopped  
✅ `19:51:04` lamalibre-app-e2e-apphost-ops.socket stays active, listening on 127.0.0.1:21000  
✅ `19:51:04` ss: systemd (pid 1) alone holds the port  
✅ `19:51:04` …and nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000: no window to take it  
✅ `19:51:05` A connection to the port finds the agent half again: systemd started it for the connection waiting on its socket  
✅ `19:51:05` lamalibre-app-e2e-apphost-ops.service is active again (MainPID 35592)  
✅ `19:51:05` The pages answer through the tunnel  
✅ `19:51:09` systemctl restart: a new agent half (MainPID 35592 → 35916)  
✅ `19:51:18` kill -9: Restart=always brings a new one (MainPID 35916 → 36232)  
✅ `19:51:31` The client made 99 requests across the restart and the kill (longest wait 5237 ms)  
✅ `19:51:31` …none refused: the port was never closed  
✅ `19:51:31` …every answer the agent half's (401 to a bare call)  
✅ `19:51:31` …at most the requests in flight at the two stops cut ({})  
✅ `19:51:31` lamalibre-app-e2e-apphost-ops.socket listened throughout: active since Thu 2026-12-24 22:50:50 +03  
✅ `19:51:31` The new agent half was handed the same listening socket (descriptor 3)  
✅ `19:51:31` The pages answer  

## A reboot of the agent VM brings it all back

ℹ️ `19:51:31` Restarting lamaste-agent  
✅ `19:51:45` The agent VM is back  
✅ `19:51:45` lamalibre-app-e2e-apphost-ops.service started at boot  
✅ `19:51:46` The tunnel is up again: the pages answer  
✅ `19:51:46` Agent half 1.0.0, as lamaste-app-e2e-apphost-ops  
✅ `19:51:46` Its data survived the reboot  
✅ `19:51:46` …and it was started again (start 5)  
✅ `19:51:46` …on systemd's socket, descriptor 3  
✅ `19:51:46` Its process is lamaste-app-e2e-apphost-ops's  
✅ `19:51:46` The service's copy kept the rotated secret  
✅ `19:51:46` lamalibre-app-e2e-apphost-ops.socket came back at boot, listening on 127.0.0.1:21000  
✅ `19:51:46` ss: the listening socket is systemd's and the agent half's (MainPID 654)  
✅ `19:51:46` The agent half's descriptor 3 is that socket  
✅ `19:51:46` The agent's sync timer runs again  
✅ `19:51:46` The relay's health of the hosting is up  

## Update to 1.1.0: approved, the new agent half first

✅ `19:51:47` The update waits for approval: its agent half changed  
✅ `19:51:47` …pinned to the integrity of @lamalibre/e2e-apphost-ops-agent@1.1.0  
✅ `19:51:47` Until it is approved, 1.0.0 stays  
✅ `19:51:55` The update succeeded ()  
✅ `19:51:55` Step: agent install:pre-tunnel  
✅ `19:51:55` Step: install the new agent half  
✅ `19:51:55` Step: install the new version  
✅ `19:51:55` Step: agent install:post-tunnel  
✅ `19:51:55` The agent half was switched before the relay package  
✅ `19:51:55` current → 1.1.0, previous → 1.0.0  
✅ `19:51:55` Both versions are kept  
✅ `19:51:55` lamalibre-app-e2e-apphost-ops.service is active  
✅ `19:51:55` …as a new process (MainPID 654 → 1437)  
✅ `19:51:55` …on the same socket: lamalibre-app-e2e-apphost-ops.socket listened throughout the update (since Thu 2026-12-24 22:51:45 +03)  
✅ `19:51:55` The pages come from 1.1.0  
✅ `19:51:55` …which found the data 1.0.0 left  
✅ `19:51:55` The relay package is 1.1.0  
✅ `19:51:55` The relay records agent half 1.1.0  
✅ `19:51:55` 1.0.0 answered the pre stage  
✅ `19:51:55` 1.1.0 answered the post stage  
✅ `19:51:55` Audit: plugin.agent-half.installed for the upgrade  

## Update to 1.2.0: its post stage fails, 1.1.0 comes back

✅ `19:51:56` 1.2.0 waits for approval  
✅ `19:52:11` The update was rolled back  
✅ `19:52:11` …because the 1.2.0 agent half refused its post stage  
✅ `19:52:11` 1.2.0 had been installed and activated  
✅ `19:52:11` Its post stage failed  
✅ `19:52:11` The relay package was restored  
✅ `19:52:11` The previous agent half was activated  
✅ `19:52:11` current → 1.1.0 again (previous → 1.2.0)  
✅ `19:52:11` Only the current and the previous version are kept  
✅ `19:52:11` lamalibre-app-e2e-apphost-ops.service is active  
✅ `19:52:11` …as a new process again (MainPID 1437 → 2237)  
✅ `19:52:11` …on the socket from boot: it listened through 1.2.0 and the rollback  
✅ `19:52:11` The pages come from 1.1.0  
✅ `19:52:11` …with the data kept throughout  
✅ `19:52:11` The relay package is 1.1.0 again  
✅ `19:52:11` The relay records agent half 1.1.0  
✅ `19:52:11` 1.1.0's approval stands  
✅ `19:52:11` 1.2.0 was asked, and refused  
✅ `19:52:11` Audit: plugin.agent-half.activated 1.1.0  
✅ `19:52:12` Audit: plugin.update.reverted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `100` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `100` |

ℹ️ `19:52:12` Cleaning up test resources...  
