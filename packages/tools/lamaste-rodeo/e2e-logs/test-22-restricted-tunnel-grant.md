# Lamaste E2E: 22 — Restricted Tunnel + Per-User Grant (Three-VM)

> Started at `2026-12-24 19:36:39 UTC`


## Pre-flight

✅ `19:36:39` Onboarding is complete  

## Step 1: Create tunnel using the default accessMode

✅ `19:36:40` Tunnel creation returned ok: true  
✅ `19:36:41` Tunnel has an ID  
✅ `19:36:41` Tunnel is owned by test-agent  
✅ `19:36:41` Default accessMode is 'restricted' (security posture)  
ℹ️ `19:36:41` Created restricted tunnel: e2erestricted.test.lamaste.local (ID: 08e52f21-6f50-4f2e-aff0-50272e41085d)  
✅ `19:36:42` Second tunnel e2ehostconfusion.test.lamaste.local is 'authenticated' (any Authelia user)  

## Step 2: Wire up host entries and start a marker HTTP server

✅ `19:36:44` Marker HTTP server running on agent at port 18090  

## Step 3: Create a second Authelia user without a grant

✅ `19:36:52` Created second Authelia user (e2eoutsider) for no-grant case  

## Step 4: Authenticate as testuser (will have the grant)

✅ `19:36:53` TOTP reset returned otpauth URI for testuser  
✅ `19:37:03` testuser first factor OK  
✅ `19:37:03` testuser TOTP OK  

## Step 5: testuser WITHOUT a grant is denied (403)

✅ `19:37:03` Restricted tunnel denies authenticated user without grant (403)  

## Step 6: Admin creates a grant for testuser

✅ `19:37:03` Grant created (32170ef4-4994-4cd2-b50a-94ac31e169cf)  

## Step 7: testuser WITH a grant is allowed (200 + marker)

✅ `19:37:04` Grantee receives tunnel marker content  
✅ `19:37:04` Grantee reaches tunnel (HTTP 200)  

## Step 8: Outsider authenticates but has no grant → 403

✅ `19:37:32` outsider first factor OK  
✅ `19:37:33` outsider TOTP OK  
✅ `19:37:33` Outsider authenticated but ungranted receives 403  
✅ `19:37:33` Outsider does not see tunnel content (restricted mode holds)  

## Step 8b: Another tunnel's Host header does not open this tunnel

✅ `19:37:33` Restricted tunnel vhost set back to the old form  
✅ `19:37:35` A vhost written the old way closes its tunnel (grantee gets 403)  
✅ `19:37:35` Old vhost: the outsider does not get in with Host e2ehostconfusion.test.lamaste.local  
✅ `19:37:38` Panel startup rewrote the vhost: the subrequest path names e2erestricted.test.lamaste.local  
✅ `19:37:38` Panel startup rewrote the vhost: X-Original-URL names e2erestricted.test.lamaste.local  
✅ `19:37:38` Panel startup rewrote the vhost: Host names e2erestricted.test.lamaste.local  
✅ `19:37:38` The rewritten vhost names no client Host header  
✅ `19:37:39` Rewritten vhost: the grantee gets in again  
✅ `19:37:39` Control: the grantee's request line for e2erestricted.test.lamaste.local with Host e2ehostconfusion.test.lamaste.local is served  
✅ `19:37:39` Outsider with Host e2ehostconfusion.test.lamaste.local is denied this tunnel (403)  
✅ `19:37:39` Outsider with another tunnel's Host does not see tunnel content  
✅ `19:37:39` Anonymous request is sent to the login portal  
✅ `19:37:39` Login redirect returns to e2erestricted.test.lamaste.local, not the Host header  

## Step 8c: The sign-in redirect returns to the whole URL, query and all

✅ `19:37:40` An anonymous request with a query is sent to the sign-in (302)  
✅ `19:37:40` …at the portal of the tunnel's domain  
✅ `19:37:40` rd, decoded once, is the whole URL with both parameters  

## Step 9: Revoke testuser's grant → previously-allowed user 403

✅ `19:37:52` Revoked grant blocks the previously-allowed user (403)  
✅ `19:37:53` Previously-allowed user no longer receives tunnel content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `37` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `37` |

ℹ️ `19:37:53` Cleaning up test resources...  
