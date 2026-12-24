# Lamaste E2E: 49 — External members: reach only what names them (Three-VM)

> Started at `2026-12-24 20:18:15 UTC`


## Pre-flight

✅ `20:18:15` Onboarding is complete  
✅ `20:18:15` Agent test-agent is enrolled on the host  
✅ `20:18:15` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member and an external member of B

✅ `20:18:16` Domain lamaste-second.local added (201)  
✅ `20:18:16` …pending until activated  
✅ `20:18:16` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:18:16` …the one required record is auth.lamaste-second.local  
✅ `20:18:17` lamaste-second.local is active  
✅ `20:18:19` User e2e49-member created, member of lamaste-second.local  
✅ `20:18:21` User e2e49-ext created, member of lamaste-second.local (external)  
✅ `20:18:21` Both have a directory id  
✅ `20:18:21` GET /api/users: e2e49-ext is an external member of B  
✅ `20:18:21` …e2e49-member a member  
✅ `20:18:21` B's member list marks e2e49-ext external  
✅ `20:18:21` GET /api/domains counts B's external members  

## An authenticated and a restricted tunnel on B; a protected site listing the member

✅ `20:18:23` Tunnel e2e49a.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:18:25` Tunnel e2e49r.lamaste-second.local (restricted), carried by test-agent  
✅ `20:18:29` Port 18491: the backend answers through chisel  
✅ `20:18:29` Port 18492: the backend answers through chisel  
✅ `20:18:31` Site e2e49site.lamaste-second.local, Authelia-protected  
✅ `20:18:32` …its listed users: e2e49-member  
✅ `20:18:33` B's rules name its group key  
✅ `20:18:33` …and a rule for B's external members  
✅ `20:18:33` …the site's rule names its group, never a user  
✅ `20:18:33` …no rule names a user  
✅ `20:18:33` users.yml gives e2e49-ext B's external group  
✅ `20:18:33` …never B's member group  
✅ `20:18:34` …and nothing else: no Authelia group, no host  
✅ `20:18:34` users.yml gives e2e49-member the site's group (listed)  

## Both signed in at auth.B; Authelia's MainPID from here on

✅ `20:18:36` e2e49-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:18:38` e2e49-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:18:39` Authelia runs (MainPID 156455)  
✅ `20:18:39` After signing in, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `20:18:39` …from its backend  
✅ `20:18:39` …and on the site: 200  
✅ `20:18:39` …Authelia not restarted (MainPID 156455)  

## The authenticated tunnel refuses an external member

✅ `20:18:39` e2e49-ext on the authenticated tunnel: 403  
✅ `20:18:39` …the access-request page  
✅ `20:18:39` …not the domain refusal  
✅ `20:18:39` …never a redirect to a sign-in page  
✅ `20:18:39` …nothing of the tunnel  

## Authelia refuses on its own: the projection calls e2e49-ext a member

✅ `20:18:40` The projection held with e2e49-ext as a member (Gatekeeper would admit them)  
✅ `20:18:40` e2e49-ext on the authenticated tunnel: still 403 — Authelia's rules admit B's external group only on hosts named for them  
✅ `20:18:40` …nothing of the tunnel  
✅ `20:18:44` The panel's projection back: e2e49-ext: 403  
✅ `20:18:44` …the access-request page  
✅ `20:18:44` …not the domain refusal  
✅ `20:18:44` …never a redirect to a sign-in page  

## The restricted tunnel: a direct grant

✅ `20:18:44` e2e49-ext on the restricted tunnel without a grant: 403  
✅ `20:18:44` …the access-request page  
✅ `20:18:44` …not the domain refusal  
✅ `20:18:44` …never a redirect to a sign-in page  
✅ `20:18:44` Granted tunnel a289e2d9-e28c-48ea-b730-c1209ae43cb2 to user e2e49-ext  
✅ `20:18:44` users.yml gives e2e49-ext the tunnel's hostname as a group  
✅ `20:18:44` e2e49-ext, granted, on the restricted tunnel: 200 — the same session  
✅ `20:18:44` e2e49-ext on the restricted tunnel: 200  
✅ `20:18:44` …from its backend  
✅ `20:18:44` …still refused on the authenticated one: 403  
✅ `20:18:44` …the access-request page  
✅ `20:18:45` …not the domain refusal  
✅ `20:18:45` …never a redirect to a sign-in page  
✅ `20:18:45` After the grant, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `20:18:45` …from its backend  
✅ `20:18:45` …and on the site: 200  
✅ `20:18:45` …Authelia not restarted (MainPID 156455)  

## Revoked: refused again

✅ `20:18:45` The grant revoked  
✅ `20:18:45` users.yml takes the tunnel's group from e2e49-ext  
✅ `20:18:45` e2e49-ext on the restricted tunnel: 403 within 30 s  
✅ `20:18:45` …e2e49-ext, the grant revoked: 403  
✅ `20:18:45` …the access-request page  
✅ `20:18:45` …not the domain refusal  
✅ `20:18:45` …never a redirect to a sign-in page  
✅ `20:18:46` After the revocation, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `20:18:46` …from its backend  
✅ `20:18:46` …and on the site: 200  
✅ `20:18:46` …Authelia not restarted (MainPID 156455)  

## A grant to a Lamaste group

✅ `20:18:46` Lamaste group e2e49-team created  
✅ `20:18:46` …e2e49-ext its member  
✅ `20:18:46` Granted tunnel a289e2d9-e28c-48ea-b730-c1209ae43cb2 to group e2e49-team  
✅ `20:18:46` users.yml gives e2e49-ext the tunnel's group — through the Lamaste group  
✅ `20:18:47` …never the Lamaste group itself (it lives in Gatekeeper)  
✅ `20:18:47` e2e49-ext, in a granted Lamaste group, on the restricted tunnel: 200  
✅ `20:18:47` e2e49-ext leaves e2e49-team  
✅ `20:18:47` users.yml takes the tunnel's group from e2e49-ext  
✅ `20:18:47` e2e49-ext, no longer in the group: 403  
✅ `20:18:47` After the Lamaste group changes, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `20:18:47` …from its backend  
✅ `20:18:48` …and on the site: 200  
✅ `20:18:48` …Authelia not restarted (MainPID 156455)  

## The static site: only once its listed users name e2e49-ext

✅ `20:18:48` e2e49-ext on the site, not listed: 403  
✅ `20:18:48` …the refusal page names the site  
✅ `20:18:48` …nothing of the site  
✅ `20:18:48` …never a redirect to a sign-in page  
✅ `20:18:48` The site lists e2e49-member and e2e49-ext  
✅ `20:18:48` users.yml gives e2e49-ext the site's group  
✅ `20:18:48` …by the site's id, never its hostname  
✅ `20:18:48` e2e49-ext, listed, on the site: 200 — the same session  
✅ `20:18:49` …the site's page  
✅ `20:18:49` After the site's list, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `20:18:49` …from its backend  
✅ `20:18:49` …and on the site: 200  
✅ `20:18:49` …Authelia not restarted (MainPID 156455)  

## Nobody was signed out

✅ `20:18:49` Authelia's MainPID is the one of before the first change  
✅ `20:18:49` Both sessions are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `104` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `104` |

ℹ️ `20:18:49` Cleaning up test resources...  
