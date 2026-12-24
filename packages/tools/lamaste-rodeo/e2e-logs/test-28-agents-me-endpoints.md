# Lamaste E2E: 28 — Agents Me Endpoints (Three-VM)

> Started at `2026-12-24 19:39:06 UTC`


## 1. Pre-flight — verify onboarding is complete

✅ `19:39:06` Onboarding status is COMPLETED  

## 2. Create agent cert with known capabilities + allowedSites

✅ `19:39:07` POST /certs/agent returned ok: true  
✅ `19:39:07` Response label matches agent label  
✅ `19:39:07` Response carries a p12Password  
✅ `19:39:07` Extracted PEM cert and key from .p12  

## 3. GET /agents/me/capabilities with agent cert

✅ `19:39:08` /me/capabilities returns role=agent for an agent cert  
✅ `19:39:08` /me/capabilities response contains tunnels:read  
✅ `19:39:08` /me/capabilities response contains sites:read  
✅ `19:39:08` /me/capabilities returns exactly 2 capabilities (the set admin provided)  
✅ `19:39:08` /me/capabilities allowedSites includes site-alpha  
✅ `19:39:08` /me/capabilities allowedSites includes site-beta  
✅ `19:39:08` /me/capabilities returns exactly 2 allowedSites (the set admin provided)  

## 4. GET /agents/me/chisel-credential with agent cert

✅ `19:39:08` /me/chisel-credential returns a non-empty user  
✅ `19:39:08` /me/chisel-credential returns a non-empty password  
✅ `19:39:08` /me/chisel-credential user references the agent label  

## 5. POST /agents/:label/chisel-credential/rotate (admin)

✅ `19:39:08` Rotate returned ok: true  
✅ `19:39:08` Rotate response label matches the agent  
✅ `19:39:08` Rotate response carries a non-empty new password  
✅ `19:39:08` Rotated chisel password differs from pre-rotation password  

## 6. Agent re-fetches /me/chisel-credential — sees rotated password

✅ `19:39:09` Agent's /me/chisel-credential returns the rotated password  
✅ `19:39:09` Post-rotate /me/chisel-credential differs from the pre-rotation value  

## 7. Credential issue time: /me/chisel-credential and agent-config

✅ `19:39:09` /me/chisel-credential returns createdAt  
✅ `19:39:09` Admin rotation's createdAt matches /me/chisel-credential  
✅ `19:39:09` agent-config reports chiselCredentialIssuedAt = the credential's createdAt  
✅ `19:39:09` agent-config never carries the chisel password  

## 8. Self-rotation is refused while the credential is fresh (429)

✅ `19:39:09` Agent self-rotation within 10 minutes of issue returns 429  
✅ `19:39:09` 429 response names when the current credential was issued  
✅ `19:39:09` Refused self-rotation left the credential unchanged  

## 9. Self-rotation of a credential older than 10 minutes

✅ `19:39:12` Credential backdated by 11 minutes in the panel's store  
✅ `19:39:15` Self-rotation returns a new password  
✅ `19:39:15` Self-rotation returns the agent's chisel user  
✅ `19:39:15` Self-rotation returns the new createdAt  
✅ `19:39:15` Self-rotated password differs from the previous one  
✅ `19:39:15` /me/chisel-credential returns the self-rotated password  
✅ `19:39:15` agent-config reports the new credential's issue time  
✅ `19:39:15` Chisel authfile holds the self-rotated password and not the replaced one  

## 10. An immediate second self-rotation is refused

✅ `19:39:15` Repeating the self-rotation right away returns 429  
✅ `19:39:15` Refused repeat left the self-rotated credential in place  
✅ `19:39:16` Agent cert cannot use the admin rotation route (403)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `19:39:16` Cleaning up test resources...  
