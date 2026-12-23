# Lamaste E2E: 30 — Agent Sync Timer (Three-VM)

> Started at `2026-12-19 08:48:38 UTC`


## Pre-flight: onboarding complete, sync timer running

✅ `08:48:38` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active  
✅ `08:48:38` Fresh setup recorded chiselCredentialSealedAt  

## A tunnel assigned on the panel is carried by the timer

✅ `08:48:42` Tunnel e2esync30 created for test-agent  
✅ `08:49:02` Tunnel carried within 60 seconds with no lamaste-agent update  
✅ `08:49:02` sync-state.json records the tunnel client running  
✅ `08:49:02` sync-state.json records no error  
✅ `08:49:02` sync-state.json records 1 carried tunnel(s)  
✅ `08:49:03` sync.log records the change it applied  
✅ `08:49:03` sync.log records no failure  
✅ `08:49:03` lamaste-agent status reports the timer's last successful run  
✅ `08:49:03` lamaste-agent status reports the carried tunnel count  
✅ `08:49:04` Manual lamaste-agent sync exits 0  
✅ `08:49:04` Manual lamaste-agent sync reports the carried tunnels  
✅ `08:49:04` Manual sync with nothing to change did not restart the client  
✅ `08:49:04` Chisel client PID unchanged by a no-op sync  

## Agent daemon: stop is respected by the timer

✅ `08:49:07` Agent daemon is running on port 9393  
✅ `08:49:07` POST /api/stop on the agent daemon returns 200  
✅ `08:49:07` Stop is persisted in the agent config (tunnelsStopped: true)  
✅ `08:49:52` Tunnel client stayed stopped for 45 seconds of sync runs after agentd /stop  
✅ `08:49:52` sync-state.json records the tunnels stopped by the operator  
✅ `08:49:52` lamaste-agent status reports the tunnels stopped by the operator  
✅ `08:49:53` POST /api/start on the agent daemon returns 200  
✅ `08:49:53` Start converges the client back to running  
✅ `08:49:53` Start clears tunnelsStopped from the agent config  
✅ `08:49:53` Tunnel serves again after agentd /start  
✅ `08:49:53` Syncs never rotate a sealed credential  

## An upgraded agent rotates its chisel credential once

✅ `08:49:54` Agent config no longer marks the credential sealed (simulated upgrade)  
✅ `08:50:03` The next sync rotated the credential and sealed it (within 60 seconds)  
✅ `08:50:03` sync.log records exactly one credential rotation  
✅ `08:50:04` The panel issued a new credential (chiselCredentialIssuedAt changed)  
✅ `08:50:04` chisel.env now holds the rotated credential  
✅ `08:50:04` chisel.env is still mode 600  
✅ `08:50:04` Tunnel serves with the rotated credential  
✅ `08:50:38` The sync timer ran again after the rotation (lastRunAt advanced)  
✅ `08:50:38` No further rotation after the credential was sealed  

## After lamaste-agent update, the agent's calls take the TLS helper

✅ `08:50:39` The registry names a candidate lamaste-agent  
✅ `08:50:39` The agent runs the candidate (5.1.0)  
✅ `08:50:40` lamaste-agent update --label e2e-agent succeeded  
✅ `08:50:40` …without a warning about the TLS helper  
✅ `08:50:41` lamaste-agent tls-check: ok  
✅ `08:50:41` …the helper's verdict: verified  
✅ `08:50:41` …at the candidate's version (5.1.0)  
✅ `08:50:41` …for this machine (linux-arm64)  
✅ `08:50:41` …from its platform package in the global install  
✅ `08:50:41` …run from the private copy in the agent's state  
✅ `08:50:41` …whose bytes have the verified SHA-256  
✅ `08:50:41` …and the agent certificate's calls take it  
✅ `08:50:41` Tunnel still serves after the update  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `48` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `48` |

ℹ️ `08:50:41` Cleaning up test resources...  
