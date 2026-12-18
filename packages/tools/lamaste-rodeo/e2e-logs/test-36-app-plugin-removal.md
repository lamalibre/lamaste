# Lamaste E2E: 36 — App plugin agent half: removal and refusals (Three-VM)

> Started at `2026-12-18 22:25:33 UTC`


## Pre-flight

✅ `22:25:33` Onboarding is complete  
✅ `22:25:33` Agent test-agent is enrolled on the host  
✅ `22:25:34` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:25:34` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:25:34` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install and host the plugin

✅ `22:25:35` Fixtures built: @lamalibre/e2e-apphost-rm-server, @lamalibre/e2e-apphost-deps-server and a tampered @lamalibre/e2e-apphost-rm-agent@1.0.0  
✅ `22:25:50` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-rm-server, @lamalibre/e2e-apphost-rm-agent, @lamalibre/e2e-apphost-deps-server, @lamalibre/e2e-apphost-deps-agent )  
✅ `22:25:50` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:25:51` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:25:51.406Z"})  
✅ `22:25:51` …through its own OIDC client  
✅ `22:25:52` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:25:57` Installed @lamalibre/e2e-apphost-rm-server@1.0.0 and approved its agent half  
✅ `22:25:57` The relay pinned the integrity the stand-in Feria publishes  
✅ `22:26:08` Hosted on test-agent ()  
✅ `22:26:08` The agent half answers through the tunnel (its data: instance 4f76fabdf52ba731)  
✅ `22:26:08` Its socket unit holds port 21000  

## Unhosting keeps the agent half's data and account

✅ `22:26:18` The unhosting succeeded ()  
✅ `22:26:18` Step: agent uninstall:pre-teardown  
✅ `22:26:18` Step: remove the tunnel  
✅ `22:26:18` Step: agent uninstall:post-teardown  
✅ `22:26:18` Step: remove the agent half  
✅ `22:26:18` Step: revoke the secret and the capability  
✅ `22:26:18` Audit: plugin.agent-half.removed, data kept  
✅ `22:26:19` Unhosted: no hosting record (no secret)  
✅ `22:26:19` Unhosted: no internal tunnel  
✅ `22:26:19` Unhosted: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `22:26:19` Unhosted: no unit  
✅ `22:26:19` Unhosted: no socket unit  
✅ `22:26:19` Unhosted: no code, no config  
✅ `22:26:19` Unhosted: not in the agent's record  
✅ `22:26:19` Unhosted: nothing listens on port 21000: the socket let go of it  
✅ `22:26:19` Unhosted: the data directory stays, still the account's  
✅ `22:26:19` …with the agent half's data in it  
✅ `22:26:19` Unhosted: the account lamaste-app-e2e-apphost-rm stays  
✅ `22:26:19` Unhosted: the agent dropped its copy of the plugin config  

## A tarball that is not the pinned one is refused

✅ `22:26:19` The published tarball (the pinned bytes) is kept aside  
✅ `22:26:19` The stand-in Feria now serves other bytes as @lamalibre/e2e-apphost-rm-agent@1.0.0  
✅ `22:26:19` …whose integrity is not the pinned one  
✅ `22:26:19` …and its packument says so: npm itself has nothing to object to  
✅ `22:26:27` Hosting failed  
✅ `22:26:27` …at install the agent half  
✅ `22:26:27` …the agent refused the tarball against the pinned integrity  
✅ `22:26:27` The tunnel was never granted  
✅ `22:26:27` agent:test-agent did fetch the republished tarball  
✅ `22:26:27` Refused: no hosting record (no secret)  
✅ `22:26:27` Refused: no internal tunnel  
✅ `22:26:27` Refused: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `22:26:27` Refused: no unit  
✅ `22:26:27` Refused: no socket unit  
✅ `22:26:27` Refused: no code, no config  
✅ `22:26:27` Refused: not in the agent's record  
✅ `22:26:27` Refused: the kept data is untouched  
✅ `22:26:27` Refused: the agent dropped its copy of the plugin config  

## Hosting again finds the kept data; purge removes it

✅ `22:26:27` The stand-in Feria serves the published bytes again  
✅ `22:26:38` Hosted again ()  
✅ `22:26:38` The agent half found the data the unhosting kept  
✅ `22:26:48` Uninstalled with purge ()  
✅ `22:26:49` The plugin is gone from the relay  
✅ `22:26:49` Purged: no hosting record (no secret)  
✅ `22:26:49` Purged: no internal tunnel  
✅ `22:26:49` Purged: no plugin:e2e-apphost-rm:host on the agent's certificate  
✅ `22:26:49` Purged: no unit  
✅ `22:26:49` Purged: no socket unit  
✅ `22:26:49` Purged: no code, no config  
✅ `22:26:49` Purged: not in the agent's record  
✅ `22:26:49` Purged: nothing listens on port 21000: the socket let go of it  
✅ `22:26:49` Purged: no data directory  
✅ `22:26:49` Purged: no lamaste-app-e2e-apphost-rm account or group  

## An agent package that is not bundled is refused

✅ `22:26:53` Installed @lamalibre/e2e-apphost-deps-server; its agent half is @lamalibre/e2e-apphost-deps-agent  
✅ `22:27:00` Hosting failed  
✅ `22:27:00` …at install the agent half  
✅ `22:27:00` …the agent's helper refused a package with dependencies  
✅ `22:27:00` Refused: no hosting record (no secret)  
✅ `22:27:00` Refused: no internal tunnel  
✅ `22:27:00` Refused: no plugin:e2e-apphost-deps:host on the agent's certificate  
✅ `22:27:01` Refused: no unit  
✅ `22:27:01` Refused: no socket unit  
✅ `22:27:01` Refused: no code, no config  
✅ `22:27:01` Refused: not in the agent's record  
✅ `22:27:01` Refused: no data directory, no account  

## With the agent's push-install window closed, hosting is refused

✅ `22:27:01` Hosting is refused (403)  
✅ `22:27:01` …push_install_refused (Push install access not enabled for agent "test-agent")  
✅ `22:27:01` Nothing was started  
✅ `22:27:01` e2e-apphost-deps, never hosted, is uninstalled at once  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `83` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `83` |

ℹ️ `22:27:01` Cleaning up test resources...  
