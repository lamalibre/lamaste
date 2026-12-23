# Lamaste E2E: 03 — Tunnel Toggle Traffic (Three-VM)

> Started at `2026-12-19 08:34:38 UTC`


## Pre-flight: verify onboarding is complete

✅ `08:34:39` Host chisel server is the pinned release 1.12.0  

## Start HTTP servers on the agent

✅ `08:34:42` HTTP server running on agent at port 18081  
✅ `08:34:42` HTTP server running on agent at port 18082  

## Create the first tunnel — it serves with no manual update

✅ `08:34:43` Tunnel creation returned ok: true  
✅ `08:34:43` Tunnel has an ID  
✅ `08:34:43` Tunnel is owned by test-agent  
ℹ️ `08:34:43` Created tunnel ID: 9e78fa40-2841-4f9a-8ee0-a3c947f90e6f  
✅ `08:34:43` New grant hot-reloaded: chisel server not restarted by the tunnel creation  
✅ `08:34:50` New tunnel serves within 60 seconds with no lamaste-agent update (sync timer)  
✅ `08:34:50` Traffic flows through the first tunnel  

## Create a second tunnel on the same agent

✅ `08:34:51` Second tunnel creation returned ok: true  
✅ `08:34:51` Second grant hot-reloaded: chisel server not restarted  
✅ `08:35:23` Second tunnel serves within 60 seconds with no lamaste-agent update  
✅ `08:35:23` First tunnel still serves alongside the second  
✅ `08:35:23` Agent chisel unit asks for the first tunnel's remote  
✅ `08:35:23` Agent chisel unit asks for the second tunnel's remote  

## Disable the first tunnel — the second keeps serving

✅ `08:35:24` Tunnel disable returned ok: true  
✅ `08:35:24` Tunnel shows as disabled in list  
✅ `08:35:24` Chisel grant removed while the tunnel is disabled  
✅ `08:35:24` Second tunnel's grant untouched  
✅ `08:35:24` Revoked grant restarts the chisel server  
✅ `08:35:59` Second tunnel serves again within 60 seconds of disabling the first (no update)  
✅ `08:35:59` Agent chisel unit dropped the disabled tunnel's remote  
✅ `08:35:59` Agent chisel unit still asks for the second tunnel's remote  
✅ `08:35:59` Tunnel content not accessible after disable (vhost removed)  
✅ `08:35:59` Nginx vhost symlink removed after disable  
✅ `08:36:11` Disabled tunnel's port stays closed  

## Re-enable the first tunnel

✅ `08:36:11` Tunnel re-enable returned ok: true  
✅ `08:36:11` Tunnel shows as enabled in list  
✅ `08:36:11` Chisel grant restored for the re-enabled tunnel  
✅ `08:36:11` Restored grant hot-reloaded: chisel server not restarted  
✅ `08:36:32` Re-enabled tunnel serves within 60 seconds with no lamaste-agent update  
✅ `08:36:32` Second tunnel serves alongside the re-enabled one  
✅ `08:36:32` Traffic flows through re-enabled tunnel  
✅ `08:36:32` Nginx vhost restored after re-enable (HTTP 302)  

## Reassign the first tunnel to another agent

✅ `08:36:35` Second agent cert created (e2e-other-1797669278)  
✅ `08:36:36` Tunnel reassigned to e2e-other-1797669278  
✅ `08:36:36` Chisel grant moved to the new owner  
✅ `08:36:36` Chisel grant removed from test-agent  
✅ `08:36:36` test-agent's agent-config no longer lists the tunnel  
✅ `08:36:37` Reassignment (a revocation for the previous owner) restarts the chisel server  
✅ `08:37:08` test-agent keeps serving its other tunnel after the reassignment  
✅ `08:37:09` test-agent's chisel unit dropped the reassigned tunnel's remote  
✅ `08:37:20` Reassigned tunnel's port stays closed (its new owner runs no client)  

## Hand the first tunnel back

✅ `08:37:21` Tunnel handed back to test-agent  
✅ `08:37:21` Chisel grant back with test-agent  
✅ `08:37:44` Handed-back tunnel serves within 60 seconds with no lamaste-agent update  
✅ `08:37:44` Traffic flows through the tunnel after it was handed back  

## Delete the second tunnel — the first keeps serving

✅ `08:37:45` Second tunnel deleted  
✅ `08:38:17` Agent chisel unit dropped the deleted tunnel's remote  
✅ `08:38:17` First tunnel serves after the second was deleted  
✅ `08:38:27` Deleted tunnel's port stays closed  

## A burst of revocations leaves chisel running

✅ `08:38:27` The chisel unit has no start rate limit  
✅ `08:38:34` Tunnel enabled after the burst  
ℹ️ `08:38:38` Chisel started 4 time(s) for twelve concurrent toggles  
✅ `08:38:38` Chisel is active after the burst  
✅ `08:38:38` Chisel is not in the failed state  
✅ `08:38:38` The tunnel serves again after the burst  

## A failed chisel is recovered by the panel

✅ `08:38:39` Chisel is forced into the failed state  
✅ `08:38:39` The failure is a start-limit hit  
✅ `08:38:52` The panel recovered chisel from the failed state within 75 seconds  
✅ `08:38:55` Administrators are notified of the recovery  
✅ `08:39:04` The tunnel serves again after the recovery  

## Reset TOTP before authentication

✅ `08:39:05` TOTP reset returned otpauth URI  
✅ `08:39:05` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `08:39:32` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `08:39:32` Generated TOTP code: 594347  
✅ `08:39:32` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with full 2FA (re-enabled tunnel)

✅ `08:39:32` Full-path tunnel traffic (nginx + Authelia 2FA) returns expected content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `66` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `66` |

ℹ️ `08:39:32` Cleaning up test resources...  
