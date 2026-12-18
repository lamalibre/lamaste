# Lamaste E2E: 60 — Events between app plugins across a consumer restart (Three-VM)

> Started at `2026-12-18 23:11:00 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `23:11:00` Onboarding is complete  
✅ `23:11:00` Agent test-agent is enrolled on the host  
✅ `23:11:01` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:11:01` The agent VM's lamaste-agent has the apphost command  
✅ `23:11:01` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `23:11:02` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `23:11:02` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `23:11:17` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `23:11:17` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:11:18` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:11:18.655Z"})  
✅ `23:11:18` …through its own OIDC client  
✅ `23:11:19` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:11:28` e2e-pdir installed and approved (its peers block in the digest)  
✅ `23:11:28` e2e-pcons installed and approved  
✅ `23:11:39` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `23:11:49` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `23:11:49` Both halves are identity-ready (their feeds at the head)  
✅ `23:11:49` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `23:11:49` Two events published before the consumer was ever granted anything  
✅ `23:11:50` The shelf grants e2e-pdir:read (and its unit.changed events) to e2e-pcons  
✅ `23:11:50` GET /api/peers: the subscription to unit.changed  

## First contact: an initial gap, then the events in order

✅ `23:11:50` The consumer started with an 'initial' gap: onGap ran (its reconcile)  
✅ `23:11:50` …and was given none of the events from before its starting point  
✅ `23:11:50` Three events delivered in order: a-1,a-2,a-3  

## The consumer's agent half stopped: events wait, then come once

✅ `23:12:17` The relay's health of e2e-pcons is down (app)  
✅ `23:12:17` Four events published while the consumer is stopped  
✅ `23:12:37` Started again: up, and the relay attached its channel anew  
✅ `23:12:37` It caught up from its cursor: b-1..b-4 after a-1..a-3  
✅ `23:12:37` Every event exactly once, in order of the provider's seq  
✅ `23:12:37` No gap across the restart: the cursor was enough  

## The grant removed, events meanwhile, granted again

✅ `23:12:38` The shelf removed  
✅ `23:12:58` Events published without a grant are not delivered  
✅ `23:12:58` The consumer will hold its next reconcile open  
✅ `23:12:58` The shelf applied again  
✅ `23:13:11` Granted again: a 'granted' gap (a new epoch), onGap running  
✅ `23:13:11` The pending gap: granted, resuming from 11 — past c-1 and c-2  
✅ `23:13:12` A pull by hand with the gap's epoch and stream from position 0: answered ()  
✅ `23:13:12` …with a gap and no events: c-1 and c-2, published without a grant, stay out of reach  
✅ `23:13:12` The reconcile released  
✅ `23:13:12` Only what came after the new grant is delivered: d-1, never c-1 or c-2  
✅ `23:13:12` Still each exactly once, in order  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `23:13:12` Cleaning up test resources...  
