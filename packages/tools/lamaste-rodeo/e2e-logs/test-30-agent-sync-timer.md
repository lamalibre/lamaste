# Lamaste E2E: 30 — Agent Sync Timer (Three-VM)

> Started at `2026-12-24 19:39:18 UTC`


## Pre-flight: onboarding complete, sync timer running

✅ `19:39:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `19:39:19` Fresh setup recorded chiselCredentialSealedAt  

## A tunnel assigned on the panel is carried by the timer

✅ `19:39:22` Tunnel e2esync30 created for test-agent  
✅ `19:39:53` Tunnel carried within 60 seconds with no lamaste-agent update  
✅ `19:39:53` sync-state.json records the tunnel client running  
✅ `19:39:53` sync-state.json records no error  
✅ `19:39:53` sync-state.json records 1 carried tunnel(s)  
✅ `19:39:53` sync.log records the change it applied  
✅ `19:39:53` sync.log records no failure  
✅ `19:39:54` lamaste-agent status reports the timer's last successful run  
✅ `19:39:54` lamaste-agent status reports the carried tunnel count  
✅ `19:39:54` Manual lamaste-agent sync exits 0  
✅ `19:39:54` Manual lamaste-agent sync reports the carried tunnels  
✅ `19:39:54` Manual sync with nothing to change did not restart the client  
✅ `19:39:55` Chisel client PID unchanged by a no-op sync  

## Agent daemon: stop is respected by the timer

✅ `19:39:58` Agent daemon is running on port 9393  
✅ `19:39:58` POST /api/stop on the agent daemon returns 200  
✅ `19:39:58` Stop is persisted in the agent config (tunnelsStopped: true)  
✅ `19:40:45` Tunnel client stayed stopped for 45 seconds of sync runs after agentd /stop  
✅ `19:40:46` sync-state.json records the tunnels stopped by the operator  
✅ `19:40:47` lamaste-agent status reports the tunnels stopped by the operator  
✅ `19:40:48` POST /api/start on the agent daemon returns 200  
✅ `19:40:48` Start converges the client back to running  
✅ `19:40:48` Start clears tunnelsStopped from the agent config  
✅ `19:40:48` Tunnel serves again after agentd /start  
✅ `19:40:48` Syncs never rotate a sealed credential  

## An upgraded agent rotates its chisel credential once

✅ `19:40:49` Agent config no longer marks the credential sealed (simulated upgrade)  
✅ `19:40:58` The next sync rotated the credential and sealed it (within 60 seconds)  
✅ `19:40:58` sync.log records exactly one credential rotation  
✅ `19:40:58` The panel issued a new credential (chiselCredentialIssuedAt changed)  
✅ `19:40:58` chisel.env now holds the rotated credential  
✅ `19:40:59` chisel.env is still mode 600  
✅ `19:40:59` Tunnel serves with the rotated credential  
✅ `19:41:35` The sync timer ran again after the rotation (lastRunAt advanced)  
✅ `19:41:35` No further rotation after the credential was sealed  

## After lamaste-agent update, the agent's calls take the TLS helper

✅ `19:41:36` The registry names a candidate lamaste-agent  
✅ `19:41:36` The agent runs the candidate (5.2.0)  
✅ `19:41:37` lamaste-agent update --label e2e-agent succeeded  
✅ `19:41:37` …without a warning about the TLS helper  
✅ `19:41:37` lamaste-agent tls-check: ok  
✅ `19:41:37` …the helper's verdict: verified  
✅ `19:41:37` …at the candidate's version (5.2.0)  
✅ `19:41:37` …for this machine (linux-arm64)  
✅ `19:41:37` …from its platform package in the global install  
✅ `19:41:37` …run from the private copy in the agent's state  
✅ `19:41:38` …whose bytes have the verified SHA-256  
✅ `19:41:38` …and the agent certificate's calls take it  
✅ `19:41:38` Tunnel still serves after the update  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `48` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `48` |

ℹ️ `19:41:38` Cleaning up test resources...  
