# Lamaste E2E: 46 — Multi-domain relay: a customer on one domain (Three-VM)

> Started at `2026-12-19 09:21:42 UTC`


## Pre-flight

✅ `09:21:42` Onboarding is complete  
✅ `09:21:42` Agent test-agent is enrolled on the host  
✅ `09:21:42` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; two customers, members of B only

✅ `09:21:43` Domain lamaste-second.local added (201)  
✅ `09:21:43` …pending until activated  
✅ `09:21:43` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:21:43` …the one required record is auth.lamaste-second.local  
✅ `09:21:44` lamaste-second.local is active  
✅ `09:21:45` User e2e46-cust created, member of lamaste-second.local  
✅ `09:21:47` User e2e46-cust2 created, member of lamaste-second.local  
✅ `09:21:47` Both have a directory id  
✅ `09:21:47` e2e46-cust is a member of B alone  
✅ `09:21:47` A's member list does not hold e2e46-cust  
✅ `09:21:47` B's does  
✅ `09:21:48` A's rendered rules name no user  
✅ `09:21:48` users.yml gives e2e46-cust B's member group  
✅ `09:21:48` …never A's  

## An authenticated tunnel on A and on B; an Authelia-protected site on A

✅ `09:21:50` Tunnel e2e46a.test.lamaste.local (authenticated), carried by test-agent  
✅ `09:21:52` Tunnel e2e46b.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:21:56` Port 18461: the backend answers through chisel  
✅ `09:21:56` Port 18462: the backend answers through chisel  
✅ `09:21:58` Site e2e46site.test.lamaste.local, Authelia-protected  

## Signed in at auth.B: B's tunnel

✅ `09:22:01` e2e46-cust signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:22:02` e2e46-cust2 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:22:03` e2e46-cust on B's tunnel: 200  
✅ `09:22:03` …from its backend  
✅ `09:22:03` e2e46-cust2 on B's tunnel: 200  

## Signed in at auth.A with the same account: A refuses with a page

✅ `09:22:03` A's tunnel without a session: to A's sign-in page  
✅ `09:22:33` e2e46-cust signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:22:33` e2e46-cust on A's authenticated tunnel: 403  
✅ `09:22:33` …the domain refusal page  
✅ `09:22:33` …naming test.lamaste.local  
✅ `09:22:33` …never a redirect to a sign-in page (no login loop)  
✅ `09:22:33` …nothing of the tunnel  
✅ `09:22:33` …and the page names no user  
✅ `09:22:33` e2e46-cust on A's Authelia-protected site: 403  
✅ `09:22:33` …the refusal page names the site  
✅ `09:22:33` …and A  
✅ `09:22:33` …nothing of the site  
✅ `09:22:34` …never a redirect to a sign-in page  

## Gatekeeper's own check: its projection, not only Authelia

✅ `09:22:34` The projection held without e2e46-cust (Authelia's rules unchanged)  
✅ `09:22:34` …Authelia still admits e2e46-cust on B (B's member group in users.yml)  
✅ `09:22:34` e2e46-cust on B's tunnel: 403 — Gatekeeper refuses a user its projection holds no member of B  
✅ `09:22:34` …with the domain refusal page  
✅ `09:22:35` e2e46-cust2, still in the projection: 200  
✅ `09:22:38` No projection: e2e46-cust2 refused too (403) — Gatekeeper fails closed  
✅ `09:22:42` The panel's projection back: e2e46-cust let through again  

## A customer removed from B is refused there

✅ `09:22:42` e2e46-cust2 removed from B (by username)  
✅ `09:22:42` …the directory lists no domain for e2e46-cust2  
✅ `09:22:42` …nor does B's member list  
✅ `09:22:43` Audited: directory.membership.removed for B, by e2e46-cust2's directory id  
✅ `09:22:43` users.yml takes B's member group from e2e46-cust2  
✅ `09:22:43` …Authelia was not restarted (MainPID 138446)  
✅ `09:22:43` e2e46-cust2's session of before, on B's tunnel: refused (403) — no new sign-in  
✅ `09:22:43` e2e46-cust2, removed from B, on B's tunnel: 403  
✅ `09:22:43` …the domain refusal page  
✅ `09:22:43` …naming lamaste-second.local  
✅ `09:22:43` …never a redirect to a sign-in page (no login loop)  
✅ `09:22:43` …nothing of the tunnel  

## A customer deleted loses every membership, audited by id

✅ `09:22:44` e2e46-cust deleted  
✅ `09:22:44` Audited: directory.membership.removed for B, reason deleted, by directory id  
✅ `09:22:44` …no audit entry names the username  
✅ `09:22:44` B's member list holds e2e46-cust no more  
✅ `09:22:44` …nor does users.yml give anyone of that name a group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `64` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `64` |

ℹ️ `09:22:44` Cleaning up test resources...  
