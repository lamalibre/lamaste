# Lamaste E2E: 02 — Tunnel Traffic (Three-VM)

> Started at `2026-12-18 21:57:39 UTC`


## Pre-flight: verify onboarding is complete


## Create tunnel via API

✅ `21:57:40` Tunnel creation returned ok: true  
✅ `21:57:40` Tunnel has an ID  
✅ `21:57:40` Tunnel is owned by test-agent  
ℹ️ `21:57:40` Created tunnel ID: cc734117-7aa1-4c67-9ca8-51ceeec9f574 (e2etraffic.test.lamaste.local)  

## Verify the owner's chisel config and grant

✅ `21:57:40` agent-config?agent=test-agent lists the tunnel  
✅ `21:57:40` Host chisel authfile grants test-agent ^R:127\.0\.0\.1:18080$  

## Configure agent VM for tunnel

✅ `21:57:40` Added tunnel.test.lamaste.local to agent /etc/hosts  
✅ `21:57:40` Added e2etraffic.test.lamaste.local to agent /etc/hosts  

## Start HTTP server on agent VM

✅ `21:57:43` HTTP server running on agent at port 18080  

## Refresh agent config to pick up new tunnel

ℹ️ `21:57:43` Waiting for Chisel tunnel to establish...  
✅ `21:57:43` Chisel tunnel established (port 18080 accessible on host)  

## Verify traffic through tunnel (direct, bypassing Authelia)

✅ `21:57:43` Direct tunnel traffic returns expected content  

## Verify the agent's chisel client: verified TLS, credential off argv

✅ `21:57:44` Chisel unit reads its credential from EnvironmentFile=  
✅ `21:57:44` Chisel unit connects to https://tunnel.test.lamaste.local:443  
✅ `21:57:44` Chisel unit carries no --auth argument  
✅ `21:57:44` Chisel unit does not skip TLS verification  
✅ `21:57:44` chisel.env is mode 600  
✅ `21:57:44` chisel.env holds AUTH=agent-test-agent:<password>  
✅ `21:57:44` Running chisel client argv has no password, --auth or --tls-skip-verify  

## Pinned chisel release on both ends; client argv shape

✅ `21:57:44` Agent chisel (/root/.lamalibre/lamaste/bin/chisel) reports version 1.12.0  
✅ `21:57:44` Server chisel (/usr/local/bin/chisel) reports version 1.12.0  
✅ `21:57:44` Chisel client argv is 'client --max-retry-interval 30s https://tunnel.test.lamaste.local:443 R:...'  
✅ `21:57:44` Chisel client argv carries the tunnel's reverse remote  

## Reset TOTP before authentication

✅ `21:57:44` TOTP reset returned otpauth URI  
✅ `21:57:44` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `21:58:03` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `21:58:03` Generated TOTP code: 029556  
✅ `21:58:03` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with Authelia (full path)

✅ `21:58:03` Full-path tunnel traffic (nginx + Authelia) returns expected content  

## Verify the request body limit at the tunnel vhost

✅ `21:58:03` 2 MB POST through the tunnel passes the body limit (above nginx's 1 MB default; HTTP 502)  
✅ `21:58:04` 11 MB POST through the tunnel rejected with 413 (limit 10 MB)  

## Public tunnel: spoofed identity headers never reach the app

✅ `21:58:06` Header-echo app running on agent at port 18090  
✅ `21:58:07` Public tunnel e2eheaders.test.lamaste.local created  
✅ `21:58:16` Public tunnel serves within 60 seconds with no lamaste-agent update  
✅ `21:58:16` App sees Host = e2eheaders.test.lamaste.local (not 127.0.0.1:18090)  
✅ `21:58:16` App sees X-Forwarded-Proto: https (the client's value is replaced)  
✅ `21:58:16` App sees X-Forwarded-For  
✅ `21:58:16` Client-supplied x-ssl-client-verify header does not reach the app  
✅ `21:58:16` Client-supplied x-ssl-client-dn header does not reach the app  
✅ `21:58:16` Client-supplied x-ssl-client-serial header does not reach the app  
✅ `21:58:16` Client-supplied remote-user header does not reach the app  
✅ `21:58:16` Client-supplied remote-groups header does not reach the app  
✅ `21:58:16` Client-supplied remote-name header does not reach the app  
✅ `21:58:16` Client-supplied remote-email header does not reach the app  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `21:58:16` Cleaning up test resources...  
