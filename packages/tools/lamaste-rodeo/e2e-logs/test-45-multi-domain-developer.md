# Lamaste E2E: 45 — Multi-domain relay: a developer on two domains (Three-VM)

> Started at `2026-12-24 20:12:25 UTC`


## Pre-flight

✅ `20:12:25` Onboarding is complete  
✅ `20:12:26` Agent test-agent is enrolled on the host  
✅ `20:12:26` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B added, its DNS checked, activated

✅ `20:12:26` Domain lamaste-second.local added (201)  
✅ `20:12:26` …pending until activated  
✅ `20:12:27` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:12:27` …the one required record is auth.lamaste-second.local  
✅ `20:12:28` lamaste-second.local is active  
✅ `20:12:28` Authelia holds a session cookie for A (test.lamaste.local)  
✅ `20:12:28` …and one for B (lamaste-second.local)  
✅ `20:12:28` A is the primary domain  
✅ `20:12:29` B is not  

## A developer, member of A and B

✅ `20:12:30` User e2e45-dev created, member of test.lamaste.local and lamaste-second.local  
✅ `20:12:30` …one directory id for both domains  
✅ `20:12:30` GET /api/users lists e2e45-dev's domains: A and B  
✅ `20:12:30` A's member list holds e2e45-dev  
✅ `20:12:30` …and B's  
✅ `20:12:31` A and B each have a group key of their own  
✅ `20:12:31` B's rendered access rules admit B's member group  
✅ `20:12:31` …and name no user  
✅ `20:12:31` users.yml gives e2e45-dev A's member group  
✅ `20:12:31` …and B's  
✅ `20:12:31` …and end refusing everyone else  

## An authenticated tunnel on A and on B, a restricted one on B

✅ `20:12:33` Tunnel e2e45a.test.lamaste.local (authenticated), carried by test-agent  
✅ `20:12:34` Tunnel e2e45b.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:12:36` Tunnel e2e45r.lamaste-second.local (restricted), carried by test-agent  
✅ `20:12:40` Port 18451: the backend answers through chisel  
✅ `20:12:40` Port 18452: the backend answers through chisel  
✅ `20:12:41` Port 18453: the backend answers through chisel  

## Signed in at auth.A: A's tunnel; B sends them to auth.B

✅ `20:12:41` e2e45-dev's TOTP secret reset (one secret for every domain)  
✅ `20:12:42` e2e45-dev signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:12:43` A's authenticated tunnel: 200  
✅ `20:12:43` …from its backend  
✅ `20:12:43` B's tunnel without a session: to B's own sign-in page (auth.lamaste-second.local)  
✅ `20:12:43` …with A's session too: a browser never sends A's cookie to B  

## Signed in at auth.B with the same password and TOTP secret: B's tunnel

✅ `20:13:03` e2e45-dev signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:13:03` B's authenticated tunnel: 200  
✅ `20:13:03` …from its backend  
✅ `20:13:03` A's session still opens A  

## B's restricted tunnel: the access-request page, then a grant

✅ `20:13:03` Without a grant: 403  
✅ `20:13:03` …the access-request page (a member of B, not granted this tunnel)  
✅ `20:13:03` …nothing of the tunnel  
✅ `20:13:04` A grant for e2e45-dev on e2e45r.lamaste-second.local  
✅ `20:13:04` With the grant: 200  
✅ `20:13:04` B's restricted tunnel, granted: 200  
✅ `20:13:04` …from its backend  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `46` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `46` |

ℹ️ `20:13:04` Cleaning up test resources...  
