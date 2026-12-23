# Lamaste E2E: 55 — Delegated invitations: revocation ends access (Three-VM)

> Started at `2026-12-19 09:36:27 UTC`


## Pre-flight

✅ `09:36:27` Onboarding is complete  
✅ `09:36:27` Agent test-agent is enrolled on the host  
✅ `09:36:27` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:36:28` The agent VM's lamaste-agent has the apphost command  
✅ `09:36:28` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `09:36:28` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; two coordinators; the plugin, its restricted web surface, invitations on

✅ `09:36:29` Domain lamaste-second.local added (201)  
✅ `09:36:29` …pending until activated  
✅ `09:36:29` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:36:29` …the one required record is auth.lamaste-second.local  
✅ `09:36:31` lamaste-second.local is active  
✅ `09:36:32` User e2e55-coord created, member of lamaste-second.local (external)  
✅ `09:36:34` User e2e55-coord2 created, member of lamaste-second.local (external)  
✅ `09:36:34` Fixture built: @lamalibre/e2e-xinv-server  
✅ `09:36:43` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `09:36:43` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:36:44` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:36:44.731Z"})  
✅ `09:36:44` …through its own OIDC client  
✅ `09:36:45` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:36:50` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `09:36:50` …approved  
✅ `09:36:51` …moved to B, before any surface  
✅ `09:37:01` …hosted on test-agent ()  
✅ `09:37:21` …its hosting is up  
✅ `09:37:22` …ready: its agent half's first complete sync ended at the head  
✅ `09:37:24` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `09:37:24` …the site e2e55web.lamaste-second.local, restricted, on B  
✅ `09:37:24` …served  
✅ `09:37:25` e2e55-coord entitled as coordinator  
✅ `09:37:25` e2e55-coord2 entitled as coordinator  
✅ `09:37:25` Granted site e84d9638-f20a-4041-a404-71e4c301211c to user e2e55-coord  
✅ `09:37:26` Granted site e84d9638-f20a-4041-a404-71e4c301211c to user e2e55-coord2  
✅ `09:37:26` The audience holds e2e55-coord  
✅ `09:37:26` …and e2e55-coord2  
✅ `09:37:26` Invitations enabled: two e-mail domains, 14 days  
✅ `09:37:28` e2e55-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:37:30` e2e55-coord2 signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter revokes their own; another inviter cannot

✅ `09:37:31` e2e55-coord invites a1: 201  
✅ `09:37:31` …a link on the sign-in host, the token in its fragment  
✅ `09:37:31` e2e55-coord2 revokes e2e55-coord's: 404, as none at all  
✅ `09:37:31` …it stays pending  
✅ `09:37:31` e2e55-coord revokes their own: 200  
✅ `09:37:31` …revoked, by the inviter  
✅ `09:37:31` The link: lookup 410  
✅ `09:37:32` …accept 410  
✅ `09:37:32` …no account  

## The administrator revokes any

✅ `09:37:32` e2e55-coord invites a2: 201  
✅ `09:37:32` …a link on the sign-in host, the token in its fragment  
✅ `09:37:32` DELETE /api/invitations/<id>: 200  
✅ `09:37:32` …revoked, the row kept  
✅ `09:37:32` …by the administrator  
✅ `09:37:32` The link: 410  

## Five refused acceptances lock a link

✅ `09:37:33` e2e55-coord invites a3: 201  
✅ `09:37:33` …a link on the sign-in host, the token in its fragment  
✅ `09:37:33` Refused username 1: 409  
✅ `09:37:33` Refused username 2: 409  
✅ `09:37:33` Refused username 3: 409  
✅ `09:37:33` Refused username 4: 409  
✅ `09:37:33` Four: still pending  
✅ `09:37:33` The fifth: 409  
✅ `09:37:34` …the link is locked  
✅ `09:37:34` A free username now: 410  
✅ `09:37:34` The inviter sees why  

## The policy: a domain removed, a shorter lifetime, turned off

✅ `09:37:34` e2e55-coord invites an address under the second domain: 201  
✅ `09:37:34` …a link on the sign-in host, the token in its fragment  
✅ `09:37:34` …and one under the first: 201  
✅ `09:37:34` …a link on the sign-in host, the token in its fragment  
✅ `09:37:35` The administrator removes client.example and shortens the lifetime to 2 days  
✅ `09:37:35` The invitation under the removed domain is revoked  
✅ `09:37:35` …its link 410  
✅ `09:37:35` The other stays pending  
✅ `09:37:35` …its expiry brought within the two days  
✅ `09:37:36` The policy turned off  
✅ `09:37:36` The open invitation is revoked  
✅ `09:37:36` …its link 410  
✅ `09:37:36` The inviter's API: 403  
✅ `09:37:36` On again  

## An invitee joins; their inviter loses the role

✅ `09:37:36` e2e55-coord2 invites c1: 201  
✅ `09:37:36` …a link on the sign-in host, the token in its fragment  
✅ `09:37:38` e2e55-first accepts  
✅ `09:37:39` users.yml gives e2e55-first the site's hostname  
✅ `09:37:40` e2e55-first signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:37:41` e2e55-first: the shell  

## The inviter's site grant goes: the role alone no longer invites

✅ `09:37:41` e2e55-coord2 invites c2, pending: 201  
✅ `09:37:41` …a link on the sign-in host, the token in its fragment  
✅ `09:37:41` e2e55-coord2's site grant revoked, the role left in place  
✅ `09:37:41` e2e55-coord2 on the inviter's API: 403  
✅ `09:37:41` Their open invitation cannot be accepted  
✅ `09:37:41` …revoked at the claim  
✅ `09:37:42` …no account  

## The inviter's role goes: their pending ones end; the person they invited stays (D1)

✅ `09:37:42` e2e55-coord invites d1, pending: 201  
✅ `09:37:42` …a link on the sign-in host, the token in its fragment  
✅ `09:37:42` e2e55-coord2's role removed  
✅ `09:37:42` e2e55-first, whom e2e55-coord2 invited, stays in the audience  
✅ `09:37:42` …and reaches the API  
✅ `09:37:42` …and the shell  
✅ `09:37:42` e2e55-coord's role removed  
✅ `09:37:43` Their pending invitation ends revoked (inviter_unentitled)  
✅ `09:37:43` …its link 410  
✅ `09:37:43` e2e55-coord entitled as coordinator  
✅ `09:37:43` e2e55-coord is a coordinator again  

## A chain: a coordinator invites a coordinator, who invites a viewer

✅ `09:37:43` e2e55-coord invites a coordinator: 201  
✅ `09:37:43` …a link on the sign-in host, the token in its fragment  
✅ `09:37:45` e2e55-chain accepts  
✅ `09:37:46` e2e55-chain is a coordinator  
✅ `09:37:46` users.yml gives e2e55-chain the site's hostname  
✅ `09:37:47` e2e55-chain signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:37:48` e2e55-chain invites a viewer: 201  
✅ `09:37:48` …a link on the sign-in host, the token in its fragment  
✅ `09:37:50` e2e55-leaf accepts  
✅ `09:37:50` users.yml gives e2e55-leaf the site's hostname  
✅ `09:37:52` e2e55-leaf signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:37:52` e2e55-leaf: the API  
✅ `09:37:52` e2e55-chain: the API  

## disable-invitees, transitive: both sessions end at once

✅ `09:37:53` POST /api/invitations/disable-invitees {transitive}: 200  
✅ `09:37:53` …the coordinator's invitee and theirs  
✅ `09:37:53` e2e55-leaf's session: 401 at once  
✅ `09:37:53` e2e55-chain's session: 401 at once  
✅ `09:37:54` e2e55-coord is untouched  
✅ `09:37:54` The directory holds e2e55-leaf disabled  
✅ `09:37:54` Audited invitation.invitees.disabled  

## A revocation racing an acceptance: 'marked' never leaves a working link

✅ `09:37:54` Race 1: an invitation: 201  
✅ `09:37:54` …a link on the sign-in host, the token in its fragment  
ℹ️ `09:37:54` Race 1: DELETE answered 202 marked  
✅ `09:37:59` Race 1: marked, and it ended revoked by the administrator  
✅ `09:37:59` …the link stays dead  
✅ `09:37:59` …it made no account  
✅ `09:37:59` Race 2: an invitation: 201  
✅ `09:37:59` …a link on the sign-in host, the token in its fragment  
ℹ️ `09:38:00` Race 2: DELETE answered 202 marked  
✅ `09:38:04` Race 2: marked, and it ended revoked by the administrator  
✅ `09:38:04` …the link stays dead  
✅ `09:38:04` …it made no account  
ℹ️ `09:38:04` A revocation landed on an acceptance under way 2 time(s)  
✅ `09:38:05` The races' invitees disabled (cleanup of who joined)  

## The web surface deleted: what named it ends

✅ `09:38:05` e2e55-coord invites f1: 201  
✅ `09:38:05` …a link on the sign-in host, the token in its fragment  
✅ `09:38:05` The web surface deleted  
✅ `09:38:05` The open invitation is revoked (surface_removed)  
✅ `09:38:05` …its link 410  

## Audited; nothing restarted Authelia

✅ `09:38:05` A revocation is audited once  
✅ `09:38:06` …with no address  
✅ `09:38:06` invitation.created holds no address  
✅ `09:38:06` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `141` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `141` |

ℹ️ `09:38:06` Cleaning up test resources...  
