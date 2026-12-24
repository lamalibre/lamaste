# Lamaste E2E: 46 — Multi-domain relay: a customer on one domain (Three-VM)

> Started at `2026-12-24 20:13:11 UTC`


## Pre-flight

✅ `20:13:12` Onboarding is complete  
✅ `20:13:12` Agent test-agent is enrolled on the host  
✅ `20:13:12` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; two customers, members of B only

✅ `20:13:12` Domain lamaste-second.local added (201)  
✅ `20:13:12` …pending until activated  
✅ `20:13:13` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:13:13` …the one required record is auth.lamaste-second.local  
✅ `20:13:14` lamaste-second.local is active  
✅ `20:13:15` User e2e46-cust created, member of lamaste-second.local  
✅ `20:13:17` User e2e46-cust2 created, member of lamaste-second.local  
✅ `20:13:17` Both have a directory id  
✅ `20:13:17` e2e46-cust is a member of B alone  
✅ `20:13:17` A's member list does not hold e2e46-cust  
✅ `20:13:17` B's does  
✅ `20:13:17` A's rendered rules name no user  
✅ `20:13:18` users.yml gives e2e46-cust B's member group  
✅ `20:13:18` …never A's  

## An authenticated tunnel on A and on B; an Authelia-protected site on A

✅ `20:13:19` Tunnel e2e46a.test.lamaste.local (authenticated), carried by test-agent  
✅ `20:13:21` Tunnel e2e46b.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:13:25` Port 18461: the backend answers through chisel  
✅ `20:13:25` Port 18462: the backend answers through chisel  
✅ `20:13:26` Site e2e46site.test.lamaste.local, Authelia-protected  

## Signed in at auth.B: B's tunnel

✅ `20:13:29` e2e46-cust signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:13:30` e2e46-cust2 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:13:31` e2e46-cust on B's tunnel: 200  
✅ `20:13:31` …from its backend  
✅ `20:13:31` e2e46-cust2 on B's tunnel: 200  

## Signed in at auth.A with the same account: A refuses with a page

✅ `20:13:31` A's tunnel without a session: to A's sign-in page  
✅ `20:13:32` e2e46-cust signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:13:32` e2e46-cust on A's authenticated tunnel: 403  
✅ `20:13:32` …the domain refusal page  
✅ `20:13:32` …naming test.lamaste.local  
✅ `20:13:32` …never a redirect to a sign-in page (no login loop)  
✅ `20:13:32` …nothing of the tunnel  
✅ `20:13:32` …and the page names no user  
✅ `20:13:32` e2e46-cust on A's Authelia-protected site: 403  
✅ `20:13:33` …the refusal page names the site  
✅ `20:13:33` …and A  
✅ `20:13:33` …nothing of the site  
✅ `20:13:33` …never a redirect to a sign-in page  

## Gatekeeper's own check: its projection, not only Authelia

✅ `20:13:33` The projection held without e2e46-cust (Authelia's rules unchanged)  
✅ `20:13:33` …Authelia still admits e2e46-cust on B (B's member group in users.yml)  
✅ `20:13:33` e2e46-cust on B's tunnel: 403 — Gatekeeper refuses a user its projection holds no member of B  
✅ `20:13:33` …with the domain refusal page  
✅ `20:13:33` e2e46-cust2, still in the projection: 200  
✅ `20:13:37` No projection: e2e46-cust2 refused too (403) — Gatekeeper fails closed  
✅ `20:13:40` The panel's projection back: e2e46-cust let through again  

## A customer removed from B is refused there

✅ `20:13:41` e2e46-cust2 removed from B (by username)  
✅ `20:13:41` …the directory lists no domain for e2e46-cust2  
✅ `20:13:41` …nor does B's member list  
✅ `20:13:41` Audited: directory.membership.removed for B, by e2e46-cust2's directory id  
✅ `20:13:41` users.yml takes B's member group from e2e46-cust2  
✅ `20:13:41` …Authelia was not restarted (MainPID 136258)  
✅ `20:13:41` e2e46-cust2's session of before, on B's tunnel: refused (403) — no new sign-in  
✅ `20:13:42` e2e46-cust2, removed from B, on B's tunnel: 403  
✅ `20:13:42` …the domain refusal page  
✅ `20:13:42` …naming lamaste-second.local  
✅ `20:13:42` …never a redirect to a sign-in page (no login loop)  
✅ `20:13:42` …nothing of the tunnel  

## A customer deleted loses every membership, audited by id

✅ `20:13:42` e2e46-cust deleted  
✅ `20:13:42` Audited: directory.membership.removed for B, reason deleted, by directory id  
✅ `20:13:42` …no audit entry names the username  
✅ `20:13:42` B's member list holds e2e46-cust no more  
✅ `20:13:42` …nor does users.yml give anyone of that name a group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `64` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `64` |

ℹ️ `20:13:42` Cleaning up test resources...  
