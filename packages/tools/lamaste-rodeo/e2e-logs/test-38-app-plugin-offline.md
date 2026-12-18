# Lamaste E2E: 38 — App plugin with its hosting agent offline (Three-VM)

> Started at `2026-12-18 22:29:28 UTC`


## Pre-flight

✅ `22:29:29` Onboarding is complete  
✅ `22:29:29` Agent test-agent is enrolled on the host  
✅ `22:29:29` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:29:29` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:29:29` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Install, host and configure the plugin

✅ `22:29:29` Fixture built: @lamalibre/e2e-apphost-off-server 1.0.0 (settings v1) and its agent package  
✅ `22:29:38` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-off-server, @lamalibre/e2e-apphost-off-agent )  
✅ `22:29:38` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:29:39` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:29:39.824Z"})  
✅ `22:29:39` …through its own OIDC client  
✅ `22:29:40` Test secret A, made on the host VM in a 0600 file  
✅ `22:29:40` Test secret C, for a change while the agent is offline  
✅ `22:29:40` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:29:45` Installed @lamalibre/e2e-apphost-off-server@1.0.0 and approved its agent half  
✅ `22:29:56` Hosted on test-agent ()  
✅ `22:30:12` The relay's health of the hosting is up  
✅ `22:30:13` Configured: secret A and region us  
✅ `22:30:13` The agent half holds secret A (by digest)…  
✅ `22:30:13` …and region us  

## While the agent runs, the relay sees it sync

✅ `22:30:13` The hosting carries agentLastSeenAt 2026-12-18T22:29:56.471Z: the agent synced within the last two minutes  
✅ `22:30:13` GET /api/certs/agent: test-agent carries lastSeenAt  
✅ `22:30:13` GET settings: live, the hosting up, the agent's last contact shown  
✅ `22:30:17` agentLastSeenAt advances as the agent syncs (2026-12-18T22:30:17.756Z)  

## The agent VM down: offline, read from the cache, writes refused

ℹ️ `22:30:18` Stopping lamaste-agent  
✅ `22:30:18` The agent VM is stopped  
✅ `22:30:19` agentLastSeenAt (2026-12-18T22:30:17.756Z) is from before the agent went down  
✅ `22:30:19` …its last sync, shortly before  
✅ `22:30:45` The health monitor reports the hosting down  
✅ `22:30:45` Hosting view: down, reason tunnel — nothing answers on the relay's end of the tunnel  
✅ `22:30:45` …since the agent went down (2026-12-18T22:30:43.068Z)  
✅ `22:30:45` …its agentLastSeenAt still the last sync  
✅ `22:30:45` The pages answer 502 while the hosting is down…  
✅ `22:30:45` …reason tunnel: the hosting agent is unreachable  
✅ `22:30:45` GET /api/plugins shows the hosting down  
✅ `22:30:45` …and the plugin configured, from the cache  
✅ `22:30:45` GET settings still answers  
✅ `22:30:45` …from the relay's cache  
✅ `22:30:45` …saying the hosting is down (tunnel)  
✅ `22:30:45` …and when the agent was last seen  
✅ `22:30:45` …with what was last synced: configured, region us, apiKey { set: true, setAt }  
✅ `22:30:45` …synced before the agent went down (2026-12-18T22:30:18.020Z; last live read 2026-12-18T22:30:18.020Z)  
✅ `22:30:46` A change is refused while the agent is offline (503)  
✅ `22:30:46` …hosting_offline, with the hosting's state  
✅ `22:30:46` …so is one that carries a new secret, C  
✅ `22:30:46` Secret C (and A) is on no relay file, in no state.db row, journal line or answer: nothing kept to deliver later  
✅ `22:30:46` …searches that find what is there  
✅ `22:31:29` agentLastSeenAt has not moved 70 seconds later  
✅ `22:31:30` …nor the agent's lastSeenAt on GET /api/certs/agent (2026-12-18T22:30:17.756Z)  
✅ `22:31:30` …which is from before the agent went down too  

## The agent VM back: up, live, writes accepted

ℹ️ `22:31:30` Starting lamaste-agent  
✅ `22:31:44` The agent VM is back  
✅ `22:31:54` The health monitor reports the hosting up again  
✅ `22:31:54` The pages answer again  
✅ `22:31:54` GET settings is live again  
✅ `22:31:54` A change is accepted again  
✅ `22:31:55` …and reaches the agent half (region eu, revision 2)  
✅ `22:31:55` The agent half still holds secret A: the offline write with secret C never arrived  
✅ `22:31:55` agentLastSeenAt advances again (2026-12-18T22:31:55.341Z)  
✅ `22:31:55` …and so does lastSeenAt on GET /api/certs/agent (2026-12-18T22:31:55.640Z)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `22:31:55` Cleaning up test resources...  
