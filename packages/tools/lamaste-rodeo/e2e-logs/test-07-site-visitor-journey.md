# Lamaste E2E: 07 — Static Site Visitor Journey (Three-VM)

> Started at `2026-12-18 22:04:36 UTC`


## Pre-flight: verify onboarding is complete


## Pre-flight: ensure oathtool is available on visitor VM


## Create managed static site via API

✅ `22:04:36` Site creation returned ok: true  
✅ `22:04:37` Site has an ID  
ℹ️ `22:04:37` Created site ID: ac605f53-daa4-49e9-b7f5-05440f0a7fb4 (e2eblog.test.lamaste.local)  
✅ `22:04:37` Site FQDN matches expected value  
✅ `22:04:37` A second protected site is created  
✅ `22:04:38` …restricted to another user only  

## Write test index.html to site directory

✅ `22:04:38` index.html written to site directory  

## Visit site from visitor VM WITHOUT auth — should redirect to Authelia

✅ `22:04:41` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `22:04:41` Redirect points to Authelia portal (auth.test.lamaste.local)  

## The sign-in redirect carries the whole URL; the access log keeps no query

✅ `22:04:41` The sign-in redirect goes to the domain's portal  
✅ `22:04:41` rd, decoded once, is the whole original URL with its query  
✅ `22:04:41` The access log keeps no query (the probe value is nowhere)  
✅ `22:04:41` The access log keeps the path of the request  

## Reset TOTP before authentication

✅ `22:04:41` TOTP reset succeeded, got otpauth URI  

## Authenticate with Authelia from visitor VM (firstfactor)

✅ `22:05:03` Authelia firstfactor authentication succeeded  

## Authenticate with Authelia from visitor VM (secondfactor TOTP)

✅ `22:05:03` Generated TOTP code with oathtool on visitor VM  
✅ `22:05:03` Authelia secondfactor TOTP authentication succeeded  

## Visit site from visitor VM WITH auth — should return content

✅ `22:05:03` Authenticated request returns site content  
✅ `22:05:03` Authenticated request returns HTTP 200  

## Authelia refuses the signed-in user — and is never asked about the query

✅ `22:05:03` The signed-in user is refused on a site for another user (403)  
✅ `22:05:05` Authelia logged the refusal, naming the path  
✅ `22:05:05` Authelia's log holds no query: it was asked about the path alone  
✅ `22:05:05` Nor does nginx's access log  

## Disable Authelia protection

✅ `22:05:05` Disable Authelia protection returned ok: true  
✅ `22:05:05` Site shows autheliaProtected: false  

## Visit site from visitor VM WITHOUT auth — should now return content (unprotected)

✅ `22:05:08` Unprotected site returns HTTP 200 without auth  
✅ `22:05:08` Unprotected site returns expected content  

## Re-enable Authelia protection

✅ `22:05:08` Re-enable Authelia protection returned ok: true  
✅ `22:05:08` Site shows autheliaProtected: true  

## Verify protection is back — visitor without auth should redirect

✅ `22:05:11` Re-protected site redirects/rejects unauthenticated request (HTTP 302)  

## Cleanup: delete site via API

✅ `22:05:11` Site deletion returned ok: true  
✅ `22:05:11` Site no longer appears in site list after deletion  

## Custom-domain site with an alias: create and verify DNS

✅ `22:05:11` Custom site with alias www.e2e-alias-1797631476.test created  
✅ `22:05:13` verify-dns succeeds for the domain and its alias  
✅ `22:05:13` One certificate lineage covers the domain and www.e2e-alias-1797631476.test  

## Visitor follows the alias to the site's domain

✅ `22:05:13` Alias answers 301 to the same path on the site's domain (TLS verified)  
✅ `22:05:14` Following the alias serves the site's content  

## Add an alias to the live site

✅ `22:05:14` Alias blog.e2e-alias-1797631476.test added to the live site  
✅ `22:05:16` New alias answers 301 with a certificate that names it  

## Cleanup: delete the custom-domain site

✅ `22:05:17` Custom-domain site deleted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `22:05:17` Cleaning up test resources...  
