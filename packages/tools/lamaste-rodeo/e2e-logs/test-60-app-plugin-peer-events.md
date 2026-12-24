# Lamaste E2E: 60 — Events between app plugins across a consumer restart (Three-VM)

> Started at `2026-12-24 20:39:08 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `20:39:08` Onboarding is complete  
✅ `20:39:08` Agent test-agent is enrolled on the host  
✅ `20:39:08` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:39:09` The agent VM's lamaste-agent has the apphost command  
✅ `20:39:09` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `20:39:10` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `20:39:11` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `20:39:29` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `20:39:29` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:39:30` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:39:30.664Z"})  
✅ `20:39:30` …through its own OIDC client  
✅ `20:39:31` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:39:41` e2e-pdir installed and approved (its peers block in the digest)  
✅ `20:39:41` e2e-pcons installed and approved  
✅ `20:39:56` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `20:40:06` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `20:40:07` Both halves are identity-ready (their feeds at the head)  
✅ `20:40:07` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `20:40:07` Two events published before the consumer was ever granted anything  
✅ `20:40:07` The shelf grants e2e-pdir:read (and its unit.changed events) to e2e-pcons  
✅ `20:40:07` GET /api/peers: the subscription to unit.changed  

## First contact: an initial gap, then the events in order

✅ `20:40:11` The consumer started with an 'initial' gap: onGap ran (its reconcile)  
✅ `20:40:11` …and was given none of the events from before its starting point  
✅ `20:40:11` Three events delivered in order: a-1,a-2,a-3  

## The consumer's agent half stopped: events wait, then come once

✅ `20:40:38` The relay's health of e2e-pcons is down (app)  
✅ `20:40:38` Four events published while the consumer is stopped  
✅ `20:40:58` Started again: up, and the relay attached its channel anew  
✅ `20:40:58` It caught up from its cursor: b-1..b-4 after a-1..a-3  
✅ `20:40:58` Every event exactly once, in order of the provider's seq  
✅ `20:40:58` No gap across the restart: the cursor was enough  

## The grant removed, events meanwhile, granted again

✅ `20:40:59` The shelf removed  
✅ `20:41:19` Events published without a grant are not delivered  
✅ `20:41:19` The consumer will hold its next reconcile open  
✅ `20:41:19` The shelf applied again  
✅ `20:41:32` Granted again: a 'granted' gap (a new epoch), onGap running  
✅ `20:41:33` The pending gap: granted, resuming from 11 — past c-1 and c-2  
✅ `20:41:33` A pull by hand with the gap's epoch and stream from position 0: answered ()  
✅ `20:41:33` …with a gap and no events: c-1 and c-2, published without a grant, stay out of reach  
✅ `20:41:33` The reconcile released  
✅ `20:41:33` Only what came after the new grant is delivered: d-1, never c-1 or c-2  
✅ `20:41:33` Still each exactly once, in order  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `20:41:33` Cleaning up test resources...  
