# Lamaste E2E: 28 — Agents Me Endpoints (Three-VM)

> Started at `2026-12-18 22:12:27 UTC`


## 1. Pre-flight — verify onboarding is complete

✅ `22:12:28` Onboarding status is COMPLETED  

## 2. Create agent cert with known capabilities + allowedSites

✅ `22:12:29` POST /certs/agent returned ok: true  
✅ `22:12:29` Response label matches agent label  
✅ `22:12:29` Response carries a p12Password  
✅ `22:12:30` Extracted PEM cert and key from .p12  

## 3. GET /agents/me/capabilities with agent cert

✅ `22:12:30` /me/capabilities returns role=agent for an agent cert  
✅ `22:12:30` /me/capabilities response contains tunnels:read  
✅ `22:12:30` /me/capabilities response contains sites:read  
✅ `22:12:30` /me/capabilities returns exactly 2 capabilities (the set admin provided)  
✅ `22:12:30` /me/capabilities allowedSites includes site-alpha  
✅ `22:12:30` /me/capabilities allowedSites includes site-beta  
✅ `22:12:30` /me/capabilities returns exactly 2 allowedSites (the set admin provided)  

## 4. GET /agents/me/chisel-credential with agent cert

✅ `22:12:30` /me/chisel-credential returns a non-empty user  
✅ `22:12:30` /me/chisel-credential returns a non-empty password  
✅ `22:12:30` /me/chisel-credential user references the agent label  

## 5. POST /agents/:label/chisel-credential/rotate (admin)

✅ `22:12:31` Rotate returned ok: true  
✅ `22:12:31` Rotate response label matches the agent  
✅ `22:12:31` Rotate response carries a non-empty new password  
✅ `22:12:31` Rotated chisel password differs from pre-rotation password  

## 6. Agent re-fetches /me/chisel-credential — sees rotated password

✅ `22:12:31` Agent's /me/chisel-credential returns the rotated password  
✅ `22:12:31` Post-rotate /me/chisel-credential differs from the pre-rotation value  

## 7. Credential issue time: /me/chisel-credential and agent-config

✅ `22:12:31` /me/chisel-credential returns createdAt  
✅ `22:12:31` Admin rotation's createdAt matches /me/chisel-credential  
✅ `22:12:31` agent-config reports chiselCredentialIssuedAt = the credential's createdAt  
✅ `22:12:31` agent-config never carries the chisel password  

## 8. Self-rotation is refused while the credential is fresh (429)

✅ `22:12:31` Agent self-rotation within 10 minutes of issue returns 429  
✅ `22:12:31` 429 response names when the current credential was issued  
✅ `22:12:31` Refused self-rotation left the credential unchanged  

## 9. Self-rotation of a credential older than 10 minutes

✅ `22:12:31` Credential backdated by 11 minutes in the panel's store  
✅ `22:12:33` Self-rotation returns a new password  
✅ `22:12:33` Self-rotation returns the agent's chisel user  
✅ `22:12:33` Self-rotation returns the new createdAt  
✅ `22:12:33` Self-rotated password differs from the previous one  
✅ `22:12:33` /me/chisel-credential returns the self-rotated password  
✅ `22:12:33` agent-config reports the new credential's issue time  
✅ `22:12:33` Chisel authfile holds the self-rotated password and not the replaced one  

## 10. An immediate second self-rotation is refused

✅ `22:12:33` Repeating the self-rotation right away returns 429  
✅ `22:12:33` Refused repeat left the self-rotated credential in place  
✅ `22:12:33` Agent cert cannot use the admin rotation route (403)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `22:12:33` Cleaning up test resources...  
