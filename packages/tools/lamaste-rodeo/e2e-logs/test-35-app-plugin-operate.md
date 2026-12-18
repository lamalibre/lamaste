# Lamaste E2E: 35 — App plugin agent half: rotation, reboot, update (Three-VM)

> Started at `2026-12-18 22:23:22 UTC`


## Pre-flight

✅ `22:23:23` Onboarding is complete  
✅ `22:23:23` Agent test-agent is enrolled on the host  
✅ `22:23:23` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:23:23` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:23:23` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install and host the plugin (1.0.0)

✅ `22:23:24` Fixtures built: @lamalibre/e2e-apphost-ops-server 1.0.0, 1.1.0 and 1.2.0 (a bad release) with their agent packages  
✅ `22:23:45` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-ops-server, @lamalibre/e2e-apphost-ops-agent )  
✅ `22:23:45` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:23:46` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:23:46.848Z"})  
✅ `22:23:46` …through its own OIDC client  
✅ `22:23:50` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:23:55` Installed @lamalibre/e2e-apphost-ops-server@1.0.0 and approved its agent half  
✅ `22:24:06` Hosted on test-agent ()  
✅ `22:24:06` Agent half 1.0.0 answers through the tunnel as lamaste-app-e2e-apphost-ops  

## A rotation reaches the service's copy before it is acknowledged

✅ `22:24:06` lamalibre-app-e2e-apphost-ops.socket listens on 127.0.0.1:21000 (since Sat 2026-12-19 01:23:57 +03)  
✅ `22:24:06` The service's copy holds the current secret  
✅ `22:24:07` Rotation pending  
✅ `22:24:07` A new secret was issued  
✅ `22:24:07` Calls keep working while the rotation is pending  
✅ `22:24:09` The relay has the new secret acknowledged  
✅ `22:24:09` …and by then the service's copy held it: written before the acknowledgement  
✅ `22:24:10` /etc/lamalibre/apps/e2e-apphost-ops/plugin-config.json carries the new secret  
✅ `22:24:10` …the one the agent holds  
✅ `22:24:10` …still 0600, the account's  
✅ `22:24:10` The service was not restarted: it re-reads its config on a signature it cannot verify  
✅ `22:24:10` The socket unit's file is unchanged: a rotation does not move the port  
✅ `22:24:10` …and the socket kept listening (active since Sat 2026-12-19 01:23:57 +03)  
✅ `22:24:10` The agent's sync delivered it (sync.log)  
✅ `22:24:10` Calls work on the new secret  

## Systemd holds the port: the agent half stopped, restarted or killed

✅ `22:24:10` While the agent half runs, nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000  
✅ `22:24:10` systemctl stop lamalibre-app-e2e-apphost-ops.service: sampled while it stayed stopped  
✅ `22:24:10` lamalibre-app-e2e-apphost-ops.socket stays active, listening on 127.0.0.1:21000  
✅ `22:24:10` ss: systemd (pid 1) alone holds the port  
✅ `22:24:10` …and nobody can bind neither 127.0.0.1:21000 nor 0.0.0.0:21000: no window to take it  
✅ `22:24:10` A connection to the port finds the agent half again: systemd started it for the connection waiting on its socket  
✅ `22:24:11` lamalibre-app-e2e-apphost-ops.service is active again (MainPID 35776)  
✅ `22:24:11` The pages answer through the tunnel  
✅ `22:24:15` systemctl restart: a new agent half (MainPID 35776 → 36106)  
✅ `22:24:24` kill -9: Restart=always brings a new one (MainPID 36106 → 36429)  
✅ `22:24:37` The client made 108 requests across the restart and the kill (longest wait 5215 ms)  
✅ `22:24:37` …none refused: the port was never closed  
✅ `22:24:37` …every answer the agent half's (401 to a bare call)  
✅ `22:24:37` …at most the requests in flight at the two stops cut ({})  
✅ `22:24:37` lamalibre-app-e2e-apphost-ops.socket listened throughout: active since Sat 2026-12-19 01:23:57 +03  
✅ `22:24:37` The new agent half was handed the same listening socket (descriptor 3)  
✅ `22:24:37` The pages answer  

## A reboot of the agent VM brings it all back

ℹ️ `22:24:37` Restarting lamaste-agent  
✅ `22:24:54` The agent VM is back  
✅ `22:24:54` lamalibre-app-e2e-apphost-ops.service started at boot  
✅ `22:24:54` The tunnel is up again: the pages answer  
✅ `22:24:54` Agent half 1.0.0, as lamaste-app-e2e-apphost-ops  
✅ `22:24:54` Its data survived the reboot  
✅ `22:24:54` …and it was started again (start 5)  
✅ `22:24:54` …on systemd's socket, descriptor 3  
✅ `22:24:55` Its process is lamaste-app-e2e-apphost-ops's  
✅ `22:24:55` The service's copy kept the rotated secret  
✅ `22:24:55` lamalibre-app-e2e-apphost-ops.socket came back at boot, listening on 127.0.0.1:21000  
✅ `22:24:55` ss: the listening socket is systemd's and the agent half's (MainPID 653)  
✅ `22:24:55` The agent half's descriptor 3 is that socket  
✅ `22:24:55` The agent's sync timer runs again  
✅ `22:24:55` The relay's health of the hosting is up  

## Update to 1.1.0: approved, the new agent half first

✅ `22:24:55` The update waits for approval: its agent half changed  
✅ `22:24:55` …pinned to the integrity of @lamalibre/e2e-apphost-ops-agent@1.1.0  
✅ `22:24:55` Until it is approved, 1.0.0 stays  
✅ `22:25:03` The update succeeded ()  
✅ `22:25:03` Step: agent install:pre-tunnel  
✅ `22:25:03` Step: install the new agent half  
✅ `22:25:03` Step: install the new version  
✅ `22:25:03` Step: agent install:post-tunnel  
✅ `22:25:03` The agent half was switched before the relay package  
✅ `22:25:03` current → 1.1.0, previous → 1.0.0  
✅ `22:25:03` Both versions are kept  
✅ `22:25:03` lamalibre-app-e2e-apphost-ops.service is active  
✅ `22:25:03` …as a new process (MainPID 653 → 1486)  
✅ `22:25:03` …on the same socket: lamalibre-app-e2e-apphost-ops.socket listened throughout the update (since Sat 2026-12-19 01:24:50 +03)  
✅ `22:25:04` The pages come from 1.1.0  
✅ `22:25:04` …which found the data 1.0.0 left  
✅ `22:25:04` The relay package is 1.1.0  
✅ `22:25:04` The relay records agent half 1.1.0  
✅ `22:25:04` 1.0.0 answered the pre stage  
✅ `22:25:04` 1.1.0 answered the post stage  
✅ `22:25:04` Audit: plugin.agent-half.installed for the upgrade  

## Update to 1.2.0: its post stage fails, 1.1.0 comes back

✅ `22:25:04` 1.2.0 waits for approval  
✅ `22:25:18` The update was rolled back  
✅ `22:25:18` …because the 1.2.0 agent half refused its post stage  
✅ `22:25:18` 1.2.0 had been installed and activated  
✅ `22:25:18` Its post stage failed  
✅ `22:25:18` The relay package was restored  
✅ `22:25:18` The previous agent half was activated  
✅ `22:25:18` current → 1.1.0 again (previous → 1.2.0)  
✅ `22:25:18` Only the current and the previous version are kept  
✅ `22:25:18` lamalibre-app-e2e-apphost-ops.service is active  
✅ `22:25:18` …as a new process again (MainPID 1486 → 2291)  
✅ `22:25:18` …on the socket from boot: it listened through 1.2.0 and the rollback  
✅ `22:25:19` The pages come from 1.1.0  
✅ `22:25:19` …with the data kept throughout  
✅ `22:25:19` The relay package is 1.1.0 again  
✅ `22:25:19` The relay records agent half 1.1.0  
✅ `22:25:19` 1.1.0's approval stands  
✅ `22:25:19` 1.2.0 was asked, and refused  
✅ `22:25:19` Audit: plugin.agent-half.activated 1.1.0  
✅ `22:25:19` Audit: plugin.update.reverted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `100` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `100` |

ℹ️ `22:25:19` Cleaning up test resources...  
