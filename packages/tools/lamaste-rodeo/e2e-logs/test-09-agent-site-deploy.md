# Lamaste E2E: 09 — Agent Site Deploy (Three-VM)

> Started at `2026-12-24 19:32:26 UTC`


## Pre-flight: verify onboarding is complete


## Create managed site using admin cert

✅ `19:32:27` Site creation via admin cert returned ok: true  
✅ `19:32:27` Site has an ID  
✅ `19:32:27` Site has an FQDN  
ℹ️ `19:32:27` Created site: e2esite.test.lamaste.local (ID: c66d5ead-050f-4d8c-9af4-da7ec8d1bb97)  

## Generate agent cert with sites capabilities and allowedSites

✅ `19:32:28` Agent cert creation returned ok: true  
✅ `19:32:28` Agent cert has a p12 password  
✅ `19:32:28` Agent cert label matches  
ℹ️ `19:32:28` Created agent cert: site-agent (allowedSites: [e2esite])  
✅ `19:32:28` Extracted PEM cert and key from .p12  

## Upload test HTML file using agent cert

✅ `19:32:28` File upload via agent cert returned ok: true  

## Verify site listing using agent cert (sites:read + allowedSites)

✅ `19:32:29` Agent can list sites and find assigned site  
✅ `19:32:29` Agent sees only its assigned site (count: 1)  

## Verify site accessible from visitor VM

✅ `19:32:31` Site returns HTTP 200 from visitor VM  
✅ `19:32:31` Site content matches uploaded HTML from visitor VM  

## File extension validation — disallowed extensions rejected

✅ `19:32:31` Upload of .php file rejected with 400  
✅ `19:32:31` Upload of .exe file rejected with 400  
✅ `19:32:32` Upload of .css file succeeds via agent cert  

## Delete site using admin cert (site CRUD is admin-only)

✅ `19:32:32` Site deletion via admin cert returned ok: true  
✅ `19:32:32` Deleted site no longer in listing  

## Negative test: agent WITHOUT site in allowedSites gets 403 on file upload

✅ `19:32:35` No-perm agent cert creation returned ok: true  
✅ `19:32:35` Agent without site in allowedSites rejected with 403 on file upload  
✅ `19:32:36` Agent sees only assigned sites (none match real sites)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `20` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `20` |

ℹ️ `19:32:36` Cleaning up test resources...  
