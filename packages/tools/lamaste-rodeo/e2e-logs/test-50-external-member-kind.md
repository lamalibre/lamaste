# Lamaste E2E: 50 — External members: changing the kind (Three-VM)

> Started at `2026-12-18 22:51:04 UTC`


## Pre-flight

✅ `22:51:04` Onboarding is complete  
✅ `22:51:04` Agent test-agent is enrolled on the host  
✅ `22:51:04` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member, a member with an Authelia group, an external member

✅ `22:51:05` Domain lamaste-second.local added (201)  
✅ `22:51:05` …pending until activated  
✅ `22:51:05` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:51:05` …the one required record is auth.lamaste-second.local  
✅ `22:51:06` lamaste-second.local is active  
✅ `22:51:07` User e2e50-member created, member of lamaste-second.local  
✅ `22:51:10` User e2e50-grouped created, member of B, in the Authelia group e2e50team  
✅ `22:51:11` User e2e50-ext created, member of lamaste-second.local (external)  
✅ `22:51:11` Each has a directory id  

## An authenticated tunnel on B; its backend echoes the identity headers

✅ `22:51:13` Tunnel e2e50a.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:51:17` Port 18501: the backend answers through chisel  
✅ `22:51:17` B's rules name its group key  
✅ `22:51:17` users.yml gives e2e50-member B's member group  

## Signed in at auth.B; Authelia's MainPID from here on

✅ `22:51:19` e2e50-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:51:21` e2e50-grouped signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:51:21` Authelia runs (MainPID 164525)  
✅ `22:51:21` e2e50-member on B's authenticated tunnel: 200  
✅ `22:51:21` …from its backend  

## Lamaste's own groups: in users.yml, never shown, never passed on

✅ `22:51:21` users.yml gives e2e50-grouped B's member group beside e2e50team  
✅ `22:51:21` …and keeps e2e50team  
✅ `22:51:21` GET /api/users lists e2e50-grouped's groups as e2e50team alone  
✅ `22:51:21` …and no user's list holds a group of Lamaste's (lamaste:… or a hostname)  
✅ `22:51:22` e2e50-grouped on the tunnel's /e2e-headers: 200  
✅ `22:51:22` …the backend is told the user  
✅ `22:51:22` …and Remote-Groups: e2e50team alone  
✅ `22:51:22` …no group of Lamaste's reaches a backend  

## e2e50-member turned external: the same session is refused

✅ `22:51:22` PUT /api/domains/B/members/e2e50-member {kind: external}  
✅ `22:51:22` …GET /api/users: an external member of B  
✅ `22:51:22` users.yml gives e2e50-member B's external group  
✅ `22:51:22` …in place of the member group  
✅ `22:51:22` e2e50-member's session of before on the authenticated tunnel: 403 within 30 s  
✅ `22:51:22` e2e50-member, external, on the authenticated tunnel: 403  
✅ `22:51:22` …the access-request page  
✅ `22:51:22` …not the domain refusal  
✅ `22:51:22` …never a redirect to a sign-in page  
✅ `22:51:22` Audited: directory.membership.changed member → external, by directory id  
✅ `22:51:23` …Authelia not restarted  

## Turned back: let through again

✅ `22:51:23` PUT /api/domains/B/members/e2e50-member {kind: member}  
✅ `22:51:23` users.yml gives e2e50-member B's member group again  
✅ `22:51:23` e2e50-member's session of before: 200 again — no new sign-in  
✅ `22:51:23` Audited: and back, external → member  
✅ `22:51:23` …Authelia not restarted  

## Refusals: an Authelia group and an external membership

✅ `22:51:23` e2e50-grouped, in e2e50team, made external: 409 external_member_groups  
✅ `22:51:23` …still a member of B  
✅ `22:51:24` e2e50team given to e2e50-ext, an external member: 409 external_member_groups  
✅ `22:51:24` …users.yml gives e2e50-ext B's external group alone  
✅ `22:51:24` A group named like a hostname: 400 reserved_group  
✅ `22:51:24` …or like Lamaste's own (lamaste:m:<key>): 400 reserved_group  
✅ `22:51:24` e2e50-grouped's groups are unchanged  
✅ `22:51:24` Authelia's MainPID is the one of before the first change  
✅ `22:51:25` Both sessions of before are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `54` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `54` |

ℹ️ `22:51:25` Cleaning up test resources...  
