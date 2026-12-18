# Lamaste E2E: 61 — The provider offline (Three-VM)

> Started at `2026-12-18 23:14:30 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `23:14:30` Onboarding is complete  
✅ `23:14:30` Agent test-agent is enrolled on the host  
✅ `23:14:31` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:14:31` The agent VM's lamaste-agent has the apphost command  
✅ `23:14:31` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `23:14:32` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `23:14:32` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `23:14:47` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `23:14:47` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:14:48` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:14:48.672Z"})  
✅ `23:14:48` …through its own OIDC client  
✅ `23:14:49` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:14:58` e2e-pdir installed and approved (its peers block in the digest)  
✅ `23:14:58` e2e-pcons installed and approved  
✅ `23:15:09` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `23:15:19` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `23:15:20` Both halves are identity-ready (their feeds at the head)  
✅ `23:15:20` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `23:15:20` The shelf grants e2e-pdir:read to e2e-pcons  
✅ `23:15:20` A call answers while the provider is up  
✅ `23:15:20` The consumer's events cursor rests on the provider's stream (its initial gap reconciled)  

## The provider's agent half stopped

✅ `23:15:50` The relay's health of e2e-pdir: down app  
✅ `23:15:50` …reason app: the tunnel answers, the half does not  
✅ `23:15:50` A call: 503 peer_unavailable, down_app  
✅ `23:15:50` …with Retry-After (10 s)  
✅ `23:15:50` …answered at once (0 s): nothing waited on the dead port  
✅ `23:16:10` Started again: up, and the call answers  

## The provider's agent unreachable (its chisel client stopped)

✅ `23:16:40` Down: down tunnel  
✅ `23:16:40` …reason tunnel: nothing answers on the relay's end  
✅ `23:16:40` A call: 503 peer_unavailable, down_tunnel  
✅ `23:16:57` The agent back: up, and the call answers  
✅ `23:17:04` Events published after the recovery are delivered  
✅ `23:17:05` …exactly the two, once each  
✅ `23:17:05` …from the cursor held across the outage: no gap but the initial one  
✅ `23:17:05` …on the same provider stream as before the outage  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `35` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `35` |

ℹ️ `23:17:05` Cleaning up test resources...  
