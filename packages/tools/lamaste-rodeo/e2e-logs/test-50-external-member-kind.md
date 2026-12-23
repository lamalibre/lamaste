# Lamaste E2E: 50 — External members: changing the kind (Three-VM)

> Started at `2026-12-19 09:27:50 UTC`


## Pre-flight

✅ `09:27:50` Onboarding is complete  
✅ `09:27:51` Agent test-agent is enrolled on the host  
✅ `09:27:51` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domain B; a member, a member with an Authelia group, an external member

✅ `09:27:52` Domain lamaste-second.local added (201)  
✅ `09:27:52` …pending until activated  
✅ `09:27:52` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:27:52` …the one required record is auth.lamaste-second.local  
✅ `09:27:53` lamaste-second.local is active  
✅ `09:27:55` User e2e50-member created, member of lamaste-second.local  
✅ `09:27:56` User e2e50-grouped created, member of B, in the Authelia group e2e50team  
✅ `09:27:58` User e2e50-ext created, member of lamaste-second.local (external)  
✅ `09:27:58` Each has a directory id  

## An authenticated tunnel on B; its backend echoes the identity headers

✅ `09:28:00` Tunnel e2e50a.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:28:05` Port 18501: the backend answers through chisel  
✅ `09:28:05` B's rules name its group key  
✅ `09:28:05` users.yml gives e2e50-member B's member group  

## Signed in at auth.B; Authelia's MainPID from here on

✅ `09:28:07` e2e50-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:28:09` e2e50-grouped signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:28:09` Authelia runs (MainPID 162125)  
✅ `09:28:09` e2e50-member on B's authenticated tunnel: 200  
✅ `09:28:09` …from its backend  

## Lamaste's own groups: in users.yml, never shown, never passed on

✅ `09:28:09` users.yml gives e2e50-grouped B's member group beside e2e50team  
✅ `09:28:10` …and keeps e2e50team  
✅ `09:28:10` GET /api/users lists e2e50-grouped's groups as e2e50team alone  
✅ `09:28:10` …and no user's list holds a group of Lamaste's (lamaste:… or a hostname)  
✅ `09:28:10` e2e50-grouped on the tunnel's /e2e-headers: 200  
✅ `09:28:10` …the backend is told the user  
✅ `09:28:10` …and Remote-Groups: e2e50team alone  
✅ `09:28:10` …no group of Lamaste's reaches a backend  

## e2e50-member turned external: the same session is refused

✅ `09:28:10` PUT /api/domains/B/members/e2e50-member {kind: external}  
✅ `09:28:10` …GET /api/users: an external member of B  
✅ `09:28:11` users.yml gives e2e50-member B's external group  
✅ `09:28:11` …in place of the member group  
✅ `09:28:11` e2e50-member's session of before on the authenticated tunnel: 403 within 30 s  
✅ `09:28:11` e2e50-member, external, on the authenticated tunnel: 403  
✅ `09:28:11` …the access-request page  
✅ `09:28:11` …not the domain refusal  
✅ `09:28:11` …never a redirect to a sign-in page  
✅ `09:28:11` Audited: directory.membership.changed member → external, by directory id  
✅ `09:28:11` …Authelia not restarted  

## Turned back: let through again

✅ `09:28:11` PUT /api/domains/B/members/e2e50-member {kind: member}  
✅ `09:28:12` users.yml gives e2e50-member B's member group again  
✅ `09:28:12` e2e50-member's session of before: 200 again — no new sign-in  
✅ `09:28:12` Audited: and back, external → member  
✅ `09:28:12` …Authelia not restarted  

## Refusals: an Authelia group and an external membership

✅ `09:28:12` e2e50-grouped, in e2e50team, made external: 409 external_member_groups  
✅ `09:28:12` …still a member of B  
✅ `09:28:12` e2e50team given to e2e50-ext, an external member: 409 external_member_groups  
✅ `09:28:13` …users.yml gives e2e50-ext B's external group alone  
✅ `09:28:13` A group named like a hostname: 400 reserved_group  
✅ `09:28:13` …or like Lamaste's own (lamaste:m:<key>): 400 reserved_group  
✅ `09:28:13` e2e50-grouped's groups are unchanged  
✅ `09:28:13` Authelia's MainPID is the one of before the first change  
✅ `09:28:13` Both sessions of before are still signed in at auth.lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `54` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `54` |

ℹ️ `09:28:13` Cleaning up test resources...  
