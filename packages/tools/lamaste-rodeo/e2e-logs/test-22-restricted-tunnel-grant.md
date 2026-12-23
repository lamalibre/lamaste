# Lamaste E2E: 22 — Restricted Tunnel + Per-User Grant (Three-VM)

> Started at `2026-12-19 08:45:51 UTC`


## Pre-flight

✅ `08:45:51` Onboarding is complete  

## Step 1: Create tunnel using the default accessMode

✅ `08:45:52` Tunnel creation returned ok: true  
✅ `08:45:52` Tunnel has an ID  
✅ `08:45:52` Tunnel is owned by test-agent  
✅ `08:45:52` Default accessMode is 'restricted' (security posture)  
ℹ️ `08:45:52` Created restricted tunnel: e2erestricted.test.lamaste.local (ID: a5bf538a-3d39-4fcf-b9f4-086c5a529136)  
✅ `08:45:53` Second tunnel e2ehostconfusion.test.lamaste.local is 'authenticated' (any Authelia user)  

## Step 2: Wire up host entries and start a marker HTTP server

✅ `08:45:56` Marker HTTP server running on agent at port 18090  

## Step 3: Create a second Authelia user without a grant

✅ `08:46:04` Created second Authelia user (e2eoutsider) for no-grant case  

## Step 4: Authenticate as testuser (will have the grant)

✅ `08:46:05` TOTP reset returned otpauth URI for testuser  
✅ `08:46:33` testuser first factor OK  
✅ `08:46:33` testuser TOTP OK  

## Step 5: testuser WITHOUT a grant is denied (403)

✅ `08:46:33` Restricted tunnel denies authenticated user without grant (403)  

## Step 6: Admin creates a grant for testuser

✅ `08:46:33` Grant created (e3c403ac-ffe3-4f56-ac28-29177ec11268)  

## Step 7: testuser WITH a grant is allowed (200 + marker)

✅ `08:46:35` Grantee receives tunnel marker content  
✅ `08:46:35` Grantee reaches tunnel (HTTP 200)  

## Step 8: Outsider authenticates but has no grant → 403

✅ `08:47:03` outsider first factor OK  
✅ `08:47:03` outsider TOTP OK  
✅ `08:47:03` Outsider authenticated but ungranted receives 403  
✅ `08:47:03` Outsider does not see tunnel content (restricted mode holds)  

## Step 8b: Another tunnel's Host header does not open this tunnel

✅ `08:47:03` Restricted tunnel vhost set back to the old form  
✅ `08:47:05` A vhost written the old way closes its tunnel (grantee gets 403)  
✅ `08:47:05` Old vhost: the outsider does not get in with Host e2ehostconfusion.test.lamaste.local  
✅ `08:47:07` Panel startup rewrote the vhost: the subrequest path names e2erestricted.test.lamaste.local  
✅ `08:47:07` Panel startup rewrote the vhost: X-Original-URL names e2erestricted.test.lamaste.local  
✅ `08:47:07` Panel startup rewrote the vhost: Host names e2erestricted.test.lamaste.local  
✅ `08:47:07` The rewritten vhost names no client Host header  
✅ `08:47:09` Rewritten vhost: the grantee gets in again  
✅ `08:47:09` Control: the grantee's request line for e2erestricted.test.lamaste.local with Host e2ehostconfusion.test.lamaste.local is served  
✅ `08:47:09` Outsider with Host e2ehostconfusion.test.lamaste.local is denied this tunnel (403)  
✅ `08:47:09` Outsider with another tunnel's Host does not see tunnel content  
✅ `08:47:09` Anonymous request is sent to the login portal  
✅ `08:47:09` Login redirect returns to e2erestricted.test.lamaste.local, not the Host header  

## Step 8c: The sign-in redirect returns to the whole URL, query and all

✅ `08:47:09` An anonymous request with a query is sent to the sign-in (302)  
✅ `08:47:09` …at the portal of the tunnel's domain  
✅ `08:47:09` rd, decoded once, is the whole URL with both parameters  

## Step 9: Revoke testuser's grant → previously-allowed user 403

✅ `08:47:22` Revoked grant blocks the previously-allowed user (403)  
✅ `08:47:22` Previously-allowed user no longer receives tunnel content  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `37` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `37` |

ℹ️ `08:47:22` Cleaning up test resources...  
