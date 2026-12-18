# Lamaste E2E: 46 — Multi-domain relay: a customer on one domain (Three-VM)

> Started at `2026-12-18 22:45:15 UTC`


## Pre-flight

✅ `22:45:15` Onboarding is complete  
✅ `22:45:15` Agent test-agent is enrolled on the host  
✅ `22:45:15` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; two customers, members of B only

✅ `22:45:16` Domain lamaste-second.local added (201)  
✅ `22:45:16` …pending until activated  
✅ `22:45:16` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:45:16` …the one required record is auth.lamaste-second.local  
✅ `22:45:17` lamaste-second.local is active  
✅ `22:45:18` User e2e46-cust created, member of lamaste-second.local  
✅ `22:45:20` User e2e46-cust2 created, member of lamaste-second.local  
✅ `22:45:20` Both have a directory id  
✅ `22:45:20` e2e46-cust is a member of B alone  
✅ `22:45:20` A's member list does not hold e2e46-cust  
✅ `22:45:20` B's does  
✅ `22:45:20` A's rendered rules name no user  
✅ `22:45:21` users.yml gives e2e46-cust B's member group  
✅ `22:45:21` …never A's  

## An authenticated tunnel on A and on B; an Authelia-protected site on A

✅ `22:45:22` Tunnel e2e46a.test.lamaste.local (authenticated), carried by test-agent  
✅ `22:45:24` Tunnel e2e46b.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:45:28` Port 18461: the backend answers through chisel  
✅ `22:45:28` Port 18462: the backend answers through chisel  
✅ `22:45:30` Site e2e46site.test.lamaste.local, Authelia-protected  

## Signed in at auth.B: B's tunnel

✅ `22:45:32` e2e46-cust signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:45:34` e2e46-cust2 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:45:34` e2e46-cust on B's tunnel: 200  
✅ `22:45:34` …from its backend  
✅ `22:45:34` e2e46-cust2 on B's tunnel: 200  

## Signed in at auth.A with the same account: A refuses with a page

✅ `22:45:34` A's tunnel without a session: to A's sign-in page  
✅ `22:46:03` e2e46-cust signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:46:03` e2e46-cust on A's authenticated tunnel: 403  
✅ `22:46:03` …the domain refusal page  
✅ `22:46:03` …naming test.lamaste.local  
✅ `22:46:03` …never a redirect to a sign-in page (no login loop)  
✅ `22:46:03` …nothing of the tunnel  
✅ `22:46:03` …and the page names no user  
✅ `22:46:03` e2e46-cust on A's Authelia-protected site: 403  
✅ `22:46:03` …the refusal page names the site  
✅ `22:46:03` …and A  
✅ `22:46:03` …nothing of the site  
✅ `22:46:03` …never a redirect to a sign-in page  

## Gatekeeper's own check: its projection, not only Authelia

✅ `22:46:03` The projection held without e2e46-cust (Authelia's rules unchanged)  
✅ `22:46:03` …Authelia still admits e2e46-cust on B (B's member group in users.yml)  
✅ `22:46:03` e2e46-cust on B's tunnel: 403 — Gatekeeper refuses a user its projection holds no member of B  
✅ `22:46:04` …with the domain refusal page  
✅ `22:46:04` e2e46-cust2, still in the projection: 200  
✅ `22:46:07` No projection: e2e46-cust2 refused too (403) — Gatekeeper fails closed  
✅ `22:46:11` The panel's projection back: e2e46-cust let through again  

## A customer removed from B is refused there

✅ `22:46:11` e2e46-cust2 removed from B (by username)  
✅ `22:46:11` …the directory lists no domain for e2e46-cust2  
✅ `22:46:11` …nor does B's member list  
✅ `22:46:11` Audited: directory.membership.removed for B, by e2e46-cust2's directory id  
✅ `22:46:12` users.yml takes B's member group from e2e46-cust2  
✅ `22:46:12` …Authelia was not restarted (MainPID 140898)  
✅ `22:46:12` e2e46-cust2's session of before, on B's tunnel: refused (403) — no new sign-in  
✅ `22:46:12` e2e46-cust2, removed from B, on B's tunnel: 403  
✅ `22:46:12` …the domain refusal page  
✅ `22:46:12` …naming lamaste-second.local  
✅ `22:46:12` …never a redirect to a sign-in page (no login loop)  
✅ `22:46:12` …nothing of the tunnel  

## A customer deleted loses every membership, audited by id

✅ `22:46:12` e2e46-cust deleted  
✅ `22:46:12` Audited: directory.membership.removed for B, reason deleted, by directory id  
✅ `22:46:12` …no audit entry names the username  
✅ `22:46:12` B's member list holds e2e46-cust no more  
✅ `22:46:13` …nor does users.yml give anyone of that name a group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `64` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `64` |

ℹ️ `22:46:13` Cleaning up test resources...  
