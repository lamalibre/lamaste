# Lamaste E2E: 38 — App plugin with its hosting agent offline (Three-VM)

> Started at `2026-12-19 09:05:41 UTC`


## Pre-flight

✅ `09:05:41` Onboarding is complete  
✅ `09:05:41` Agent test-agent is enrolled on the host  
✅ `09:05:42` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:05:42` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:05:42` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install, host and configure the plugin

✅ `09:05:42` Fixture built: @lamalibre/e2e-apphost-off-server 1.0.0 (settings v1) and its agent package  
✅ `09:05:50` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-off-server, @lamalibre/e2e-apphost-off-agent )  
✅ `09:05:50` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:05:51` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:05:51.812Z"})  
✅ `09:05:51` …through its own OIDC client  
✅ `09:05:52` Test secret A, made on the host VM in a 0600 file  
✅ `09:05:52` Test secret C, for a change while the agent is offline  
✅ `09:05:53` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:05:58` Installed @lamalibre/e2e-apphost-off-server@1.0.0 and approved its agent half  
✅ `09:06:08` Hosted on test-agent ()  
✅ `09:06:25` The relay's health of the hosting is up  
✅ `09:06:25` Configured: secret A and region us  
✅ `09:06:25` The agent half holds secret A (by digest)…  
✅ `09:06:25` …and region us  

## While the agent runs, the relay sees it sync

✅ `09:06:25` The hosting carries agentLastSeenAt 2026-12-19T09:06:08.802Z: the agent synced within the last two minutes  
✅ `09:06:26` GET /api/certs/agent: test-agent carries lastSeenAt  
✅ `09:06:26` GET settings: live, the hosting up, the agent's last contact shown  
✅ `09:06:30` agentLastSeenAt advances as the agent syncs (2026-12-19T09:06:30.156Z)  

## The agent VM down: offline, read from the cache, writes refused

ℹ️ `09:06:30` Stopping lamaste-agent  
✅ `09:06:31` The agent VM is stopped  
✅ `09:06:31` agentLastSeenAt (2026-12-19T09:06:30.156Z) is from before the agent went down  
✅ `09:06:31` …its last sync, shortly before  
✅ `09:06:55` The health monitor reports the hosting down  
✅ `09:06:55` Hosting view: down, reason tunnel — nothing answers on the relay's end of the tunnel  
✅ `09:06:55` …since the agent went down (2026-12-19T09:06:52.916Z)  
✅ `09:06:55` …its agentLastSeenAt still the last sync  
✅ `09:06:55` The pages answer 502 while the hosting is down…  
✅ `09:06:55` …reason tunnel: the hosting agent is unreachable  
✅ `09:06:55` GET /api/plugins shows the hosting down  
✅ `09:06:55` …and the plugin configured, from the cache  
✅ `09:06:55` GET settings still answers  
✅ `09:06:55` …from the relay's cache  
✅ `09:06:55` …saying the hosting is down (tunnel)  
✅ `09:06:55` …and when the agent was last seen  
✅ `09:06:55` …with what was last synced: configured, region us, apiKey { set: true, setAt }  
✅ `09:06:55` …synced before the agent went down (2026-12-19T09:06:30.411Z; last live read 2026-12-19T09:06:30.411Z)  
✅ `09:06:55` A change is refused while the agent is offline (503)  
✅ `09:06:55` …hosting_offline, with the hosting's state  
✅ `09:06:56` …so is one that carries a new secret, C  
✅ `09:06:56` Secret C (and A) is on no relay file, in no state.db row, journal line or answer: nothing kept to deliver later  
✅ `09:06:56` …searches that find what is there  
✅ `09:07:41` agentLastSeenAt has not moved 70 seconds later  
✅ `09:07:41` …nor the agent's lastSeenAt on GET /api/certs/agent (2026-12-19T09:06:30.156Z)  
✅ `09:07:41` …which is from before the agent went down too  

## The agent VM back: up, live, writes accepted

ℹ️ `09:07:41` Starting lamaste-agent  
✅ `09:07:57` The agent VM is back  
✅ `09:08:14` The health monitor reports the hosting up again  
✅ `09:08:14` The pages answer again  
✅ `09:08:14` GET settings is live again  
✅ `09:08:15` A change is accepted again  
✅ `09:08:15` …and reaches the agent half (region eu, revision 2)  
✅ `09:08:15` The agent half still holds secret A: the offline write with secret C never arrived  
✅ `09:08:15` agentLastSeenAt advances again (2026-12-19T09:08:15.595Z)  
✅ `09:08:16` …and so does lastSeenAt on GET /api/certs/agent (2026-12-19T09:08:15.982Z)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `09:08:16` Cleaning up test resources...  
