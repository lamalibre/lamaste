# Lamaste E2E: 09 — Agent Site Deploy (Three-VM)

> Started at `2026-12-18 22:05:25 UTC`


## Pre-flight: verify onboarding is complete


## Create managed site using admin cert

✅ `22:05:26` Site creation via admin cert returned ok: true  
✅ `22:05:26` Site has an ID  
✅ `22:05:26` Site has an FQDN  
ℹ️ `22:05:26` Created site: e2esite.test.lamaste.local (ID: 9cd06f19-17f3-4613-b194-8f9f7b79e114)  

## Generate agent cert with sites capabilities and allowedSites

✅ `22:05:28` Agent cert creation returned ok: true  
✅ `22:05:28` Agent cert has a p12 password  
✅ `22:05:28` Agent cert label matches  
ℹ️ `22:05:28` Created agent cert: site-agent (allowedSites: [e2esite])  
✅ `22:05:28` Extracted PEM cert and key from .p12  

## Upload test HTML file using agent cert

✅ `22:05:28` File upload via agent cert returned ok: true  

## Verify site listing using agent cert (sites:read + allowedSites)

✅ `22:05:28` Agent can list sites and find assigned site  
✅ `22:05:28` Agent sees only its assigned site (count: 1)  

## Verify site accessible from visitor VM

✅ `22:05:30` Site returns HTTP 200 from visitor VM  
✅ `22:05:30` Site content matches uploaded HTML from visitor VM  

## File extension validation — disallowed extensions rejected

✅ `22:05:31` Upload of .php file rejected with 400  
✅ `22:05:31` Upload of .exe file rejected with 400  
✅ `22:05:31` Upload of .css file succeeds via agent cert  

## Delete site using admin cert (site CRUD is admin-only)

✅ `22:05:32` Site deletion via admin cert returned ok: true  
✅ `22:05:32` Deleted site no longer in listing  

## Negative test: agent WITHOUT site in allowedSites gets 403 on file upload

✅ `22:05:34` No-perm agent cert creation returned ok: true  
✅ `22:05:34` Agent without site in allowedSites rejected with 403 on file upload  
✅ `22:05:35` Agent sees only assigned sites (none match real sites)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `20` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `20` |

ℹ️ `22:05:35` Cleaning up test resources...  
