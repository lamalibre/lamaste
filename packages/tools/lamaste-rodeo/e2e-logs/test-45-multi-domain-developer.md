# Lamaste E2E: 45 — Multi-domain relay: a developer on two domains (Three-VM)

> Started at `2026-12-19 09:20:45 UTC`


## Pre-flight

✅ `09:20:45` Onboarding is complete  
✅ `09:20:45` Agent test-agent is enrolled on the host  
✅ `09:20:45` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B added, its DNS checked, activated

✅ `09:20:46` Domain lamaste-second.local added (201)  
✅ `09:20:46` …pending until activated  
✅ `09:20:46` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:20:46` …the one required record is auth.lamaste-second.local  
✅ `09:20:47` lamaste-second.local is active  
✅ `09:20:48` Authelia holds a session cookie for A (test.lamaste.local)  
✅ `09:20:48` …and one for B (lamaste-second.local)  
✅ `09:20:48` A is the primary domain  
✅ `09:20:48` B is not  

## A developer, member of A and B

✅ `09:20:50` User e2e45-dev created, member of test.lamaste.local and lamaste-second.local  
✅ `09:20:50` …one directory id for both domains  
✅ `09:20:50` GET /api/users lists e2e45-dev's domains: A and B  
✅ `09:20:50` A's member list holds e2e45-dev  
✅ `09:20:50` …and B's  
✅ `09:20:50` A and B each have a group key of their own  
✅ `09:20:51` B's rendered access rules admit B's member group  
✅ `09:20:51` …and name no user  
✅ `09:20:51` users.yml gives e2e45-dev A's member group  
✅ `09:20:51` …and B's  
✅ `09:20:51` …and end refusing everyone else  

## An authenticated tunnel on A and on B, a restricted one on B

✅ `09:20:53` Tunnel e2e45a.test.lamaste.local (authenticated), carried by test-agent  
✅ `09:20:55` Tunnel e2e45b.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:20:56` Tunnel e2e45r.lamaste-second.local (restricted), carried by test-agent  
✅ `09:21:01` Port 18451: the backend answers through chisel  
✅ `09:21:01` Port 18452: the backend answers through chisel  
✅ `09:21:01` Port 18453: the backend answers through chisel  

## Signed in at auth.A: A's tunnel; B sends them to auth.B

✅ `09:21:02` e2e45-dev's TOTP secret reset (one secret for every domain)  
✅ `09:21:03` e2e45-dev signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:21:04` A's authenticated tunnel: 200  
✅ `09:21:04` …from its backend  
✅ `09:21:04` B's tunnel without a session: to B's own sign-in page (auth.lamaste-second.local)  
✅ `09:21:04` …with A's session too: a browser never sends A's cookie to B  

## Signed in at auth.B with the same password and TOTP secret: B's tunnel

✅ `09:21:33` e2e45-dev signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:21:33` B's authenticated tunnel: 200  
✅ `09:21:33` …from its backend  
✅ `09:21:33` A's session still opens A  

## B's restricted tunnel: the access-request page, then a grant

✅ `09:21:33` Without a grant: 403  
✅ `09:21:33` …the access-request page (a member of B, not granted this tunnel)  
✅ `09:21:33` …nothing of the tunnel  
✅ `09:21:34` A grant for e2e45-dev on e2e45r.lamaste-second.local  
✅ `09:21:34` With the grant: 200  
✅ `09:21:34` B's restricted tunnel, granted: 200  
✅ `09:21:34` …from its backend  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `46` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `46` |

ℹ️ `09:21:34` Cleaning up test resources...  
