# Lamaste E2E: 47 — Multi-domain relay: a third domain changes nothing else (Three-VM)

> Started at `2026-12-19 09:22:49 UTC`


## Pre-flight

✅ `09:22:49` Onboarding is complete  
✅ `09:22:50` Agent test-agent is enrolled on the host  
✅ `09:22:50` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## A member of A, a member of B, a tunnel on each

✅ `09:22:51` Domain lamaste-second.local added (201)  
✅ `09:22:51` …pending until activated  
✅ `09:22:51` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:22:51` …the one required record is auth.lamaste-second.local  
✅ `09:22:52` lamaste-second.local is active  
✅ `09:22:54` User e2e47-a created, member of test.lamaste.local  
✅ `09:22:56` User e2e47-b created, member of lamaste-second.local  
✅ `09:22:56` Both have a directory id  
✅ `09:22:57` Tunnel e2e47a.test.lamaste.local (authenticated), carried by test-agent  
✅ `09:22:59` Tunnel e2e47b.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:23:00` Port 18471: the backend answers through chisel  
✅ `09:23:04` Port 18472: the backend answers through chisel  

## The snapshot: rules, members, reachability

✅ `09:23:05` A's rules admit A's member group  
✅ `09:23:05` B's rules admit B's member group  
✅ `09:23:05` …neither names a user  
✅ `09:23:05` users.yml gives e2e47-a A's member group  
✅ `09:23:05` …not B's  
✅ `09:23:05` users.yml gives e2e47-b B's member group  
✅ `09:23:05` …not A's  
✅ `09:23:08` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:23:10` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:23:33` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:23:35` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:23:35` Each reaches its own domain's tunnel and is refused on the other's  

## Domain C added and activated, with a member of its own and a tunnel

✅ `09:23:36` Domain lamaste-third.local added (201)  
✅ `09:23:36` …pending until activated  
✅ `09:23:36` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `09:23:36` …the one required record is auth.lamaste-third.local  
✅ `09:23:37` lamaste-third.local is active  
✅ `09:23:39` User e2e47-c created, member of lamaste-third.local  
✅ `09:23:39` e2e47-c has a directory id  
✅ `09:23:41` Tunnel e2e47c.lamaste-third.local (authenticated), carried by test-agent  
✅ `09:23:45` Port 18473: the backend answers through chisel  
✅ `09:23:45` Authelia holds a session cookie for C  

## A and B: the same rules, the same members, the same answers

✅ `09:23:45` A's rendered rules are byte-equal to the snapshot  
✅ `09:23:45` B's rendered rules are byte-equal to the snapshot  
✅ `09:23:45` A's member list is unchanged  
✅ `09:23:45` …and B's  
✅ `09:23:45` C has its one member  
✅ `09:23:46` e2e47-a's and e2e47-b's groups in users.yml are unchanged  
✅ `09:24:03` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:24:05` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:24:33` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:24:35` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:24:35` Signed in again: every request answers as before (a@e2e47a=200 a@e2e47b=403 b@e2e47a=403 b@e2e47b=200)  

## C's member: C's tunnel, refused on A and B

✅ `09:24:37` e2e47-c signed in at auth.lamaste-third.local (password, TOTP)  
✅ `09:25:03` e2e47-c signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:25:32` e2e47-c signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:25:33` e2e47-c on C's tunnel: 200  
✅ `09:25:33` …from its backend  
✅ `09:25:33` e2e47-c on A's tunnel: 403  
✅ `09:25:33` …the domain refusal page  
✅ `09:25:33` …naming test.lamaste.local  
✅ `09:25:33` …never a redirect to a sign-in page (no login loop)  
✅ `09:25:33` e2e47-c on B's tunnel: 403  
✅ `09:25:33` …the domain refusal page  
✅ `09:25:33` …naming lamaste-second.local  
✅ `09:25:33` …never a redirect to a sign-in page (no login loop)  
✅ `09:25:33` e2e47-a's session of A opens nothing on C: to C's own sign-in page  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `09:25:33` Cleaning up test resources...  
