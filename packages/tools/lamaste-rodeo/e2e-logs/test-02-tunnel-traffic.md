# Lamaste E2E: 02 — Tunnel Traffic (Three-VM)

> Started at `2026-12-24 19:25:01 UTC`


## Pre-flight: verify onboarding is complete


## Create tunnel via API

✅ `19:25:02` Tunnel creation returned ok: true  
✅ `19:25:02` Tunnel has an ID  
✅ `19:25:02` Tunnel is owned by test-agent  
ℹ️ `19:25:02` Created tunnel ID: 347e3f88-2c12-43fa-998d-1431e226ae50 (e2etraffic.test.lamaste.local)  

## Verify the owner's chisel config and grant

✅ `19:25:02` agent-config?agent=test-agent lists the tunnel  
✅ `19:25:02` Host chisel authfile grants test-agent ^R:127\.0\.0\.1:18080$  

## Configure agent VM for tunnel

✅ `19:25:02` Added tunnel.test.lamaste.local to agent /etc/hosts  
✅ `19:25:02` Added e2etraffic.test.lamaste.local to agent /etc/hosts  

## Start HTTP server on agent VM

✅ `19:25:04` HTTP server running on agent at port 18080  

## Refresh agent config to pick up new tunnel

ℹ️ `19:25:05` Waiting for Chisel tunnel to establish...  
✅ `19:25:05` Chisel tunnel established (port 18080 accessible on host)  

## Verify traffic through tunnel (direct, bypassing Authelia)

✅ `19:25:05` Direct tunnel traffic returns expected content  

## Verify the agent's chisel client: verified TLS, credential off argv

✅ `19:25:06` Chisel unit reads its credential from EnvironmentFile=  
✅ `19:25:06` Chisel unit connects to https://tunnel.test.lamaste.local:443  
✅ `19:25:06` Chisel unit carries no --auth argument  
✅ `19:25:06` Chisel unit does not skip TLS verification  
✅ `19:25:06` chisel.env is mode 600  
✅ `19:25:06` chisel.env holds AUTH=agent-test-agent:<password>  
✅ `19:25:06` Running chisel client argv has no password, --auth or --tls-skip-verify  

## Pinned chisel release on both ends; client argv shape

✅ `19:25:06` Agent chisel (/root/.lamalibre/lamaste/bin/chisel) reports version 1.12.0  
✅ `19:25:06` Server chisel (/usr/local/bin/chisel) reports version 1.12.0  
✅ `19:25:06` Chisel client argv is 'client --max-retry-interval 30s https://tunnel.test.lamaste.local:443 R:...'  
✅ `19:25:06` Chisel client argv carries the tunnel's reverse remote  

## Reset TOTP before authentication

✅ `19:25:06` TOTP reset returned otpauth URI  
✅ `19:25:06` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `19:25:33` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `19:25:33` Generated TOTP code: 053627  
✅ `19:25:33` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with Authelia (full path)

✅ `19:25:33` Full-path tunnel traffic (nginx + Authelia) returns expected content  

## Verify the request body limit at the tunnel vhost

✅ `19:25:34` 2 MB POST through the tunnel passes the body limit (above nginx's 1 MB default; HTTP 501)  
✅ `19:25:34` 11 MB POST through the tunnel rejected with 413 (limit 10 MB)  

## Public tunnel: spoofed identity headers never reach the app

✅ `19:25:36` Header-echo app running on agent at port 18090  
✅ `19:25:37` Public tunnel e2eheaders.test.lamaste.local created  
✅ `19:25:48` Public tunnel serves within 60 seconds with no lamaste-agent update  
✅ `19:25:48` App sees Host = e2eheaders.test.lamaste.local (not 127.0.0.1:18090)  
✅ `19:25:48` App sees X-Forwarded-Proto: https (the client's value is replaced)  
✅ `19:25:48` App sees X-Forwarded-For  
✅ `19:25:48` Client-supplied x-ssl-client-verify header does not reach the app  
✅ `19:25:48` Client-supplied x-ssl-client-dn header does not reach the app  
✅ `19:25:48` Client-supplied x-ssl-client-serial header does not reach the app  
✅ `19:25:48` Client-supplied remote-user header does not reach the app  
✅ `19:25:48` Client-supplied remote-groups header does not reach the app  
✅ `19:25:48` Client-supplied remote-name header does not reach the app  
✅ `19:25:48` Client-supplied remote-email header does not reach the app  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `19:25:48` Cleaning up test resources...  
