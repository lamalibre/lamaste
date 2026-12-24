# Lamaste E2E: 55 — Delegated invitations: revocation ends access (Three-VM)

> Started at `2026-12-24 20:27:24 UTC`


## Pre-flight

✅ `20:27:24` Onboarding is complete  
✅ `20:27:24` Agent test-agent is enrolled on the host  
✅ `20:27:24` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:27:25` The agent VM's lamaste-agent has the apphost command  
✅ `20:27:25` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:27:25` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; two coordinators; the plugin, its restricted web surface, invitations on

✅ `20:27:26` Domain lamaste-second.local added (201)  
✅ `20:27:26` …pending until activated  
✅ `20:27:26` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:27:26` …the one required record is auth.lamaste-second.local  
✅ `20:27:27` lamaste-second.local is active  
✅ `20:27:29` User e2e55-coord created, member of lamaste-second.local (external)  
✅ `20:27:30` User e2e55-coord2 created, member of lamaste-second.local (external)  
✅ `20:27:30` Fixture built: @lamalibre/e2e-xinv-server  
✅ `20:27:39` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `20:27:40` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:27:41` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:27:41.289Z"})  
✅ `20:27:41` …through its own OIDC client  
✅ `20:27:42` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:27:46` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `20:27:47` …approved  
✅ `20:27:47` …moved to B, before any surface  
✅ `20:27:57` …hosted on test-agent ()  
✅ `20:28:14` …its hosting is up  
✅ `20:28:14` …ready: its agent half's first complete sync ended at the head  
✅ `20:28:16` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `20:28:16` …the site e2e55web.lamaste-second.local, restricted, on B  
✅ `20:28:16` …served  
✅ `20:28:16` e2e55-coord entitled as coordinator  
✅ `20:28:17` e2e55-coord2 entitled as coordinator  
✅ `20:28:17` Granted site 96ff5553-2b9f-4819-8053-1cdd55a6738e to user e2e55-coord  
✅ `20:28:17` Granted site 96ff5553-2b9f-4819-8053-1cdd55a6738e to user e2e55-coord2  
✅ `20:28:18` The audience holds e2e55-coord  
✅ `20:28:18` …and e2e55-coord2  
✅ `20:28:18` Invitations enabled: two e-mail domains, 14 days  
✅ `20:28:20` e2e55-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:28:21` e2e55-coord2 signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter revokes their own; another inviter cannot

✅ `20:28:22` e2e55-coord invites a1: 201  
✅ `20:28:22` …a link on the sign-in host, the token in its fragment  
✅ `20:28:22` e2e55-coord2 revokes e2e55-coord's: 404, as none at all  
✅ `20:28:22` …it stays pending  
✅ `20:28:22` e2e55-coord revokes their own: 200  
✅ `20:28:22` …revoked, by the inviter  
✅ `20:28:22` The link: lookup 410  
✅ `20:28:23` …accept 410  
✅ `20:28:23` …no account  

## The administrator revokes any

✅ `20:28:23` e2e55-coord invites a2: 201  
✅ `20:28:23` …a link on the sign-in host, the token in its fragment  
✅ `20:28:23` DELETE /api/invitations/<id>: 200  
✅ `20:28:23` …revoked, the row kept  
✅ `20:28:23` …by the administrator  
✅ `20:28:23` The link: 410  

## Five refused acceptances lock a link

✅ `20:28:23` e2e55-coord invites a3: 201  
✅ `20:28:23` …a link on the sign-in host, the token in its fragment  
✅ `20:28:24` Refused username 1: 409  
✅ `20:28:24` Refused username 2: 409  
✅ `20:28:24` Refused username 3: 409  
✅ `20:28:24` Refused username 4: 409  
✅ `20:28:24` Four: still pending  
✅ `20:28:24` The fifth: 409  
✅ `20:28:25` …the link is locked  
✅ `20:28:25` A free username now: 410  
✅ `20:28:25` The inviter sees why  

## The policy: a domain removed, a shorter lifetime, turned off

✅ `20:28:25` e2e55-coord invites an address under the second domain: 201  
✅ `20:28:25` …a link on the sign-in host, the token in its fragment  
✅ `20:28:25` …and one under the first: 201  
✅ `20:28:25` …a link on the sign-in host, the token in its fragment  
✅ `20:28:25` The administrator removes client.example and shortens the lifetime to 2 days  
✅ `20:28:26` The invitation under the removed domain is revoked  
✅ `20:28:26` …its link 410  
✅ `20:28:26` The other stays pending  
✅ `20:28:26` …its expiry brought within the two days  
✅ `20:28:26` The policy turned off  
✅ `20:28:26` The open invitation is revoked  
✅ `20:28:26` …its link 410  
✅ `20:28:26` The inviter's API: 403  
✅ `20:28:27` On again  

## An invitee joins; their inviter loses the role

✅ `20:28:27` e2e55-coord2 invites c1: 201  
✅ `20:28:27` …a link on the sign-in host, the token in its fragment  
✅ `20:28:29` e2e55-first accepts  
✅ `20:28:29` users.yml gives e2e55-first the site's hostname  
✅ `20:28:31` e2e55-first signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:28:31` e2e55-first: the shell  

## The inviter's site grant goes: the role alone no longer invites

✅ `20:28:31` e2e55-coord2 invites c2, pending: 201  
✅ `20:28:31` …a link on the sign-in host, the token in its fragment  
✅ `20:28:32` e2e55-coord2's site grant revoked, the role left in place  
✅ `20:28:32` e2e55-coord2 on the inviter's API: 403  
✅ `20:28:32` Their open invitation cannot be accepted  
✅ `20:28:32` …revoked at the claim  
✅ `20:28:32` …no account  

## The inviter's role goes: their pending ones end; the person they invited stays (D1)

✅ `20:28:32` e2e55-coord invites d1, pending: 201  
✅ `20:28:32` …a link on the sign-in host, the token in its fragment  
✅ `20:28:32` e2e55-coord2's role removed  
✅ `20:28:32` e2e55-first, whom e2e55-coord2 invited, stays in the audience  
✅ `20:28:33` …and reaches the API  
✅ `20:28:33` …and the shell  
✅ `20:28:33` e2e55-coord's role removed  
✅ `20:28:33` Their pending invitation ends revoked (inviter_unentitled)  
✅ `20:28:33` …its link 410  
✅ `20:28:33` e2e55-coord entitled as coordinator  
✅ `20:28:34` e2e55-coord is a coordinator again  

## A chain: a coordinator invites a coordinator, who invites a viewer

✅ `20:28:34` e2e55-coord invites a coordinator: 201  
✅ `20:28:34` …a link on the sign-in host, the token in its fragment  
✅ `20:28:36` e2e55-chain accepts  
✅ `20:28:36` e2e55-chain is a coordinator  
✅ `20:28:36` users.yml gives e2e55-chain the site's hostname  
✅ `20:28:38` e2e55-chain signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:28:38` e2e55-chain invites a viewer: 201  
✅ `20:28:38` …a link on the sign-in host, the token in its fragment  
✅ `20:28:40` e2e55-leaf accepts  
✅ `20:28:40` users.yml gives e2e55-leaf the site's hostname  
✅ `20:28:42` e2e55-leaf signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:28:42` e2e55-leaf: the API  
✅ `20:28:42` e2e55-chain: the API  

## disable-invitees, transitive: both sessions end at once

✅ `20:28:43` POST /api/invitations/disable-invitees {transitive}: 200  
✅ `20:28:44` …the coordinator's invitee and theirs  
✅ `20:28:44` e2e55-leaf's session: 401 at once  
✅ `20:28:44` e2e55-chain's session: 401 at once  
✅ `20:28:45` e2e55-coord is untouched  
✅ `20:28:45` The directory holds e2e55-leaf disabled  
✅ `20:28:45` Audited invitation.invitees.disabled  

## A revocation racing an acceptance: 'marked' never leaves a working link

✅ `20:28:45` Race 1: an invitation: 201  
✅ `20:28:45` …a link on the sign-in host, the token in its fragment  
ℹ️ `20:28:45` Race 1: DELETE answered 202 marked  
✅ `20:28:52` Race 1: marked, and it ended revoked by the administrator  
✅ `20:28:59` …the link stays dead  
✅ `20:29:00` …it made no account  
✅ `20:29:00` Race 2: an invitation: 201  
✅ `20:29:00` …a link on the sign-in host, the token in its fragment  
ℹ️ `20:29:00` Race 2: DELETE answered 202 marked  
✅ `20:29:05` Race 2: marked, and it ended revoked by the administrator  
✅ `20:29:05` …the link stays dead  
✅ `20:29:05` …it made no account  
ℹ️ `20:29:05` A revocation landed on an acceptance under way 2 time(s)  
✅ `20:29:06` The races' invitees disabled (cleanup of who joined)  

## The web surface deleted: what named it ends

✅ `20:29:06` e2e55-coord invites f1: 201  
✅ `20:29:06` …a link on the sign-in host, the token in its fragment  
✅ `20:29:06` The web surface deleted  
✅ `20:29:06` The open invitation is revoked (surface_removed)  
✅ `20:29:06` …its link 410  

## Audited; nothing restarted Authelia

✅ `20:29:07` A revocation is audited once  
✅ `20:29:07` …with no address  
✅ `20:29:07` invitation.created holds no address  
✅ `20:29:07` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `141` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `141` |

ℹ️ `20:29:07` Cleaning up test resources...  
