# Lamaste E2E: 61 — The provider offline (Three-VM)

> Started at `2026-12-24 20:42:45 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `20:42:46` Onboarding is complete  
✅ `20:42:46` Agent test-agent is enrolled on the host  
✅ `20:42:46` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:42:46` The agent VM's lamaste-agent has the apphost command  
✅ `20:42:47` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `20:42:47` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `20:42:48` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `20:43:03` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `20:43:03` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:43:04` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:43:04.366Z"})  
✅ `20:43:04` …through its own OIDC client  
✅ `20:43:05` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:43:14` e2e-pdir installed and approved (its peers block in the digest)  
✅ `20:43:14` e2e-pcons installed and approved  
✅ `20:43:25` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `20:43:35` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `20:43:36` Both halves are identity-ready (their feeds at the head)  
✅ `20:43:36` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `20:43:36` The shelf grants e2e-pdir:read to e2e-pcons  
✅ `20:43:36` A call answers while the provider is up  
✅ `20:43:36` The consumer's events cursor rests on the provider's stream (its initial gap reconciled)  

## The provider's agent half stopped

✅ `20:44:00` The relay's health of e2e-pdir: down app  
✅ `20:44:00` …reason app: the tunnel answers, the half does not  
✅ `20:44:00` A call: 503 peer_unavailable, down_app  
✅ `20:44:00` …with Retry-After (10 s)  
✅ `20:44:00` …answered at once (0 s): nothing waited on the dead port  
✅ `20:44:20` Started again: up, and the call answers  

## The provider's agent unreachable (its chisel client stopped)

✅ `20:44:49` Down: down tunnel  
✅ `20:44:50` …reason tunnel: nothing answers on the relay's end  
✅ `20:44:50` A call: 503 peer_unavailable, down_tunnel  
✅ `20:45:10` The agent back: up, and the call answers  
✅ `20:45:13` Events published after the recovery are delivered  
✅ `20:45:14` …exactly the two, once each  
✅ `20:45:14` …from the cursor held across the outage: no gap but the initial one  
✅ `20:45:14` …on the same provider stream as before the outage  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `35` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `35` |

ℹ️ `20:45:14` Cleaning up test resources...  
