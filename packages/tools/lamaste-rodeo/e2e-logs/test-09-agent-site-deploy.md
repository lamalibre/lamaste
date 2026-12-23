# Lamaste E2E: 09 — Agent Site Deploy (Three-VM)

> Started at `2026-12-19 08:41:26 UTC`


## Pre-flight: verify onboarding is complete


## Create managed site using admin cert

✅ `08:41:27` Site creation via admin cert returned ok: true  
✅ `08:41:27` Site has an ID  
✅ `08:41:27` Site has an FQDN  
ℹ️ `08:41:27` Created site: e2esite.test.lamaste.local (ID: c16b7ee4-a363-4e12-958b-2c8594b92b91)  

## Generate agent cert with sites capabilities and allowedSites

✅ `08:41:28` Agent cert creation returned ok: true  
✅ `08:41:28` Agent cert has a p12 password  
✅ `08:41:28` Agent cert label matches  
ℹ️ `08:41:28` Created agent cert: site-agent (allowedSites: [e2esite])  
✅ `08:41:28` Extracted PEM cert and key from .p12  

## Upload test HTML file using agent cert

✅ `08:41:29` File upload via agent cert returned ok: true  

## Verify site listing using agent cert (sites:read + allowedSites)

✅ `08:41:29` Agent can list sites and find assigned site  
✅ `08:41:29` Agent sees only its assigned site (count: 1)  

## Verify site accessible from visitor VM

✅ `08:41:31` Site returns HTTP 200 from visitor VM  
✅ `08:41:31` Site content matches uploaded HTML from visitor VM  

## File extension validation — disallowed extensions rejected

✅ `08:41:32` Upload of .php file rejected with 400  
✅ `08:41:32` Upload of .exe file rejected with 400  
✅ `08:41:32` Upload of .css file succeeds via agent cert  

## Delete site using admin cert (site CRUD is admin-only)

✅ `08:41:32` Site deletion via admin cert returned ok: true  
✅ `08:41:33` Deleted site no longer in listing  

## Negative test: agent WITHOUT site in allowedSites gets 403 on file upload

✅ `08:41:35` No-perm agent cert creation returned ok: true  
✅ `08:41:35` Agent without site in allowedSites rejected with 403 on file upload  
✅ `08:41:35` Agent sees only assigned sites (none match real sites)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `20` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `20` |

ℹ️ `08:41:36` Cleaning up test resources...  
