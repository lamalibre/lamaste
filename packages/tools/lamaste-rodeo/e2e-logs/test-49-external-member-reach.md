# Lamaste E2E: 49 — External members: reach only what names them (Three-VM)

> Started at `2026-12-18 22:50:27 UTC`


## Pre-flight

✅ `22:50:27` Onboarding is complete  
✅ `22:50:27` Agent test-agent is enrolled on the host  
✅ `22:50:27` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member and an external member of B

✅ `22:50:28` Domain lamaste-second.local added (201)  
✅ `22:50:28` …pending until activated  
✅ `22:50:28` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:50:28` …the one required record is auth.lamaste-second.local  
✅ `22:50:29` lamaste-second.local is active  
✅ `22:50:31` User e2e49-member created, member of lamaste-second.local  
✅ `22:50:32` User e2e49-ext created, member of lamaste-second.local (external)  
✅ `22:50:32` Both have a directory id  
✅ `22:50:32` GET /api/users: e2e49-ext is an external member of B  
✅ `22:50:32` …e2e49-member a member  
✅ `22:50:33` B's member list marks e2e49-ext external  
✅ `22:50:33` GET /api/domains counts B's external members  

## An authenticated and a restricted tunnel on B; a protected site listing the member

✅ `22:50:34` Tunnel e2e49a.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:50:36` Tunnel e2e49r.lamaste-second.local (restricted), carried by test-agent  
✅ `22:50:40` Port 18491: the backend answers through chisel  
✅ `22:50:40` Port 18492: the backend answers through chisel  
✅ `22:50:42` Site e2e49site.lamaste-second.local, Authelia-protected  
✅ `22:50:43` …its listed users: e2e49-member  
✅ `22:50:43` B's rules name its group key  
✅ `22:50:44` …and a rule for B's external members  
✅ `22:50:44` …the site's rule names its group, never a user  
✅ `22:50:44` …no rule names a user  
✅ `22:50:44` users.yml gives e2e49-ext B's external group  
✅ `22:50:44` …never B's member group  
✅ `22:50:44` …and nothing else: no Authelia group, no host  
✅ `22:50:44` users.yml gives e2e49-member the site's group (listed)  

## Both signed in at auth.B; Authelia's MainPID from here on

✅ `22:50:46` e2e49-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:50:48` e2e49-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:50:48` Authelia runs (MainPID 161361)  
✅ `22:50:48` After signing in, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `22:50:48` …from its backend  
✅ `22:50:48` …and on the site: 200  
✅ `22:50:49` …Authelia not restarted (MainPID 161361)  

## The authenticated tunnel refuses an external member

✅ `22:50:49` e2e49-ext on the authenticated tunnel: 403  
✅ `22:50:49` …the access-request page  
✅ `22:50:49` …not the domain refusal  
✅ `22:50:49` …never a redirect to a sign-in page  
✅ `22:50:49` …nothing of the tunnel  

## Authelia refuses on its own: the projection calls e2e49-ext a member

✅ `22:50:49` The projection held with e2e49-ext as a member (Gatekeeper would admit them)  
✅ `22:50:49` e2e49-ext on the authenticated tunnel: still 403 — Authelia's rules admit B's external group only on hosts named for them  
✅ `22:50:49` …nothing of the tunnel  
✅ `22:50:53` The panel's projection back: e2e49-ext: 403  
✅ `22:50:53` …the access-request page  
✅ `22:50:53` …not the domain refusal  
✅ `22:50:53` …never a redirect to a sign-in page  

## The restricted tunnel: a direct grant

✅ `22:50:53` e2e49-ext on the restricted tunnel without a grant: 403  
✅ `22:50:53` …the access-request page  
✅ `22:50:53` …not the domain refusal  
✅ `22:50:53` …never a redirect to a sign-in page  
✅ `22:50:53` Granted tunnel feace073-5c16-42a7-bceb-9d4f633b2365 to user e2e49-ext  
✅ `22:50:53` users.yml gives e2e49-ext the tunnel's hostname as a group  
✅ `22:50:53` e2e49-ext, granted, on the restricted tunnel: 200 — the same session  
✅ `22:50:53` e2e49-ext on the restricted tunnel: 200  
✅ `22:50:53` …from its backend  
✅ `22:50:53` …still refused on the authenticated one: 403  
✅ `22:50:53` …the access-request page  
✅ `22:50:53` …not the domain refusal  
✅ `22:50:53` …never a redirect to a sign-in page  
✅ `22:50:54` After the grant, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `22:50:54` …from its backend  
✅ `22:50:54` …and on the site: 200  
✅ `22:50:54` …Authelia not restarted (MainPID 161361)  

## Revoked: refused again

✅ `22:50:54` The grant revoked  
✅ `22:50:54` users.yml takes the tunnel's group from e2e49-ext  
✅ `22:50:54` e2e49-ext on the restricted tunnel: 403 within 30 s  
✅ `22:50:54` …e2e49-ext, the grant revoked: 403  
✅ `22:50:54` …the access-request page  
✅ `22:50:54` …not the domain refusal  
✅ `22:50:54` …never a redirect to a sign-in page  
✅ `22:50:54` After the revocation, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `22:50:54` …from its backend  
✅ `22:50:55` …and on the site: 200  
✅ `22:50:55` …Authelia not restarted (MainPID 161361)  

## A grant to a Lamaste group

✅ `22:50:55` Lamaste group e2e49-team created  
✅ `22:50:55` …e2e49-ext its member  
✅ `22:50:55` Granted tunnel feace073-5c16-42a7-bceb-9d4f633b2365 to group e2e49-team  
✅ `22:50:55` users.yml gives e2e49-ext the tunnel's group — through the Lamaste group  
✅ `22:50:55` …never the Lamaste group itself (it lives in Gatekeeper)  
✅ `22:50:55` e2e49-ext, in a granted Lamaste group, on the restricted tunnel: 200  
✅ `22:50:56` e2e49-ext leaves e2e49-team  
✅ `22:50:56` users.yml takes the tunnel's group from e2e49-ext  
✅ `22:50:56` e2e49-ext, no longer in the group: 403  
✅ `22:50:56` After the Lamaste group changes, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `22:50:56` …from its backend  
✅ `22:50:56` …and on the site: 200  
✅ `22:50:56` …Authelia not restarted (MainPID 161361)  

## The static site: only once its listed users name e2e49-ext

✅ `22:50:57` e2e49-ext on the site, not listed: 403  
✅ `22:50:57` …the refusal page names the site  
✅ `22:50:57` …nothing of the site  
✅ `22:50:57` …never a redirect to a sign-in page  
✅ `22:50:57` The site lists e2e49-member and e2e49-ext  
✅ `22:50:57` users.yml gives e2e49-ext the site's group  
✅ `22:50:57` …by the site's id, never its hostname  
✅ `22:50:57` e2e49-ext, listed, on the site: 200 — the same session  
✅ `22:50:57` …the site's page  
✅ `22:50:57` After the site's list, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `22:50:57` …from its backend  
✅ `22:50:57` …and on the site: 200  
✅ `22:50:57` …Authelia not restarted (MainPID 161361)  

## Nobody was signed out

✅ `22:50:58` Authelia's MainPID is the one of before the first change  
✅ `22:50:58` Both sessions are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `104` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `104` |

ℹ️ `22:50:58` Cleaning up test resources...  
