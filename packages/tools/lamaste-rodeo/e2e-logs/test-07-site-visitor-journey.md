# Lamaste E2E: 07 — Static Site Visitor Journey (Three-VM)

> Started at `2026-12-24 19:31:36 UTC`


## Pre-flight: verify onboarding is complete


## Pre-flight: ensure oathtool is available on visitor VM


## Create managed static site via API

✅ `19:31:36` Site creation returned ok: true  
✅ `19:31:36` Site has an ID  
ℹ️ `19:31:36` Created site ID: 78fc5fb4-9651-42f5-b7fe-55028a2c2159 (e2eblog.test.lamaste.local)  
✅ `19:31:36` Site FQDN matches expected value  
✅ `19:31:37` A second protected site is created  
✅ `19:31:38` …restricted to another user only  

## Write test index.html to site directory

✅ `19:31:38` index.html written to site directory  

## Visit site from visitor VM WITHOUT auth — should redirect to Authelia

✅ `19:31:41` Unauthenticated request redirected/rejected (HTTP 302)  
✅ `19:31:41` Redirect points to Authelia portal (auth.test.lamaste.local)  

## The sign-in redirect carries the whole URL; the access log keeps no query

✅ `19:31:41` The sign-in redirect goes to the domain's portal  
✅ `19:31:41` rd, decoded once, is the whole original URL with its query  
✅ `19:31:41` The access log keeps no query (the probe value is nowhere)  
✅ `19:31:41` The access log keeps the path of the request  

## Reset TOTP before authentication

✅ `19:31:41` TOTP reset succeeded, got otpauth URI  

## Authenticate with Authelia from visitor VM (firstfactor)

✅ `19:32:03` Authelia firstfactor authentication succeeded  

## Authenticate with Authelia from visitor VM (secondfactor TOTP)

✅ `19:32:03` Generated TOTP code with oathtool on visitor VM  
✅ `19:32:03` Authelia secondfactor TOTP authentication succeeded  

## Visit site from visitor VM WITH auth — should return content

✅ `19:32:03` Authenticated request returns site content  
✅ `19:32:04` Authenticated request returns HTTP 200  

## Authelia refuses the signed-in user — and is never asked about the query

✅ `19:32:04` The signed-in user is refused on a site for another user (403)  
✅ `19:32:05` Authelia logged the refusal, naming the path  
✅ `19:32:05` Authelia's log holds no query: it was asked about the path alone  
✅ `19:32:05` Nor does nginx's access log  

## Disable Authelia protection

✅ `19:32:06` Disable Authelia protection returned ok: true  
✅ `19:32:06` Site shows autheliaProtected: false  

## Visit site from visitor VM WITHOUT auth — should now return content (unprotected)

✅ `19:32:08` Unprotected site returns HTTP 200 without auth  
✅ `19:32:08` Unprotected site returns expected content  

## Re-enable Authelia protection

✅ `19:32:09` Re-enable Authelia protection returned ok: true  
✅ `19:32:09` Site shows autheliaProtected: true  

## Verify protection is back — visitor without auth should redirect

✅ `19:32:11` Re-protected site redirects/rejects unauthenticated request (HTTP 302)  

## Cleanup: delete site via API

✅ `19:32:12` Site deletion returned ok: true  
✅ `19:32:12` Site no longer appears in site list after deletion  

## Custom-domain site with an alias: create and verify DNS

✅ `19:32:12` Custom site with alias www.e2e-alias-1798140696.test created  
✅ `19:32:14` verify-dns succeeds for the domain and its alias  
✅ `19:32:14` One certificate lineage covers the domain and www.e2e-alias-1798140696.test  

## Visitor follows the alias to the site's domain

✅ `19:32:14` Alias answers 301 to the same path on the site's domain (TLS verified)  
✅ `19:32:14` Following the alias serves the site's content  

## Add an alias to the live site

✅ `19:32:15` Alias blog.e2e-alias-1798140696.test added to the live site  
✅ `19:32:17` New alias answers 301 with a certificate that names it  

## Cleanup: delete the custom-domain site

✅ `19:32:17` Custom-domain site deleted  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `19:32:17` Cleaning up test resources...  
