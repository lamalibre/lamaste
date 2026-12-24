# Lamaste E2E: 38 — App plugin with its hosting agent offline (Three-VM)

> Started at `2026-12-24 19:56:23 UTC`


## Pre-flight

✅ `19:56:24` Onboarding is complete  
✅ `19:56:24` Agent test-agent is enrolled on the host  
✅ `19:56:24` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:56:24` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:56:24` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install, host and configure the plugin

✅ `19:56:25` Fixture built: @lamalibre/e2e-apphost-off-server 1.0.0 (settings v1) and its agent package  
✅ `19:56:35` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-off-server, @lamalibre/e2e-apphost-off-agent )  
✅ `19:56:35` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:56:36` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:56:36.459Z"})  
✅ `19:56:36` …through its own OIDC client  
✅ `19:56:36` Test secret A, made on the host VM in a 0600 file  
✅ `19:56:36` Test secret C, for a change while the agent is offline  
✅ `19:56:37` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `19:56:42` Installed @lamalibre/e2e-apphost-off-server@1.0.0 and approved its agent half  
✅ `19:56:53` Hosted on test-agent ()  
✅ `19:57:13` The relay's health of the hosting is up  
✅ `19:57:14` Configured: secret A and region us  
✅ `19:57:14` The agent half holds secret A (by digest)…  
✅ `19:57:14` …and region us  

## While the agent runs, the relay sees it sync

✅ `19:57:15` The hosting carries agentLastSeenAt 2026-12-24T19:56:53.349Z: the agent synced within the last two minutes  
✅ `19:57:16` GET /api/certs/agent: test-agent carries lastSeenAt  
✅ `19:57:17` GET settings: live, the hosting up, the agent's last contact shown  
✅ `19:57:26` agentLastSeenAt advances as the agent syncs (2026-12-24T19:57:26.854Z)  

## The agent VM down: offline, read from the cache, writes refused

ℹ️ `19:57:27` Stopping lamaste-agent  
✅ `19:57:28` The agent VM is stopped  
✅ `19:57:28` agentLastSeenAt (2026-12-24T19:57:26.854Z) is from before the agent went down  
✅ `19:57:28` …its last sync, shortly before  
✅ `19:57:53` The health monitor reports the hosting down  
✅ `19:57:55` Hosting view: down, reason tunnel — nothing answers on the relay's end of the tunnel  
✅ `19:57:55` …since the agent went down (2026-12-24T19:57:52.596Z)  
✅ `19:57:55` …its agentLastSeenAt still the last sync  
✅ `19:57:57` The pages answer 502 while the hosting is down…  
✅ `19:57:57` …reason tunnel: the hosting agent is unreachable  
✅ `19:57:57` GET /api/plugins shows the hosting down  
✅ `19:57:57` …and the plugin configured, from the cache  
✅ `19:57:57` GET settings still answers  
✅ `19:57:57` …from the relay's cache  
✅ `19:57:57` …saying the hosting is down (tunnel)  
✅ `19:57:57` …and when the agent was last seen  
✅ `19:57:57` …with what was last synced: configured, region us, apiKey { set: true, setAt }  
✅ `19:57:57` …synced before the agent went down (2026-12-24T19:57:27.143Z; last live read 2026-12-24T19:57:27.143Z)  
✅ `19:57:58` A change is refused while the agent is offline (503)  
✅ `19:57:58` …hosting_offline, with the hosting's state  
✅ `19:57:58` …so is one that carries a new secret, C  
✅ `19:57:58` Secret C (and A) is on no relay file, in no state.db row, journal line or answer: nothing kept to deliver later  
✅ `19:57:58` …searches that find what is there  
✅ `19:58:39` agentLastSeenAt has not moved 71 seconds later  
✅ `19:58:39` …nor the agent's lastSeenAt on GET /api/certs/agent (2026-12-24T19:57:26.854Z)  
✅ `19:58:39` …which is from before the agent went down too  

## The agent VM back: up, live, writes accepted

ℹ️ `19:58:39` Starting lamaste-agent  
✅ `19:58:53` The agent VM is back  
✅ `19:59:03` The health monitor reports the hosting up again  
✅ `19:59:03` The pages answer again  
✅ `19:59:04` GET settings is live again  
✅ `19:59:04` A change is accepted again  
✅ `19:59:04` …and reaches the agent half (region eu, revision 2)  
✅ `19:59:04` The agent half still holds secret A: the offline write with secret C never arrived  
✅ `19:59:11` agentLastSeenAt advances again (2026-12-24T19:59:09.985Z)  
✅ `19:59:12` …and so does lastSeenAt on GET /api/certs/agent (2026-12-24T19:59:12.436Z)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `19:59:12` Cleaning up test resources...  
