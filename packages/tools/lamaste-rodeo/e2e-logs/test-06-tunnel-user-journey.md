# Lamaste E2E: 06 — Tunnel User Journey (Three-VM)

> Started at `2026-12-24 19:31:15 UTC`


## Pre-flight: verify onboarding is complete


## Step 1: Create tunnel and establish connection

✅ `19:31:16` Tunnel creation returned ok: true  
✅ `19:31:16` Tunnel has an ID  
✅ `19:31:16` Tunnel is owned by test-agent  
ℹ️ `19:31:16` Created tunnel ID: 1b3a0907-41bd-4a9b-bcdc-4255079f592d (e2ejourney.test.lamaste.local)  
✅ `19:31:16` Added DNS entries to agent /etc/hosts  
✅ `19:31:16` Added e2ejourney.test.lamaste.local to visitor /etc/hosts  
✅ `19:31:18` HTTP server running on agent at port 18090  
ℹ️ `19:31:19` Waiting for Chisel tunnel to establish...  
✅ `19:31:19` Chisel tunnel established (port 18090 accessible on host)  

## Step 2: Prepare TOTP for test user

✅ `19:31:19` oathtool is available on visitor VM  
✅ `19:31:20` TOTP reset returned otpauth URI  
✅ `19:31:20` Extracted TOTP secret from otpauth URI  
✅ `19:31:31` oathtool generates valid TOTP codes for this secret  

## Step 3: Unauthenticated access redirects to Authelia (from visitor VM)

✅ `19:31:31` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `19:31:31` Redirect URL contains auth.test.lamaste.local  
✅ `19:31:31` Tunnel content is NOT visible without authentication  

## Step 4: First factor authentication from visitor VM (username/password)

✅ `19:31:32` First factor authentication succeeded (username/password accepted)  

## Step 5: Second factor authentication from visitor VM (TOTP)

ℹ️ `19:31:32` Generated TOTP code: 009157  
✅ `19:31:32` Second factor authentication succeeded (TOTP accepted)  

## Step 6: Authenticated access from visitor VM shows tunnel content

✅ `19:31:33` Authenticated request returns tunnel content (full 2FA path verified)  
✅ `19:31:33` Authenticated request returns HTTP 200  

## Step 7: Session persistence (no re-auth needed, from visitor VM)

✅ `19:31:33` Session persists — second request returns tunnel content without re-auth  
✅ `19:31:33` Session persists — HTTP 200 on second request  

## Step 8: Invalid session redirects to Authelia again (from visitor VM)

✅ `19:31:33` Invalid/expired session rejected (HTTP 302)  
✅ `19:31:33` Invalid session does not expose tunnel content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `22` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `22` |

ℹ️ `19:31:33` Cleaning up test resources...  
