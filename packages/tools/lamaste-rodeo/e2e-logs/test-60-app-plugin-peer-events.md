# Lamaste E2E: 60 — Events between app plugins across a consumer restart (Three-VM)

> Started at `2026-12-19 09:49:14 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `09:49:14` Onboarding is complete  
✅ `09:49:14` Agent test-agent is enrolled on the host  
✅ `09:49:14` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:49:15` The agent VM's lamaste-agent has the apphost command  
✅ `09:49:15` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `09:49:15` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `09:49:17` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `09:49:32` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `09:49:32` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:49:33` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:49:33.274Z"})  
✅ `09:49:33` …through its own OIDC client  
✅ `09:49:34` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:49:43` e2e-pdir installed and approved (its peers block in the digest)  
✅ `09:49:44` e2e-pcons installed and approved  
✅ `09:49:55` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `09:50:05` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `09:50:06` Both halves are identity-ready (their feeds at the head)  
✅ `09:50:06` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `09:50:06` Two events published before the consumer was ever granted anything  
✅ `09:50:06` The shelf grants e2e-pdir:read (and its unit.changed events) to e2e-pcons  
✅ `09:50:06` GET /api/peers: the subscription to unit.changed  

## First contact: an initial gap, then the events in order

✅ `09:50:06` The consumer started with an 'initial' gap: onGap ran (its reconcile)  
✅ `09:50:07` …and was given none of the events from before its starting point  
✅ `09:50:07` Three events delivered in order: a-1,a-2,a-3  

## The consumer's agent half stopped: events wait, then come once

✅ `09:50:37` The relay's health of e2e-pcons is down (app)  
✅ `09:50:37` Four events published while the consumer is stopped  
✅ `09:50:54` Started again: up, and the relay attached its channel anew  
✅ `09:50:54` It caught up from its cursor: b-1..b-4 after a-1..a-3  
✅ `09:50:55` Every event exactly once, in order of the provider's seq  
✅ `09:50:55` No gap across the restart: the cursor was enough  

## The grant removed, events meanwhile, granted again

✅ `09:50:55` The shelf removed  
✅ `09:51:15` Events published without a grant are not delivered  
✅ `09:51:15` The consumer will hold its next reconcile open  
✅ `09:51:16` The shelf applied again  
✅ `09:51:29` Granted again: a 'granted' gap (a new epoch), onGap running  
✅ `09:51:29` The pending gap: granted, resuming from 11 — past c-1 and c-2  
✅ `09:51:29` A pull by hand with the gap's epoch and stream from position 0: answered ()  
✅ `09:51:29` …with a gap and no events: c-1 and c-2, published without a grant, stay out of reach  
✅ `09:51:29` The reconcile released  
✅ `09:51:30` Only what came after the new grant is delivered: d-1, never c-1 or c-2  
✅ `09:51:30` Still each exactly once, in order  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `09:51:30` Cleaning up test resources...  
