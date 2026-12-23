# Lamaste E2E: 26 — Cert Upgrade Paths (Three-VM)

> Started at `2026-12-19 08:48:04 UTC`


## Pre-flight: verify onboarding is complete

✅ `08:48:04` Onboarding must be COMPLETED for cert upgrade path tests  

## Clear any stale test state from previous runs


## Create fixture site for allowed-sites scoping

✅ `08:48:06` Fixture site created (ok: true)  

## Create agent cert (p12) with tunnels:read

✅ `08:48:07` Agent cert creation returned ok: true  

## Agent upgrade-cert: generate new CSR, post with agent cert, assert new cert issued

✅ `08:48:09` upgrade-cert returned ok: true  
✅ `08:48:09` upgrade-cert returns a new certificate serial  
✅ `08:48:09` upgrade-cert issues a cert with a different serial than the old one  
✅ `08:48:09` upgrade-cert response contains a signed certificate PEM  
✅ `08:48:09` After upgrade-cert, agent registry shows enrollmentMethod=hardware-bound  
✅ `08:48:09` Old agent cert has been revoked during upgrade (revoked_certs grew)  

## enroll-delegated: validate role guards

✅ `08:48:09` enroll-delegated rejects admin cert with 403 (route requires agent role)  
✅ `08:48:09` New cert PEM successfully written to host  
✅ `08:48:10` enroll-delegated returns 4xx for agent without ticket scope/instance  
ℹ️ `08:48:10` enroll-delegated with agent cert (no ticket instance) returned HTTP 403  

## PATCH /certs/agent/:label/allowed-sites

✅ `08:48:10` PATCH allowed-sites=[] returned ok: true  
✅ `08:48:10` PATCH allowed-sites response echoes agent label  
✅ `08:48:10` PATCH allowed-sites=[cert-upgrade-site] returned ok: true  
✅ `08:48:10` PATCH allowed-sites response lists the fixture site  
✅ `08:48:10` allowedSites persists to agent registry after PATCH  
✅ `08:48:10` PATCH allowed-sites rejects uppercase site names with 400 (Zod regex validation)  
✅ `08:48:10` PATCH allowed-sites on unknown label returns 404  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `19` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `19` |

ℹ️ `08:48:10` Cleaning up test resources...  
