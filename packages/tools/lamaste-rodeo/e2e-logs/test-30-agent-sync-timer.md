# Lamaste E2E: 30 — Agent Sync Timer (Three-VM)

> Started at `2026-12-18 22:12:36 UTC`


## Pre-flight: onboarding complete, sync timer running

✅ `22:12:37` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `22:12:37` Fresh setup recorded chiselCredentialSealedAt  

## A tunnel assigned on the panel is carried by the timer

✅ `22:12:40` Tunnel e2esync30 created for test-agent  
✅ `22:13:01` Tunnel carried within 60 seconds with no lamaste-agent update  
✅ `22:13:01` sync-state.json records the tunnel client running  
✅ `22:13:01` sync-state.json records no error  
✅ `22:13:01` sync-state.json records 1 carried tunnel(s)  
✅ `22:13:01` sync.log records the change it applied  
✅ `22:13:01` sync.log records no failure  
✅ `22:13:01` lamaste-agent status reports the timer's last successful run  
✅ `22:13:01` lamaste-agent status reports the carried tunnel count  
✅ `22:13:01` Manual lamaste-agent sync exits 0  
✅ `22:13:01` Manual lamaste-agent sync reports the carried tunnels  
✅ `22:13:01` Manual sync with nothing to change did not restart the client  
✅ `22:13:02` Chisel client PID unchanged by a no-op sync  

## Agent daemon: stop is respected by the timer

✅ `22:13:05` Agent daemon is running on port 9393  
✅ `22:13:05` POST /api/stop on the agent daemon returns 200  
✅ `22:13:05` Stop is persisted in the agent config (tunnelsStopped: true)  
✅ `22:13:52` Tunnel client stayed stopped for 45 seconds of sync runs after agentd /stop  
✅ `22:13:52` sync-state.json records the tunnels stopped by the operator  
✅ `22:13:53` lamaste-agent status reports the tunnels stopped by the operator  
✅ `22:13:53` POST /api/start on the agent daemon returns 200  
✅ `22:13:53` Start converges the client back to running  
✅ `22:13:53` Start clears tunnelsStopped from the agent config  
✅ `22:13:53` Tunnel serves again after agentd /start  
✅ `22:13:53` Syncs never rotate a sealed credential  

## An upgraded agent rotates its chisel credential once

✅ `22:13:54` Agent config no longer marks the credential sealed (simulated upgrade)  
✅ `22:14:05` The next sync rotated the credential and sealed it (within 60 seconds)  
✅ `22:14:06` sync.log records exactly one credential rotation  
✅ `22:14:06` The panel issued a new credential (chiselCredentialIssuedAt changed)  
✅ `22:14:06` chisel.env now holds the rotated credential  
✅ `22:14:06` chisel.env is still mode 600  
✅ `22:14:06` Tunnel serves with the rotated credential  
✅ `22:14:40` The sync timer ran again after the rotation (lastRunAt advanced)  
✅ `22:14:41` No further rotation after the credential was sealed  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `35` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `35` |

ℹ️ `22:14:41` Cleaning up test resources...  
