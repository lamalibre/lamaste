# Lamaste E2E: 02 — Tunnel Traffic (Three-VM)

> Started at `2026-12-19 08:33:08 UTC`


## Pre-flight: verify onboarding is complete


## Create tunnel via API

✅ `08:33:08` Tunnel creation returned ok: true  
✅ `08:33:08` Tunnel has an ID  
✅ `08:33:08` Tunnel is owned by test-agent  
ℹ️ `08:33:08` Created tunnel ID: 56f51607-91e6-466e-854b-65a7ff3f58e4 (e2etraffic.test.lamaste.local)  

## Verify the owner's chisel config and grant

✅ `08:33:09` agent-config?agent=test-agent lists the tunnel  
✅ `08:33:09` Host chisel authfile grants test-agent ^R:127\.0\.0\.1:18080$  

## Configure agent VM for tunnel

✅ `08:33:09` Added tunnel.test.lamaste.local to agent /etc/hosts  
✅ `08:33:09` Added e2etraffic.test.lamaste.local to agent /etc/hosts  

## Start HTTP server on agent VM

✅ `08:33:11` HTTP server running on agent at port 18080  

## Refresh agent config to pick up new tunnel

ℹ️ `08:33:12` Waiting for Chisel tunnel to establish...  
✅ `08:33:12` Chisel tunnel established (port 18080 accessible on host)  

## Verify traffic through tunnel (direct, bypassing Authelia)

✅ `08:33:12` Direct tunnel traffic returns expected content  

## Verify the agent's chisel client: verified TLS, credential off argv

✅ `08:33:13` Chisel unit reads its credential from EnvironmentFile=  
✅ `08:33:13` Chisel unit connects to https://tunnel.test.lamaste.local:443  
✅ `08:33:13` Chisel unit carries no --auth argument  
✅ `08:33:13` Chisel unit does not skip TLS verification  
✅ `08:33:13` chisel.env is mode 600  
✅ `08:33:13` chisel.env holds AUTH=agent-test-agent:<password>  
✅ `08:33:13` Running chisel client argv has no password, --auth or --tls-skip-verify  

## Pinned chisel release on both ends; client argv shape

✅ `08:33:13` Agent chisel (/root/.lamalibre/lamaste/bin/chisel) reports version 1.12.0  
✅ `08:33:13` Server chisel (/usr/local/bin/chisel) reports version 1.12.0  
✅ `08:33:13` Chisel client argv is 'client --max-retry-interval 30s https://tunnel.test.lamaste.local:443 R:...'  
✅ `08:33:13` Chisel client argv carries the tunnel's reverse remote  

## Reset TOTP before authentication

✅ `08:33:14` TOTP reset returned otpauth URI  
✅ `08:33:14` Extracted TOTP secret from otpauth URI  

## Authenticate with Authelia (first factor)

✅ `08:33:32` Authelia first factor authentication succeeded  

## Second factor authentication (TOTP)

ℹ️ `08:33:33` Generated TOTP code: 788861  
✅ `08:33:53` Second factor authentication succeeded (TOTP accepted)  

## Verify traffic through nginx with Authelia (full path)

✅ `08:33:53` Full-path tunnel traffic (nginx + Authelia) returns expected content  

## Verify the request body limit at the tunnel vhost

✅ `08:33:53` 2 MB POST through the tunnel passes the body limit (above nginx's 1 MB default; HTTP 502)  
✅ `08:33:53` 11 MB POST through the tunnel rejected with 413 (limit 10 MB)  

## Public tunnel: spoofed identity headers never reach the app

✅ `08:33:56` Header-echo app running on agent at port 18090  
✅ `08:33:57` Public tunnel e2eheaders.test.lamaste.local created  
✅ `08:34:34` Public tunnel serves within 60 seconds with no lamaste-agent update  
✅ `08:34:34` App sees Host = e2eheaders.test.lamaste.local (not 127.0.0.1:18090)  
✅ `08:34:34` App sees X-Forwarded-Proto: https (the client's value is replaced)  
✅ `08:34:34` App sees X-Forwarded-For  
✅ `08:34:34` Client-supplied x-ssl-client-verify header does not reach the app  
✅ `08:34:34` Client-supplied x-ssl-client-dn header does not reach the app  
✅ `08:34:34` Client-supplied x-ssl-client-serial header does not reach the app  
✅ `08:34:34` Client-supplied remote-user header does not reach the app  
✅ `08:34:34` Client-supplied remote-groups header does not reach the app  
✅ `08:34:34` Client-supplied remote-name header does not reach the app  
✅ `08:34:34` Client-supplied remote-email header does not reach the app  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `41` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `41` |

ℹ️ `08:34:34` Cleaning up test resources...  
