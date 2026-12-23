# Lamaste E2E: 28 — Agents Me Endpoints (Three-VM)

> Started at `2026-12-19 08:48:29 UTC`


## 1. Pre-flight — verify onboarding is complete

✅ `08:48:29` Onboarding status is COMPLETED  

## 2. Create agent cert with known capabilities + allowedSites

✅ `08:48:30` POST /certs/agent returned ok: true  
✅ `08:48:30` Response label matches agent label  
✅ `08:48:30` Response carries a p12Password  
✅ `08:48:30` Extracted PEM cert and key from .p12  

## 3. GET /agents/me/capabilities with agent cert

✅ `08:48:30` /me/capabilities returns role=agent for an agent cert  
✅ `08:48:30` /me/capabilities response contains tunnels:read  
✅ `08:48:30` /me/capabilities response contains sites:read  
✅ `08:48:30` /me/capabilities returns exactly 2 capabilities (the set admin provided)  
✅ `08:48:30` /me/capabilities allowedSites includes site-alpha  
✅ `08:48:30` /me/capabilities allowedSites includes site-beta  
✅ `08:48:30` /me/capabilities returns exactly 2 allowedSites (the set admin provided)  

## 4. GET /agents/me/chisel-credential with agent cert

✅ `08:48:31` /me/chisel-credential returns a non-empty user  
✅ `08:48:31` /me/chisel-credential returns a non-empty password  
✅ `08:48:31` /me/chisel-credential user references the agent label  

## 5. POST /agents/:label/chisel-credential/rotate (admin)

✅ `08:48:31` Rotate returned ok: true  
✅ `08:48:31` Rotate response label matches the agent  
✅ `08:48:31` Rotate response carries a non-empty new password  
✅ `08:48:31` Rotated chisel password differs from pre-rotation password  

## 6. Agent re-fetches /me/chisel-credential — sees rotated password

✅ `08:48:32` Agent's /me/chisel-credential returns the rotated password  
✅ `08:48:32` Post-rotate /me/chisel-credential differs from the pre-rotation value  

## 7. Credential issue time: /me/chisel-credential and agent-config

✅ `08:48:32` /me/chisel-credential returns createdAt  
✅ `08:48:32` Admin rotation's createdAt matches /me/chisel-credential  
✅ `08:48:32` agent-config reports chiselCredentialIssuedAt = the credential's createdAt  
✅ `08:48:32` agent-config never carries the chisel password  

## 8. Self-rotation is refused while the credential is fresh (429)

✅ `08:48:32` Agent self-rotation within 10 minutes of issue returns 429  
✅ `08:48:32` 429 response names when the current credential was issued  
✅ `08:48:32` Refused self-rotation left the credential unchanged  

## 9. Self-rotation of a credential older than 10 minutes

✅ `08:48:32` Credential backdated by 11 minutes in the panel's store  
✅ `08:48:34` Self-rotation returns a new password  
✅ `08:48:34` Self-rotation returns the agent's chisel user  
✅ `08:48:34` Self-rotation returns the new createdAt  
✅ `08:48:34` Self-rotated password differs from the previous one  
✅ `08:48:34` /me/chisel-credential returns the self-rotated password  
✅ `08:48:34` agent-config reports the new credential's issue time  
✅ `08:48:34` Chisel authfile holds the self-rotated password and not the replaced one  

## 10. An immediate second self-rotation is refused

✅ `08:48:34` Repeating the self-rotation right away returns 429  
✅ `08:48:34` Refused repeat left the self-rotated credential in place  
✅ `08:48:35` Agent cert cannot use the admin rotation route (403)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `08:48:35` Cleaning up test resources...  
