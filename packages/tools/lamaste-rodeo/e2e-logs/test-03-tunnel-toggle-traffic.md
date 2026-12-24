# Lamaste E2E: 03 — Tunnel Toggle Traffic (Three-VM)

> Started at `2026-12-24 19:25:52 UTC`


## Pre-flight: verify onboarding is complete

✅ `19:25:53` Host chisel server is the pinned release 1.12.0  

## Start HTTP servers on the agent

✅ `19:25:55` HTTP server running on agent at port 18081  
✅ `19:25:56` HTTP server running on agent at port 18082  

## Create the first tunnel — it serves with no manual update

✅ `19:25:56` Tunnel creation returned ok: true  
✅ `19:25:56` Tunnel has an ID  
✅ `19:25:56` Tunnel is owned by test-agent  
ℹ️ `19:25:56` Created tunnel ID: 725cf978-ee17-430e-a8ef-7c3a0401c8d3  
✅ `19:25:57` New grant hot-reloaded: chisel server not restarted by the tunnel creation  
✅ `19:26:03` New tunnel serves within 60 seconds with no lamaste-agent update (sync timer)  
✅ `19:26:03` Traffic flows through the first tunnel  

## Create a second tunnel on the same agent

✅ `19:26:04` Second tunnel creation returned ok: true  
✅ `19:26:04` Second grant hot-reloaded: chisel server not restarted  
✅ `19:26:40` Second tunnel serves within 60 seconds with no lamaste-agent update  
✅ `19:26:40` First tunnel still serves alongside the second  
✅ `19:26:40` Agent chisel unit asks for the first tunnel's remote  
✅ `19:26:40` Agent chisel unit asks for the second tunnel's remote  

## Disable the first tunnel — the second keeps serving

✅ `19:26:41` Tunnel disable returned ok: true  
✅ `19:26:41` Tunnel shows as disabled in list  
✅ `19:26:41` Chisel grant removed while the tunnel is disabled  
✅ `19:26:41` Second tunnel's grant untouched  
✅ `19:26:42` Revoked grant restarts the chisel server  
✅ `19:27:13` Second tunnel serves again within 60 seconds of disabling the first (no update)  
✅ `19:27:13` Agent chisel unit dropped the disabled tunnel's remote  
✅ `19:27:13` Agent chisel unit still asks for the second tunnel's remote  
✅ `19:27:13` Tunnel content not accessible after disable (vhost removed)  
✅ `19:27:14` Nginx vhost symlink removed after disable  
✅ `19:27:25` Disabled tunnel's port stays closed  

## Re-enable the first tunnel

✅ `19:27:25` Tunnel re-enable returned ok: true  
✅ `19:27:25` Tunnel shows as enabled in list  
✅ `19:27:25` Chisel grant restored for the re-enabled tunnel  
✅ `19:27:25` Restored grant hot-reloaded: chisel server not restarted  
✅ `19:27:48` Re-enabled tunnel serves within 60 seconds with no lamaste-agent update  
✅ `19:27:48` Second tunnel serves alongside the re-enabled one  
✅ `19:27:48` Traffic flows through re-enabled tunnel  
✅ `19:27:49` Nginx vhost restored after re-enable (HTTP 302)  

## Reassign the first tunnel to another agent

✅ `19:27:50` Second agent cert created (e2e-other-1798140352)  
✅ `19:27:51` Tunnel reassigned to e2e-other-1798140352  
✅ `19:27:51` Chisel grant moved to the new owner  
✅ `19:27:51` Chisel grant removed from test-agent  
✅ `19:27:51` test-agent's agent-config no longer lists the tunnel  
✅ `19:27:51` Reassignment (a revocation for the previous owner) restarts the chisel server  
✅ `19:28:24` test-agent keeps serving its other tunnel after the reassignment  
✅ `19:28:25` test-agent's chisel unit dropped the reassigned tunnel's remote  
✅ `19:28:36` Reassigned tunnel's port stays closed (its new owner runs no client)  

## Hand the first tunnel back

✅ `19:28:36` Tunnel handed back to test-agent  
✅ `19:28:37` Chisel grant back with test-agent  
✅ `19:28:59` Handed-back tunnel serves within 60 seconds with no lamaste-agent update  
✅ `19:29:00` Traffic flows through the tunnel after it was handed back  

## Delete the second tunnel — the first keeps serving

✅ `19:29:00` Second tunnel deleted  
✅ `19:29:34` Agent chisel unit dropped the deleted tunnel's remote  
✅ `19:29:34` First tunnel serves after the second was deleted  
✅ `19:29:45` Deleted tunnel's port stays closed  

## A burst of revocations leaves chisel running

✅ `19:29:46` The chisel unit has no start rate limit  
✅ `19:29:51` Tunnel enabled after the burst  
ℹ️ `19:29:54` Chisel started 3 time(s) for twelve concurrent toggles  
✅ `19:29:54` Chisel is active after the burst  
✅ `19:29:55` Chisel is not in the failed state  
✅ `19:29:55` The tunnel serves again after the burst  

## A failed chisel is recovered by the panel

✅ `19:29:55` Chisel is forced into the failed state  
✅ `19:29:55` The failure is a start-limit hit  
✅ `19:30:09` The panel recovered chisel from the failed state within 75 seconds  
✅ `19:30:11` Administrators are notified of the recovery  
✅ `19:30:20` The tunnel serves again after the recovery  

## Reset TOTP before authentication

✅ `19:30:21` TOTP reset returned otpauth URI  
✅ `19:30:21` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `19:30:32` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `19:30:32` Generated TOTP code: 997457  
✅ `19:30:32` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with full 2FA (re-enabled tunnel)

✅ `19:30:32` Full-path tunnel traffic (nginx + Authelia 2FA) returns expected content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `66` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `66` |

ℹ️ `19:30:32` Cleaning up test resources...  
