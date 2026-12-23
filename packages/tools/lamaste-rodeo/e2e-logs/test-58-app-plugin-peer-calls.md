# Lamaste E2E: 58 — Calls between app plugins on two agents (Three-VM)

> Started at `2026-12-19 09:43:01 UTC`


## Pre-flight, the second agent, both plugins hosted

✅ `09:43:01` Onboarding is complete  
✅ `09:43:01` Agent test-agent is enrolled on the host  
✅ `09:43:01` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:43:02` The agent VM's lamaste-agent has the apphost command  
✅ `09:43:03` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `09:43:08` lamaste-agent installed on the visitor VM from the dev Feria (INSTALLED)  
✅ `09:43:09` An enrolment token for peer-agent2  
✅ `09:43:13` lamaste-agent setup on the visitor VM (  for it, the sync timer starts carrying it within 30 seconds.)  
✅ `09:43:13` The second agent peer-agent2 is enrolled and its sync timer is active  
✅ `09:43:17` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `09:43:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `09:43:33` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:43:34` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:43:34.230Z"})  
✅ `09:43:34` …through its own OIDC client  
✅ `09:43:39` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:43:48` e2e-pdir installed and approved (its peers block in the digest)  
✅ `09:43:48` e2e-pcons installed and approved  
✅ `09:43:59` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `09:44:10` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `09:44:10` Both halves are identity-ready (their feeds at the head)  
✅ `09:44:10` The relay attached its peer channel to e2e-pcons's half on the visitor VM  

## No shelf applied: nothing is granted

✅ `09:44:11` A call before any shelf is applied: 403 not_granted  
✅ `09:44:11` …a scope no installed plugin provides is answered alike (not_granted)  
✅ `09:44:11` GET /api/peers: e2e-pdir provides e2e-pdir:read and e2e-pdir:write  
✅ `09:44:11` …no shelf e2e-peers applied  

## Applying a shelf: refusals, then the edge

✅ `09:44:11` A scope whose namespace is not its provider's route is refused (400)  
✅ `09:44:11` A consumer that is not installed is kept pending or refused: 200 [{"scope":"e2e-pdir:read","provider":"e2e-pdir","consumer":"e2e-idsurf","state":"pending","reason":"consumer_not_installed","grantedSeq":1}]  
✅ `09:44:12` PUT /api/peers/shelves/e2e-peers: e2e-pdir:read granted to e2e-pcons  
✅ `09:44:12` GET /api/peers: the edge e2e-pcons → e2e-pdir:read is effective  
✅ `09:44:12` Audited: peer.shelf.applied  

## A granted call, from the visitor VM's agent to the agent VM's

✅ `09:44:12` GET /units/7 on e2e-pdir:read: 200 from the provider  
✅ `09:44:12` …the provider saw the peer caller the relay signed: e2e-pcons, e2e-pdir:read, major 1, one hop  
✅ `09:44:12` …and the endpoint pattern the relay matched  
✅ `09:44:12` …no user: the plugin called as itself  

## Denied: no grant, not in the allowlist, a sibling route

✅ `09:44:12` e2e-pdir:write is not granted: 403 not_granted  
✅ `09:44:12` GET /secret, which the provider serves but does not declare: 403 endpoint_not_allowed  
✅ `09:44:13` GET /units/export (matches /units/:unitId, a static route of its own on the provider): 403  
✅ `09:44:13` …the provider's SDK refused it: its route is not the endpoint the relay matched  
✅ `09:44:13` The provider's handlers ran only for the allowlisted route — never /secret, never /units/export  
✅ `09:44:13` The relay's refusals are audited (peer.call.denied: 2)  

## The shelf widened to e2e-pdir:write

✅ `09:44:13` Re-applied with e2e-pdir:write too  
✅ `09:44:13` POST /echo with a body: 200, echoed, under e2e-pdir:write  
✅ `09:44:13` e2e-pdir:read still answers (its edge kept across the re-apply)  

## The provider cannot go while the consumer depends on it

✅ `09:44:13` Unhosting the provider: 409, even with force  
✅ `09:44:13` …peer_dependents, naming e2e-pcons  
✅ `09:44:14` The provider disabled (an uninstall needs it)  
✅ `09:44:14` A disabled provider's edges are pending: a call is 403 not_granted  
✅ `09:44:14` …GET /api/peers shows the edge pending (provider_disabled)  
✅ `09:44:14` Uninstalling the provider: 409, even with force  
✅ `09:44:14` …peer_dependents  
✅ `09:44:14` Enabled again  
✅ `09:44:14` …and it answers again  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `52` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `52` |

ℹ️ `09:44:14` Cleaning up test resources...  
