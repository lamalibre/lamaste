# Lamaste E2E: 50 — External members: changing the kind (Three-VM)

> Started at `2026-12-24 20:18:56 UTC`


## Pre-flight

✅ `20:18:56` Onboarding is complete  
✅ `20:18:56` Agent test-agent is enrolled on the host  
✅ `20:18:56` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member, a member with an Authelia group, an external member

✅ `20:18:57` Domain lamaste-second.local added (201)  
✅ `20:18:57` …pending until activated  
✅ `20:18:57` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:18:57` …the one required record is auth.lamaste-second.local  
✅ `20:18:58` lamaste-second.local is active  
✅ `20:19:00` User e2e50-member created, member of lamaste-second.local  
✅ `20:19:01` User e2e50-grouped created, member of B, in the Authelia group e2e50team  
✅ `20:19:03` User e2e50-ext created, member of lamaste-second.local (external)  
✅ `20:19:03` Each has a directory id  

## An authenticated tunnel on B; its backend echoes the identity headers

✅ `20:19:05` Tunnel e2e50a.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:19:09` Port 18501: the backend answers through chisel  
✅ `20:19:09` B's rules name its group key  
✅ `20:19:09` users.yml gives e2e50-member B's member group  

## Signed in at auth.B; Authelia's MainPID from here on

✅ `20:19:11` e2e50-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:19:13` e2e50-grouped signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:19:13` Authelia runs (MainPID 159589)  
✅ `20:19:13` e2e50-member on B's authenticated tunnel: 200  
✅ `20:19:13` …from its backend  

## Lamaste's own groups: in users.yml, never shown, never passed on

✅ `20:19:13` users.yml gives e2e50-grouped B's member group beside e2e50team  
✅ `20:19:13` …and keeps e2e50team  
✅ `20:19:14` GET /api/users lists e2e50-grouped's groups as e2e50team alone  
✅ `20:19:14` …and no user's list holds a group of Lamaste's (lamaste:… or a hostname)  
✅ `20:19:14` e2e50-grouped on the tunnel's /e2e-headers: 200  
✅ `20:19:14` …the backend is told the user  
✅ `20:19:14` …and Remote-Groups: e2e50team alone  
✅ `20:19:14` …no group of Lamaste's reaches a backend  

## e2e50-member turned external: the same session is refused

✅ `20:19:14` PUT /api/domains/B/members/e2e50-member {kind: external}  
✅ `20:19:14` …GET /api/users: an external member of B  
✅ `20:19:14` users.yml gives e2e50-member B's external group  
✅ `20:19:14` …in place of the member group  
✅ `20:19:15` e2e50-member's session of before on the authenticated tunnel: 403 within 30 s  
✅ `20:19:15` e2e50-member, external, on the authenticated tunnel: 403  
✅ `20:19:15` …the access-request page  
✅ `20:19:15` …not the domain refusal  
✅ `20:19:15` …never a redirect to a sign-in page  
✅ `20:19:15` Audited: directory.membership.changed member → external, by directory id  
✅ `20:19:15` …Authelia not restarted  

## Turned back: let through again

✅ `20:19:15` PUT /api/domains/B/members/e2e50-member {kind: member}  
✅ `20:19:15` users.yml gives e2e50-member B's member group again  
✅ `20:19:15` e2e50-member's session of before: 200 again — no new sign-in  
✅ `20:19:15` Audited: and back, external → member  
✅ `20:19:15` …Authelia not restarted  

## Refusals: an Authelia group and an external membership

✅ `20:19:16` e2e50-grouped, in e2e50team, made external: 409 external_member_groups  
✅ `20:19:16` …still a member of B  
✅ `20:19:16` e2e50team given to e2e50-ext, an external member: 409 external_member_groups  
✅ `20:19:16` …users.yml gives e2e50-ext B's external group alone  
✅ `20:19:16` A group named like a hostname: 400 reserved_group  
✅ `20:19:16` …or like Lamaste's own (lamaste:m:<key>): 400 reserved_group  
✅ `20:19:16` e2e50-grouped's groups are unchanged  
✅ `20:19:16` Authelia's MainPID is the one of before the first change  
✅ `20:19:17` Both sessions of before are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `54` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `54` |

ℹ️ `20:19:17` Cleaning up test resources...  
