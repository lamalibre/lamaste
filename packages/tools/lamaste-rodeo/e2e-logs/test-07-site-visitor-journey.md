# Lamaste E2E: 07 — Static Site Visitor Journey (Three-VM)

> Started at `2026-12-19 08:40:37 UTC`


## Pre-flight: verify onboarding is complete


## Pre-flight: ensure oathtool is available on visitor VM


## Create managed static site via API

✅ `08:40:38` Site creation returned ok: true  
✅ `08:40:38` Site has an ID  
ℹ️ `08:40:38` Created site ID: 145f5f9c-1c32-4a3d-ba33-2d0e3136c1a0 (e2eblog.test.lamaste.local)  
✅ `08:40:38` Site FQDN matches expected value  
✅ `08:40:39` A second protected site is created  
✅ `08:40:39` …restricted to another user only  

## Write test index.html to site directory

✅ `08:40:40` index.html written to site directory  

## Visit site from visitor VM WITHOUT auth — should redirect to Authelia

✅ `08:40:42` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `08:40:42` Redirect points to Authelia portal (auth.test.lamaste.local)  

## The sign-in redirect carries the whole URL; the access log keeps no query

✅ `08:40:43` The sign-in redirect goes to the domain's portal  
✅ `08:40:43` rd, decoded once, is the whole original URL with its query  
✅ `08:40:43` The access log keeps no query (the probe value is nowhere)  
✅ `08:40:43` The access log keeps the path of the request  

## Reset TOTP before authentication

✅ `08:40:43` TOTP reset succeeded, got otpauth URI  

## Authenticate with Authelia from visitor VM (firstfactor)

✅ `08:41:03` Authelia firstfactor authentication succeeded  

## Authenticate with Authelia from visitor VM (secondfactor TOTP)

✅ `08:41:03` Generated TOTP code with oathtool on visitor VM  
✅ `08:41:03` Authelia secondfactor TOTP authentication succeeded  

## Visit site from visitor VM WITH auth — should return content

✅ `08:41:03` Authenticated request returns site content  
✅ `08:41:03` Authenticated request returns HTTP 200  

## Authelia refuses the signed-in user — and is never asked about the query

✅ `08:41:03` The signed-in user is refused on a site for another user (403)  
✅ `08:41:05` Authelia logged the refusal, naming the path  
✅ `08:41:05` Authelia's log holds no query: it was asked about the path alone  
✅ `08:41:05` Nor does nginx's access log  

## Disable Authelia protection

✅ `08:41:06` Disable Authelia protection returned ok: true  
✅ `08:41:06` Site shows autheliaProtected: false  

## Visit site from visitor VM WITHOUT auth — should now return content (unprotected)

✅ `08:41:08` Unprotected site returns HTTP 200 without auth  
✅ `08:41:08` Unprotected site returns expected content  

## Re-enable Authelia protection

✅ `08:41:09` Re-enable Authelia protection returned ok: true  
✅ `08:41:09` Site shows autheliaProtected: true  

## Verify protection is back — visitor without auth should redirect

✅ `08:41:11` Re-protected site redirects/rejects unauthenticated request (HTTP 302)  

## Cleanup: delete site via API

✅ `08:41:11` Site deletion returned ok: true  
✅ `08:41:11` Site no longer appears in site list after deletion  

## Custom-domain site with an alias: create and verify DNS

✅ `08:41:12` Custom site with alias www.e2e-alias-1797669637.test created  
✅ `08:41:13` verify-dns succeeds for the domain and its alias  
✅ `08:41:13` One certificate lineage covers the domain and www.e2e-alias-1797669637.test  

## Visitor follows the alias to the site's domain

✅ `08:41:14` Alias answers 301 to the same path on the site's domain (TLS verified)  
✅ `08:41:14` Following the alias serves the site's content  

## Add an alias to the live site

✅ `08:41:15` Alias blog.e2e-alias-1797669637.test added to the live site  
✅ `08:41:17` New alias answers 301 with a certificate that names it  

## Cleanup: delete the custom-domain site

✅ `08:41:17` Custom-domain site deleted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `08:41:17` Cleaning up test resources...  
