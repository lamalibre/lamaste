# Lamaste E2E: 47 — Multi-domain relay: a third domain changes nothing else (Three-VM)

> Started at `2026-12-18 22:46:18 UTC`


## Pre-flight

✅ `22:46:18` Onboarding is complete  
✅ `22:46:18` Agent test-agent is enrolled on the host  
✅ `22:46:18` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## A member of A, a member of B, a tunnel on each

✅ `22:46:19` Domain lamaste-second.local added (201)  
✅ `22:46:19` …pending until activated  
✅ `22:46:19` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:46:19` …the one required record is auth.lamaste-second.local  
✅ `22:46:20` lamaste-second.local is active  
✅ `22:46:22` User e2e47-a created, member of test.lamaste.local  
✅ `22:46:23` User e2e47-b created, member of lamaste-second.local  
✅ `22:46:23` Both have a directory id  
✅ `22:46:24` Tunnel e2e47a.test.lamaste.local (authenticated), carried by test-agent  
✅ `22:46:26` Tunnel e2e47b.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:46:30` Port 18471: the backend answers through chisel  
✅ `22:46:30` Port 18472: the backend answers through chisel  

## The snapshot: rules, members, reachability

✅ `22:46:31` A's rules admit A's member group  
✅ `22:46:31` B's rules admit B's member group  
✅ `22:46:31` …neither names a user  
✅ `22:46:31` users.yml gives e2e47-a A's member group  
✅ `22:46:31` …not B's  
✅ `22:46:31` users.yml gives e2e47-b B's member group  
✅ `22:46:31` …not A's  
✅ `22:46:34` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:46:35` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:47:03` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:47:04` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:47:05` Each reaches its own domain's tunnel and is refused on the other's  

## Domain C added and activated, with a member of its own and a tunnel

✅ `22:47:05` Domain lamaste-third.local added (201)  
✅ `22:47:05` …pending until activated  
✅ `22:47:05` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `22:47:05` …the one required record is auth.lamaste-third.local  
✅ `22:47:06` lamaste-third.local is active  
✅ `22:47:08` User e2e47-c created, member of lamaste-third.local  
✅ `22:47:08` e2e47-c has a directory id  
✅ `22:47:09` Tunnel e2e47c.lamaste-third.local (authenticated), carried by test-agent  
✅ `22:47:13` Port 18473: the backend answers through chisel  
✅ `22:47:13` Authelia holds a session cookie for C  

## A and B: the same rules, the same members, the same answers

✅ `22:47:13` A's rendered rules are byte-equal to the snapshot  
✅ `22:47:14` B's rendered rules are byte-equal to the snapshot  
✅ `22:47:14` A's member list is unchanged  
✅ `22:47:14` …and B's  
✅ `22:47:14` C has its one member  
✅ `22:47:14` e2e47-a's and e2e47-b's groups in users.yml are unchanged  
✅ `22:47:33` e2e47-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:47:35` e2e47-b signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:48:03` e2e47-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:48:05` e2e47-b signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:48:05` Signed in again: every request answers as before (a@e2e47a=200 a@e2e47b=403 b@e2e47a=403 b@e2e47b=200)  

## C's member: C's tunnel, refused on A and B

✅ `22:48:07` e2e47-c signed in at auth.lamaste-third.local (password, TOTP)  
✅ `22:48:32` e2e47-c signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:49:03` e2e47-c signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:49:03` e2e47-c on C's tunnel: 200  
✅ `22:49:03` …from its backend  
✅ `22:49:03` e2e47-c on A's tunnel: 403  
✅ `22:49:03` …the domain refusal page  
✅ `22:49:03` …naming test.lamaste.local  
✅ `22:49:03` …never a redirect to a sign-in page (no login loop)  
✅ `22:49:03` e2e47-c on B's tunnel: 403  
✅ `22:49:03` …the domain refusal page  
✅ `22:49:03` …naming lamaste-second.local  
✅ `22:49:03` …never a redirect to a sign-in page (no login loop)  
✅ `22:49:03` e2e47-a's session of A opens nothing on C: to C's own sign-in page  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `22:49:03` Cleaning up test resources...  
