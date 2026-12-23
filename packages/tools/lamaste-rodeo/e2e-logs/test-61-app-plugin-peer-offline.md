# Lamaste E2E: 61 — The provider offline (Three-VM)

> Started at `2026-12-19 09:52:44 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `09:52:44` Onboarding is complete  
✅ `09:52:44` Agent test-agent is enrolled on the host  
✅ `09:52:45` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:52:45` The agent VM's lamaste-agent has the apphost command  
✅ `09:52:46` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `09:52:46` The second agent peer-agent2 (visitor VM) is enrolled and syncing  
✅ `09:52:47` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `09:53:02` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `09:53:02` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:53:04` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:53:04.018Z"})  
✅ `09:53:04` …through its own OIDC client  
✅ `09:53:05` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:53:14` e2e-pdir installed and approved (its peers block in the digest)  
✅ `09:53:14` e2e-pcons installed and approved  
✅ `09:53:25` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `09:53:35` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `09:53:36` Both halves are identity-ready (their feeds at the head)  
✅ `09:53:36` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `09:53:36` The shelf grants e2e-pdir:read to e2e-pcons  
✅ `09:53:36` A call answers while the provider is up  
✅ `09:53:37` The consumer's events cursor rests on the provider's stream (its initial gap reconciled)  

## The provider's agent half stopped

✅ `09:54:07` The relay's health of e2e-pdir: down app  
✅ `09:54:07` …reason app: the tunnel answers, the half does not  
✅ `09:54:07` A call: 503 peer_unavailable, down_app  
✅ `09:54:07` …with Retry-After (10 s)  
✅ `09:54:07` …answered at once (0 s): nothing waited on the dead port  
✅ `09:54:27` Started again: up, and the call answers  

## The provider's agent unreachable (its chisel client stopped)

✅ `09:54:58` Down: down tunnel  
✅ `09:54:58` …reason tunnel: nothing answers on the relay's end  
✅ `09:54:58` A call: 503 peer_unavailable, down_tunnel  
✅ `09:55:18` The agent back: up, and the call answers  
✅ `09:55:19` Events published after the recovery are delivered  
✅ `09:55:19` …exactly the two, once each  
✅ `09:55:19` …from the cursor held across the outage: no gap but the initial one  
✅ `09:55:19` …on the same provider stream as before the outage  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `35` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `35` |

ℹ️ `09:55:19` Cleaning up test resources...  
