# Lamaste E2E: 29 — Service Logs WebSocket (Three-VM)

> Started at `2026-12-19 08:48:36 UTC`


## Initialize variables for cleanup safety


## Pre-flight: verify onboarding is complete

✅ `08:48:36` Onboarding is COMPLETED before running logs WS tests  

## Install WS helper script on host


## Happy path: stream logs for nginx

✅ `08:48:37` WebSocket upgrade succeeds for nginx (opened: true)  
✅ `08:48:37` nginx logs stream closes with code 1000 (normal)  
✅ `08:48:37` nginx logs stream delivered at least one message (count > 0)  
✅ `08:48:37` First nginx log message has 'timestamp' and 'message' fields  

## Other allowed services accept WS upgrade

✅ `08:48:37` WebSocket upgrade succeeds for authelia (opened: true)  
✅ `08:48:37` authelia logs stream closes with code 1000 (normal)  
✅ `08:48:37` WebSocket upgrade succeeds for chisel (opened: true)  
✅ `08:48:37` chisel logs stream closes with code 1000 (normal)  
✅ `08:48:37` WebSocket upgrade succeeds for lamalibre-lamaste-serverd (opened: true)  
✅ `08:48:37` lamalibre-lamaste-serverd logs stream closes with code 1000 (normal)  

## Error path: unknown service rejected

✅ `08:48:37` Unknown service name closes WebSocket with code 1008 (policy violation)  
✅ `08:48:37` Unknown service close reason is the expected 'Unknown service'  
✅ `08:48:37` No log messages are streamed for an unknown service name  

## Error path: path injection rejected

✅ `08:48:38` Path traversal attempt (..%2Fetc%2Fpasswd) closes WebSocket with code 1008  
✅ `08:48:38` Path traversal attempt is rejected with 'Unknown service' close reason (allowlist guard)  
✅ `08:48:38` No log messages are streamed for a path traversal attempt  
✅ `08:48:38` Service not in allowlist (lamalibre-lamaste-gatekeeper) is rejected with close code 1008  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `18` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `18` |

