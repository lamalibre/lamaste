# Lamaste E2E: 03 — Tunnel Toggle Traffic (Three-VM)

> Started at `2026-12-18 21:58:20 UTC`


## Pre-flight: verify onboarding is complete

✅ `21:58:20` Host chisel server is the pinned release 1.12.0  

## Start HTTP servers on the agent

✅ `21:58:23` HTTP server running on agent at port 18081  
✅ `21:58:23` HTTP server running on agent at port 18082  

## Create the first tunnel — it serves with no manual update

✅ `21:58:24` Tunnel creation returned ok: true  
✅ `21:58:24` Tunnel has an ID  
✅ `21:58:24` Tunnel is owned by test-agent  
ℹ️ `21:58:24` Created tunnel ID: 3f79f32c-b964-4a99-aae2-18a123295a52  
✅ `21:58:24` New grant hot-reloaded: chisel server not restarted by the tunnel creation  
✅ `21:58:31` New tunnel serves within 60 seconds with no lamaste-agent update (sync timer)  
✅ `21:58:31` Traffic flows through the first tunnel  

## Create a second tunnel on the same agent

✅ `21:58:32` Second tunnel creation returned ok: true  
✅ `21:58:32` Second grant hot-reloaded: chisel server not restarted  
✅ `21:59:05` Second tunnel serves within 60 seconds with no lamaste-agent update  
✅ `21:59:06` First tunnel still serves alongside the second  
✅ `21:59:06` Agent chisel unit asks for the first tunnel's remote  
✅ `21:59:06` Agent chisel unit asks for the second tunnel's remote  

## Disable the first tunnel — the second keeps serving

✅ `21:59:07` Tunnel disable returned ok: true  
✅ `21:59:07` Tunnel shows as disabled in list  
✅ `21:59:07` Chisel grant removed while the tunnel is disabled  
✅ `21:59:07` Second tunnel's grant untouched  
✅ `21:59:07` Revoked grant restarts the chisel server  
✅ `21:59:41` Second tunnel serves again within 60 seconds of disabling the first (no update)  
✅ `21:59:41` Agent chisel unit dropped the disabled tunnel's remote  
✅ `21:59:41` Agent chisel unit still asks for the second tunnel's remote  
✅ `21:59:41` Tunnel content not accessible after disable (vhost removed)  
✅ `21:59:41` Nginx vhost symlink removed after disable  
✅ `21:59:52` Disabled tunnel's port stays closed  

## Re-enable the first tunnel

✅ `21:59:53` Tunnel re-enable returned ok: true  
✅ `21:59:53` Tunnel shows as enabled in list  
✅ `21:59:53` Chisel grant restored for the re-enabled tunnel  
✅ `21:59:53` Restored grant hot-reloaded: chisel server not restarted  
✅ `22:00:16` Re-enabled tunnel serves within 60 seconds with no lamaste-agent update  
✅ `22:00:16` Second tunnel serves alongside the re-enabled one  
✅ `22:00:16` Traffic flows through re-enabled tunnel  
✅ `22:00:16` Nginx vhost restored after re-enable (HTTP 302)  

## Reassign the first tunnel to another agent

✅ `22:00:17` Second agent cert created (e2e-other-1797631100)  
✅ `22:00:17` Tunnel reassigned to e2e-other-1797631100  
✅ `22:00:17` Chisel grant moved to the new owner  
✅ `22:00:18` Chisel grant removed from test-agent  
✅ `22:00:18` test-agent's agent-config no longer lists the tunnel  
✅ `22:00:18` Reassignment (a revocation for the previous owner) restarts the chisel server  
✅ `22:00:50` test-agent keeps serving its other tunnel after the reassignment  
✅ `22:00:50` test-agent's chisel unit dropped the reassigned tunnel's remote  
✅ `22:01:01` Reassigned tunnel's port stays closed (its new owner runs no client)  

## Hand the first tunnel back

✅ `22:01:02` Tunnel handed back to test-agent  
✅ `22:01:02` Chisel grant back with test-agent  
✅ `22:01:25` Handed-back tunnel serves within 60 seconds with no lamaste-agent update  
✅ `22:01:25` Traffic flows through the tunnel after it was handed back  

## Delete the second tunnel — the first keeps serving

✅ `22:01:26` Second tunnel deleted  
✅ `22:02:00` Agent chisel unit dropped the deleted tunnel's remote  
✅ `22:02:00` First tunnel serves after the second was deleted  
✅ `22:02:11` Deleted tunnel's port stays closed  

## A burst of revocations leaves chisel running

✅ `22:02:11` The chisel unit has no start rate limit  
✅ `22:02:16` Tunnel enabled after the burst  
ℹ️ `22:02:20` Chisel started 3 time(s) for twelve concurrent toggles  
✅ `22:02:20` Chisel is active after the burst  
✅ `22:02:20` Chisel is not in the failed state  
✅ `22:02:20` The tunnel serves again after the burst  

## A failed chisel is recovered by the panel

✅ `22:02:20` Chisel is forced into the failed state  
✅ `22:02:21` The failure is a start-limit hit  
✅ `22:02:50` The panel recovered chisel from the failed state within 75 seconds  
✅ `22:02:53` Administrators are notified of the recovery  
✅ `22:03:15` The tunnel serves again after the recovery  

## Reset TOTP before authentication

✅ `22:03:16` TOTP reset returned otpauth URI  
✅ `22:03:16` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `22:03:32` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `22:03:32` Generated TOTP code: 445104  
✅ `22:03:32` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with full 2FA (re-enabled tunnel)

✅ `22:03:32` Full-path tunnel traffic (nginx + Authelia 2FA) returns expected content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `66` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `66` |

ℹ️ `22:03:33` Cleaning up test resources...  
