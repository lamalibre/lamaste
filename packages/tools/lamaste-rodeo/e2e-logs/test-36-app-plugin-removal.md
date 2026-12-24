# Lamaste E2E: 36 — App plugin agent half: removal and refusals (Three-VM)

> Started at `2026-12-24 19:52:25 UTC`


## Pre-flight

✅ `19:52:25` Onboarding is complete  
✅ `19:52:26` Agent test-agent is enrolled on the host  
✅ `19:52:26` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:52:26` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:52:26` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install and host the plugin

✅ `19:52:27` Fixtures built: @lamalibre/e2e-apphost-rm-server, @lamalibre/e2e-apphost-deps-server and a tampered @lamalibre/e2e-apphost-rm-agent@1.0.0  
✅ `19:52:42` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-rm-server, @lamalibre/e2e-apphost-rm-agent, @lamalibre/e2e-apphost-deps-server, @lamalibre/e2e-apphost-deps-agent )  
✅ `19:52:42` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:52:44` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:52:44.053Z"})  
✅ `19:52:44` …through its own OIDC client  
✅ `19:52:44` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `19:52:49` Installed @lamalibre/e2e-apphost-rm-server@1.0.0 and approved its agent half  
✅ `19:52:49` The relay pinned the integrity the stand-in Feria publishes  
✅ `19:53:00` Hosted on test-agent ()  
✅ `19:53:00` The agent half answers through the tunnel (its data: instance 918913c8fbf41975)  
✅ `19:53:00` Its socket unit holds port 21000  

## Unhosting keeps the agent half's data and account

✅ `19:53:11` The unhosting succeeded ()  
✅ `19:53:11` Step: agent uninstall:pre-teardown  
✅ `19:53:11` Step: remove the tunnel  
✅ `19:53:11` Step: agent uninstall:post-teardown  
✅ `19:53:11` Step: remove the agent half  
✅ `19:53:11` Step: revoke the secret and the capability  
✅ `19:53:11` Audit: plugin.agent-half.removed, data kept  
✅ `19:53:11` Unhosted: no hosting record (no secret)  
✅ `19:53:11` Unhosted: no internal tunnel  
✅ `19:53:11` Unhosted: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `19:53:11` Unhosted: no unit  
✅ `19:53:11` Unhosted: no socket unit  
✅ `19:53:11` Unhosted: no code, no config  
✅ `19:53:11` Unhosted: not in the agent's record  
✅ `19:53:11` Unhosted: nothing listens on port 21000: the socket let go of it  
✅ `19:53:11` Unhosted: the data directory stays, still the account's  
✅ `19:53:11` …with the agent half's data in it  
✅ `19:53:11` Unhosted: the account lamaste-app-e2e-apphost-rm stays  
✅ `19:53:12` Unhosted: the agent dropped its copy of the plugin config  

## A tarball that is not the pinned one is refused

✅ `19:53:12` The published tarball (the pinned bytes) is kept aside  
✅ `19:53:12` The stand-in Feria now serves other bytes as @lamalibre/e2e-apphost-rm-agent@1.0.0  
✅ `19:53:12` …whose integrity is not the pinned one  
✅ `19:53:12` …and its packument says so: npm itself has nothing to object to  
✅ `19:53:19` Hosting failed  
✅ `19:53:19` …at install the agent half  
✅ `19:53:19` …the agent refused the tarball against the pinned integrity  
✅ `19:53:19` The tunnel was never granted  
✅ `19:53:19` agent:test-agent did fetch the republished tarball  
✅ `19:53:20` Refused: no hosting record (no secret)  
✅ `19:53:20` Refused: no internal tunnel  
✅ `19:53:20` Refused: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `19:53:20` Refused: no unit  
✅ `19:53:20` Refused: no socket unit  
✅ `19:53:20` Refused: no code, no config  
✅ `19:53:20` Refused: not in the agent's record  
✅ `19:53:20` Refused: the kept data is untouched  
✅ `19:53:20` Refused: the agent dropped its copy of the plugin config  

## Hosting again finds the kept data; purge removes it

✅ `19:53:20` The stand-in Feria serves the published bytes again  
✅ `19:53:31` Hosted again ()  
✅ `19:53:31` The agent half found the data the unhosting kept  
✅ `19:53:42` Uninstalled with purge ()  
✅ `19:53:42` The plugin is gone from the relay  
✅ `19:53:42` Purged: no hosting record (no secret)  
✅ `19:53:42` Purged: no internal tunnel  
✅ `19:53:42` Purged: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `19:53:42` Purged: no unit  
✅ `19:53:42` Purged: no socket unit  
✅ `19:53:42` Purged: no code, no config  
✅ `19:53:42` Purged: not in the agent's record  
✅ `19:53:42` Purged: nothing listens on port 21000: the socket let go of it  
✅ `19:53:42` Purged: no data directory  
✅ `19:53:42` Purged: no lamaste-app-e2e-apphost-rm account or group  

## An agent package that is not bundled is refused

✅ `19:53:46` Installed @lamalibre/e2e-apphost-deps-server; its agent half is @lamalibre/e2e-apphost-deps-agent  
✅ `19:53:54` Hosting failed  
✅ `19:53:54` …at install the agent half  
✅ `19:53:54` …the agent's helper refused a package with dependencies  
✅ `19:53:54` Refused: no hosting record (no secret)  
✅ `19:53:54` Refused: no internal tunnel  
✅ `19:53:54` Refused: no plugin:e2e-apphost-deps:host on the agent's certificate  
✅ `19:53:54` Refused: no unit  
✅ `19:53:54` Refused: no socket unit  
✅ `19:53:54` Refused: no code, no config  
✅ `19:53:54` Refused: not in the agent's record  
✅ `19:53:54` Refused: no data directory, no account  

## With the agent's push-install window closed, hosting is refused

✅ `19:53:54` Hosting is refused (403)  
✅ `19:53:54` …push_install_refused (Push install access not enabled for agent "test-agent")  
✅ `19:53:54` Nothing was started  
✅ `19:53:55` e2e-apphost-deps, never hosted, is uninstalled at once  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `83` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `83` |

ℹ️ `19:53:55` Cleaning up test resources...  
