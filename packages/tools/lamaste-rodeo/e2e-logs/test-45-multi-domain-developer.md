# Lamaste E2E: 45 — Multi-domain relay: a developer on two domains (Three-VM)

> Started at `2026-12-18 22:44:42 UTC`


## Pre-flight

✅ `22:44:42` Onboarding is complete  
✅ `22:44:43` Agent test-agent is enrolled on the host  
✅ `22:44:43` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B added, its DNS checked, activated

✅ `22:44:43` Domain lamaste-second.local added (201)  
✅ `22:44:43` …pending until activated  
✅ `22:44:43` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:44:43` …the one required record is auth.lamaste-second.local  
✅ `22:44:45` lamaste-second.local is active  
✅ `22:44:45` Authelia holds a session cookie for A (test.lamaste.local)  
✅ `22:44:45` …and one for B (lamaste-second.local)  
✅ `22:44:45` A is the primary domain  
✅ `22:44:45` B is not  

## A developer, member of A and B

✅ `22:44:46` User e2e45-dev created, member of test.lamaste.local and lamaste-second.local  
✅ `22:44:46` …one directory id for both domains  
✅ `22:44:46` GET /api/users lists e2e45-dev's domains: A and B  
✅ `22:44:47` A's member list holds e2e45-dev  
✅ `22:44:47` …and B's  
✅ `22:44:47` A and B each have a group key of their own  
✅ `22:44:47` B's rendered access rules admit B's member group  
✅ `22:44:47` …and name no user  
✅ `22:44:47` users.yml gives e2e45-dev A's member group  
✅ `22:44:47` …and B's  
✅ `22:44:48` …and end refusing everyone else  

## An authenticated tunnel on A and on B, a restricted one on B

✅ `22:44:49` Tunnel e2e45a.test.lamaste.local (authenticated), carried by test-agent  
✅ `22:44:50` Tunnel e2e45b.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:44:52` Tunnel e2e45r.lamaste-second.local (restricted), carried by test-agent  
✅ `22:44:56` Port 18451: the backend answers through chisel  
✅ `22:44:56` Port 18452: the backend answers through chisel  
✅ `22:44:56` Port 18453: the backend answers through chisel  

## Signed in at auth.A: A's tunnel; B sends them to auth.B

✅ `22:44:56` e2e45-dev's TOTP secret reset (one secret for every domain)  
✅ `22:44:58` e2e45-dev signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:44:58` A's authenticated tunnel: 200  
✅ `22:44:58` …from its backend  
✅ `22:44:58` B's tunnel without a session: to B's own sign-in page (auth.lamaste-second.local)  
✅ `22:44:58` …with A's session too: a browser never sends A's cookie to B  

## Signed in at auth.B with the same password and TOTP secret: B's tunnel

✅ `22:45:02` e2e45-dev signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:45:02` B's authenticated tunnel: 200  
✅ `22:45:02` …from its backend  
✅ `22:45:02` A's session still opens A  

## B's restricted tunnel: the access-request page, then a grant

✅ `22:45:03` Without a grant: 403  
✅ `22:45:03` …the access-request page (a member of B, not granted this tunnel)  
✅ `22:45:03` …nothing of the tunnel  
✅ `22:45:03` A grant for e2e45-dev on e2e45r.lamaste-second.local  
✅ `22:45:03` With the grant: 200  
✅ `22:45:03` B's restricted tunnel, granted: 200  
✅ `22:45:03` …from its backend  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `46` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `46` |

ℹ️ `22:45:03` Cleaning up test resources...  
