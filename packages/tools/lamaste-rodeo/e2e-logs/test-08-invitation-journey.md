# Lamaste E2E: 08 — Invitation Journey (Three-VM)

> Started at `2026-12-24 19:32:18 UTC`


## Pre-flight: verify onboarding is complete


## Pre-flight: ensure oathtool is available on visitor VM


## Admin creates invitation

✅ `19:32:18` Invitation creation returned ok: true  
✅ `19:32:18` Invitation has a token  
✅ `19:32:18` Invitation has an ID  
✅ `19:32:18` Invitation has an invite URL  
ℹ️ `19:32:18` Created invitation for inviteduser (token: f31876b50ba80bf5...)  
✅ `19:32:18` Invitation appears in admin invitation list  

## Visit invitation page from visitor VM (public, no mTLS)

✅ `19:32:18` Invite page returns correct username  
✅ `19:32:18` Invite page returns correct email  
✅ `19:32:18` Invite page returns expiresAt  

## Accept invitation from visitor VM (public, no mTLS)

✅ `19:32:20` Invitation acceptance returned ok: true  
✅ `19:32:20` Acceptance response returns correct username  
ℹ️ `19:32:20` User inviteduser created via invitation  

## Verify user appears in admin's user list

✅ `19:32:21` Invited user appears in admin user list  

## Reset TOTP for invited user before authentication

✅ `19:32:21` TOTP reset succeeded for invited user  

## New user authenticates from visitor VM (firstfactor)

✅ `19:32:24` Invited user firstfactor authentication succeeded  

## New user authenticates from visitor VM (secondfactor TOTP)

✅ `19:32:24` Generated TOTP code for invited user on visitor VM  
✅ `19:32:24` Invited user secondfactor TOTP authentication succeeded  
✅ `19:32:25` Invited user session is valid (verify returned 200)  

## Used invitation token is rejected (from visitor VM)

✅ `19:32:25` Used invitation token returns 410 Gone  
✅ `19:32:25` Used invitation token acceptance returns 410 Gone  

## Cleanup: delete invited user

✅ `19:32:25` Invited user deletion returned ok: true  
✅ `19:32:25` Invited user no longer in list after deletion  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `20` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `20` |

ℹ️ `19:32:25` Cleaning up test resources...  
