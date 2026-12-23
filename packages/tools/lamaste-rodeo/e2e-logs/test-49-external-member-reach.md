# Lamaste E2E: 49 — External members: reach only what names them (Three-VM)

> Started at `2026-12-19 09:27:08 UTC`


## Pre-flight

✅ `09:27:08` Onboarding is complete  
✅ `09:27:09` Agent test-agent is enrolled on the host  
✅ `09:27:09` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member and an external member of B

✅ `09:27:09` Domain lamaste-second.local added (201)  
✅ `09:27:09` …pending until activated  
✅ `09:27:10` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:27:10` …the one required record is auth.lamaste-second.local  
✅ `09:27:11` lamaste-second.local is active  
✅ `09:27:13` User e2e49-member created, member of lamaste-second.local  
✅ `09:27:14` User e2e49-ext created, member of lamaste-second.local (external)  
✅ `09:27:14` Both have a directory id  
✅ `09:27:14` GET /api/users: e2e49-ext is an external member of B  
✅ `09:27:14` …e2e49-member a member  
✅ `09:27:15` B's member list marks e2e49-ext external  
✅ `09:27:15` GET /api/domains counts B's external members  

## An authenticated and a restricted tunnel on B; a protected site listing the member

✅ `09:27:17` Tunnel e2e49a.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:27:19` Tunnel e2e49r.lamaste-second.local (restricted), carried by test-agent  
✅ `09:27:23` Port 18491: the backend answers through chisel  
✅ `09:27:23` Port 18492: the backend answers through chisel  
✅ `09:27:26` Site e2e49site.lamaste-second.local, Authelia-protected  
✅ `09:27:26` …its listed users: e2e49-member  
✅ `09:27:27` B's rules name its group key  
✅ `09:27:27` …and a rule for B's external members  
✅ `09:27:27` …the site's rule names its group, never a user  
✅ `09:27:27` …no rule names a user  
✅ `09:27:28` users.yml gives e2e49-ext B's external group  
✅ `09:27:28` …never B's member group  
✅ `09:27:28` …and nothing else: no Authelia group, no host  
✅ `09:27:28` users.yml gives e2e49-member the site's group (listed)  

## Both signed in at auth.B; Authelia's MainPID from here on

✅ `09:27:30` e2e49-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:27:32` e2e49-ext signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:27:32` Authelia runs (MainPID 158953)  
✅ `09:27:32` After signing in, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `09:27:32` …from its backend  
✅ `09:27:33` …and on the site: 200  
✅ `09:27:33` …Authelia not restarted (MainPID 158953)  

## The authenticated tunnel refuses an external member

✅ `09:27:33` e2e49-ext on the authenticated tunnel: 403  
✅ `09:27:33` …the access-request page  
✅ `09:27:33` …not the domain refusal  
✅ `09:27:33` …never a redirect to a sign-in page  
✅ `09:27:33` …nothing of the tunnel  

## Authelia refuses on its own: the projection calls e2e49-ext a member

✅ `09:27:33` The projection held with e2e49-ext as a member (Gatekeeper would admit them)  
✅ `09:27:33` e2e49-ext on the authenticated tunnel: still 403 — Authelia's rules admit B's external group only on hosts named for them  
✅ `09:27:33` …nothing of the tunnel  
✅ `09:27:37` The panel's projection back: e2e49-ext: 403  
✅ `09:27:37` …the access-request page  
✅ `09:27:37` …not the domain refusal  
✅ `09:27:37` …never a redirect to a sign-in page  

## The restricted tunnel: a direct grant

✅ `09:27:37` e2e49-ext on the restricted tunnel without a grant: 403  
✅ `09:27:37` …the access-request page  
✅ `09:27:37` …not the domain refusal  
✅ `09:27:37` …never a redirect to a sign-in page  
✅ `09:27:38` Granted tunnel ee4a44bf-f804-429d-9d6c-37da291c67ec to user e2e49-ext  
✅ `09:27:38` users.yml gives e2e49-ext the tunnel's hostname as a group  
✅ `09:27:38` e2e49-ext, granted, on the restricted tunnel: 200 — the same session  
✅ `09:27:38` e2e49-ext on the restricted tunnel: 200  
✅ `09:27:38` …from its backend  
✅ `09:27:38` …still refused on the authenticated one: 403  
✅ `09:27:38` …the access-request page  
✅ `09:27:38` …not the domain refusal  
✅ `09:27:38` …never a redirect to a sign-in page  
✅ `09:27:39` After the grant, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `09:27:39` …from its backend  
✅ `09:27:39` …and on the site: 200  
✅ `09:27:39` …Authelia not restarted (MainPID 158953)  

## Revoked: refused again

✅ `09:27:39` The grant revoked  
✅ `09:27:39` users.yml takes the tunnel's group from e2e49-ext  
✅ `09:27:40` e2e49-ext on the restricted tunnel: 403 within 30 s  
✅ `09:27:40` …e2e49-ext, the grant revoked: 403  
✅ `09:27:40` …the access-request page  
✅ `09:27:40` …not the domain refusal  
✅ `09:27:40` …never a redirect to a sign-in page  
✅ `09:27:40` After the revocation, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `09:27:40` …from its backend  
✅ `09:27:40` …and on the site: 200  
✅ `09:27:40` …Authelia not restarted (MainPID 158953)  

## A grant to a Lamaste group

✅ `09:27:40` Lamaste group e2e49-team created  
✅ `09:27:40` …e2e49-ext its member  
✅ `09:27:41` Granted tunnel ee4a44bf-f804-429d-9d6c-37da291c67ec to group e2e49-team  
✅ `09:27:41` users.yml gives e2e49-ext the tunnel's group — through the Lamaste group  
✅ `09:27:41` …never the Lamaste group itself (it lives in Gatekeeper)  
✅ `09:27:41` e2e49-ext, in a granted Lamaste group, on the restricted tunnel: 200  
✅ `09:27:41` e2e49-ext leaves e2e49-team  
✅ `09:27:42` users.yml takes the tunnel's group from e2e49-ext  
✅ `09:27:42` e2e49-ext, no longer in the group: 403  
✅ `09:27:42` After the Lamaste group changes, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `09:27:42` …from its backend  
✅ `09:27:42` …and on the site: 200  
✅ `09:27:42` …Authelia not restarted (MainPID 158953)  

## The static site: only once its listed users name e2e49-ext

✅ `09:27:42` e2e49-ext on the site, not listed: 403  
✅ `09:27:42` …the refusal page names the site  
✅ `09:27:42` …nothing of the site  
✅ `09:27:42` …never a redirect to a sign-in page  
✅ `09:27:42` The site lists e2e49-member and e2e49-ext  
✅ `09:27:43` users.yml gives e2e49-ext the site's group  
✅ `09:27:43` …by the site's id, never its hostname  
✅ `09:27:43` e2e49-ext, listed, on the site: 200 — the same session  
✅ `09:27:43` …the site's page  
✅ `09:27:43` After the site's list, e2e49-member's session of before on the authenticated tunnel: 200  
✅ `09:27:43` …from its backend  
✅ `09:27:43` …and on the site: 200  
✅ `09:27:44` …Authelia not restarted (MainPID 158953)  

## Nobody was signed out

✅ `09:27:44` Authelia's MainPID is the one of before the first change  
✅ `09:27:44` Both sessions are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `104` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `104` |

ℹ️ `09:27:44` Cleaning up test resources...  
