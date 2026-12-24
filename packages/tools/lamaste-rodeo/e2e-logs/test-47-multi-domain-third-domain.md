# Lamaste E2E: 47 — Multi-domain relay: a third domain changes nothing else (Three-VM)

> Started at `2026-12-24 20:13:47 UTC`


## Pre-flight

✅ `20:13:47` Onboarding is complete  
✅ `20:13:48` Agent test-agent is enrolled on the host  
✅ `20:13:48` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## A member of A, a member of B, a tunnel on each

✅ `20:13:48` Domain lamaste-second.local added (201)  
✅ `20:13:48` …pending until activated  
✅ `20:13:49` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:13:49` …the one required record is auth.lamaste-second.local  
✅ `20:13:50` lamaste-second.local is active  
✅ `20:13:51` User e2e47-a created, member of test.lamaste.local  
✅ `20:13:53` User e2e47-b created, member of lamaste-second.local  
✅ `20:13:53` Both have a directory id  
✅ `20:13:54` Tunnel e2e47a.test.lamaste.local (authenticated), carried by test-agent  
✅ `20:13:56` Tunnel e2e47b.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:14:00` Port 18471: the backend answers through chisel  
✅ `20:14:00` Port 18472: the backend answers through chisel  

## The snapshot: rules, members, reachability

✅ `20:14:01` A's rules admit A's member group  
✅ `20:14:01` B's rules admit B's member group  
✅ `20:14:01` …neither names a user  
✅ `20:14:01` users.yml gives e2e47-a A's member group  
✅ `20:14:01` …not B's  
✅ `20:14:01` users.yml gives e2e47-b B's member group  
✅ `20:14:02` …not A's  
✅ `20:14:04` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:14:05` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:14:32` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:14:34` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:14:34` Each reaches its own domain's tunnel and is refused on the other's  

## Domain C added and activated, with a member of its own and a tunnel

✅ `20:14:35` Domain lamaste-third.local added (201)  
✅ `20:14:35` …pending until activated  
✅ `20:14:35` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `20:14:35` …the one required record is auth.lamaste-third.local  
✅ `20:14:37` lamaste-third.local is active  
✅ `20:14:38` User e2e47-c created, member of lamaste-third.local  
✅ `20:14:38` e2e47-c has a directory id  
✅ `20:14:40` Tunnel e2e47c.lamaste-third.local (authenticated), carried by test-agent  
✅ `20:14:44` Port 18473: the backend answers through chisel  
✅ `20:14:44` Authelia holds a session cookie for C  

## A and B: the same rules, the same members, the same answers

✅ `20:14:44` A's rendered rules are byte-equal to the snapshot  
✅ `20:14:44` B's rendered rules are byte-equal to the snapshot  
✅ `20:14:44` A's member list is unchanged  
✅ `20:14:44` …and B's  
✅ `20:14:44` C has its one member  
✅ `20:14:45` e2e47-a's and e2e47-b's groups in users.yml are unchanged  
✅ `20:15:03` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:15:04` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:15:32` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:15:34` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:15:34` Signed in again: every request answers as before (a@e2e47a=200 a@e2e47b=403 b@e2e47a=403 b@e2e47b=200)  

## C's member: C's tunnel, refused on A and B

✅ `20:15:36` e2e47-c signed in at auth.lamaste-third.local (password, TOTP)  
✅ `20:16:02` e2e47-c signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:16:33` e2e47-c signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:16:33` e2e47-c on C's tunnel: 200  
✅ `20:16:33` …from its backend  
✅ `20:16:33` e2e47-c on A's tunnel: 403  
✅ `20:16:33` …the domain refusal page  
✅ `20:16:33` …naming test.lamaste.local  
✅ `20:16:33` …never a redirect to a sign-in page (no login loop)  
✅ `20:16:33` e2e47-c on B's tunnel: 403  
✅ `20:16:33` …the domain refusal page  
✅ `20:16:33` …naming lamaste-second.local  
✅ `20:16:33` …never a redirect to a sign-in page (no login loop)  
✅ `20:16:33` e2e47-a's session of A opens nothing on C: to C's own sign-in page  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `20:16:33` Cleaning up test resources...  
