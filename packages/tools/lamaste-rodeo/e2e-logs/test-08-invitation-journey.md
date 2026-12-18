# Lamaste E2E: 08 — Invitation Journey (Three-VM)

> Started at `2026-12-18 22:05:17 UTC`


## Pre-flight: verify onboarding is complete


## Pre-flight: ensure oathtool is available on visitor VM


## Admin creates invitation

✅ `22:05:18` Invitation creation returned ok: true  
✅ `22:05:18` Invitation has a token  
✅ `22:05:18` Invitation has an ID  
✅ `22:05:18` Invitation has an invite URL  
ℹ️ `22:05:18` Created invitation for inviteduser (token: 2004a596ecf1c090...)  
✅ `22:05:18` Invitation appears in admin invitation list  

## Visit invitation page from visitor VM (public, no mTLS)

✅ `22:05:18` Invite page returns correct username  
✅ `22:05:18` Invite page returns correct email  
✅ `22:05:18` Invite page returns expiresAt  

## Accept invitation from visitor VM (public, no mTLS)

✅ `22:05:20` Invitation acceptance returned ok: true  
✅ `22:05:20` Acceptance response returns correct username  
ℹ️ `22:05:20` User inviteduser created via invitation  

## Verify user appears in admin's user list

✅ `22:05:20` Invited user appears in admin user list  

## Reset TOTP for invited user before authentication

✅ `22:05:20` TOTP reset succeeded for invited user  

## New user authenticates from visitor VM (firstfactor)

✅ `22:05:24` Invited user firstfactor authentication succeeded  

## New user authenticates from visitor VM (secondfactor TOTP)

✅ `22:05:24` Generated TOTP code for invited user on visitor VM  
✅ `22:05:24` Invited user secondfactor TOTP authentication succeeded  
✅ `22:05:24` Invited user session is valid (verify returned 200)  

## Used invitation token is rejected (from visitor VM)

✅ `22:05:24` Used invitation token returns 410 Gone  
✅ `22:05:24` Used invitation token acceptance returns 410 Gone  

## Cleanup: delete invited user

✅ `22:05:25` Invited user deletion returned ok: true  
✅ `22:05:25` Invited user no longer in list after deletion  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `20` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `20` |

ℹ️ `22:05:25` Cleaning up test resources...  
