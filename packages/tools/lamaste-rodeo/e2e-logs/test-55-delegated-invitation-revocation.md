# Lamaste E2E: 55 — Delegated invitations: revocation ends access (Three-VM)

> Started at `2026-12-18 22:59:24 UTC`


## Pre-flight

✅ `22:59:24` Onboarding is complete  
✅ `22:59:24` Agent test-agent is enrolled on the host  
✅ `22:59:24` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:59:24` The agent VM's lamaste-agent has the apphost command  
✅ `22:59:24` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `22:59:25` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; two coordinators; the plugin, its restricted web surface, invitations on

✅ `22:59:25` Domain lamaste-second.local added (201)  
✅ `22:59:25` …pending until activated  
✅ `22:59:26` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:59:26` …the one required record is auth.lamaste-second.local  
✅ `22:59:27` lamaste-second.local is active  
✅ `22:59:28` User e2e55-coord created, member of lamaste-second.local (external)  
✅ `22:59:30` User e2e55-coord2 created, member of lamaste-second.local (external)  
✅ `22:59:30` Fixture built: @lamalibre/e2e-xinv-server  
✅ `22:59:39` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `22:59:39` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:59:40` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:59:40.611Z"})  
✅ `22:59:40` …through its own OIDC client  
✅ `22:59:41` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:59:45` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `22:59:46` …approved  
✅ `22:59:46` …moved to B, before any surface  
✅ `22:59:56` …hosted on test-agent ()  
✅ `23:00:13` …its hosting is up  
✅ `23:00:13` …ready: its agent half's first complete sync ended at the head  
✅ `23:00:15` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `23:00:15` …the site e2e55web.lamaste-second.local, restricted, on B  
✅ `23:00:15` …served  
✅ `23:00:15` e2e55-coord entitled as coordinator  
✅ `23:00:15` e2e55-coord2 entitled as coordinator  
✅ `23:00:16` Granted site 34d35ab0-c2c4-4236-936c-0a91979cd8b9 to user e2e55-coord  
✅ `23:00:16` Granted site 34d35ab0-c2c4-4236-936c-0a91979cd8b9 to user e2e55-coord2  
✅ `23:00:16` The audience holds e2e55-coord  
✅ `23:00:17` …and e2e55-coord2  
✅ `23:00:17` Invitations enabled: two e-mail domains, 14 days  
✅ `23:00:18` e2e55-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:00:20` e2e55-coord2 signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter revokes their own; another inviter cannot

✅ `23:00:21` e2e55-coord invites a1: 201  
✅ `23:00:21` …a link on the sign-in host, the token in its fragment  
✅ `23:00:21` e2e55-coord2 revokes e2e55-coord's: 404, as none at all  
✅ `23:00:21` …it stays pending  
✅ `23:00:21` e2e55-coord revokes their own: 200  
✅ `23:00:21` …revoked, by the inviter  
✅ `23:00:21` The link: lookup 410  
✅ `23:00:21` …accept 410  
✅ `23:00:21` …no account  

## The administrator revokes any

✅ `23:00:21` e2e55-coord invites a2: 201  
✅ `23:00:21` …a link on the sign-in host, the token in its fragment  
✅ `23:00:22` DELETE /api/invitations/<id>: 200  
✅ `23:00:22` …revoked, the row kept  
✅ `23:00:22` …by the administrator  
✅ `23:00:22` The link: 410  

## Five refused acceptances lock a link

✅ `23:00:22` e2e55-coord invites a3: 201  
✅ `23:00:22` …a link on the sign-in host, the token in its fragment  
✅ `23:00:22` Refused username 1: 409  
✅ `23:00:22` Refused username 2: 409  
✅ `23:00:22` Refused username 3: 409  
✅ `23:00:22` Refused username 4: 409  
✅ `23:00:23` Four: still pending  
✅ `23:00:23` The fifth: 409  
✅ `23:00:23` …the link is locked  
✅ `23:00:23` A free username now: 410  
✅ `23:00:23` The inviter sees why  

## The policy: a domain removed, a shorter lifetime, turned off

✅ `23:00:23` e2e55-coord invites an address under the second domain: 201  
✅ `23:00:23` …a link on the sign-in host, the token in its fragment  
✅ `23:00:23` …and one under the first: 201  
✅ `23:00:23` …a link on the sign-in host, the token in its fragment  
✅ `23:00:24` The administrator removes client.example and shortens the lifetime to 2 days  
✅ `23:00:24` The invitation under the removed domain is revoked  
✅ `23:00:24` …its link 410  
✅ `23:00:24` The other stays pending  
✅ `23:00:24` …its expiry brought within the two days  
✅ `23:00:24` The policy turned off  
✅ `23:00:24` The open invitation is revoked  
✅ `23:00:24` …its link 410  
✅ `23:00:25` The inviter's API: 403  
✅ `23:00:25` On again  

## An invitee joins; their inviter loses the role

✅ `23:00:25` e2e55-coord2 invites c1: 201  
✅ `23:00:25` …a link on the sign-in host, the token in its fragment  
✅ `23:00:27` e2e55-first accepts  
✅ `23:00:27` users.yml gives e2e55-first the site's hostname  
✅ `23:00:29` e2e55-first signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:00:29` e2e55-first: the shell  

## The inviter's site grant goes: the role alone no longer invites

✅ `23:00:29` e2e55-coord2 invites c2, pending: 201  
✅ `23:00:29` …a link on the sign-in host, the token in its fragment  
✅ `23:00:29` e2e55-coord2's site grant revoked, the role left in place  
✅ `23:00:29` e2e55-coord2 on the inviter's API: 403  
✅ `23:00:29` Their open invitation cannot be accepted  
✅ `23:00:30` …revoked at the claim  
✅ `23:00:30` …no account  

## The inviter's role goes: their pending ones end; the person they invited stays (D1)

✅ `23:00:30` e2e55-coord invites d1, pending: 201  
✅ `23:00:30` …a link on the sign-in host, the token in its fragment  
✅ `23:00:30` e2e55-coord2's role removed  
✅ `23:00:30` e2e55-first, whom e2e55-coord2 invited, stays in the audience  
✅ `23:00:30` …and reaches the API  
✅ `23:00:30` …and the shell  
✅ `23:00:30` e2e55-coord's role removed  
✅ `23:00:31` Their pending invitation ends revoked (inviter_unentitled)  
✅ `23:00:31` …its link 410  
✅ `23:00:31` e2e55-coord entitled as coordinator  
✅ `23:00:31` e2e55-coord is a coordinator again  

## A chain: a coordinator invites a coordinator, who invites a viewer

✅ `23:00:31` e2e55-coord invites a coordinator: 201  
✅ `23:00:31` …a link on the sign-in host, the token in its fragment  
✅ `23:00:33` e2e55-chain accepts  
✅ `23:00:33` e2e55-chain is a coordinator  
✅ `23:00:34` users.yml gives e2e55-chain the site's hostname  
✅ `23:00:35` e2e55-chain signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:00:35` e2e55-chain invites a viewer: 201  
✅ `23:00:35` …a link on the sign-in host, the token in its fragment  
✅ `23:00:37` e2e55-leaf accepts  
✅ `23:00:38` users.yml gives e2e55-leaf the site's hostname  
✅ `23:00:39` e2e55-leaf signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:00:39` e2e55-leaf: the API  
✅ `23:00:39` e2e55-chain: the API  

## disable-invitees, transitive: both sessions end at once

✅ `23:00:40` POST /api/invitations/disable-invitees {transitive}: 200  
✅ `23:00:40` …the coordinator's invitee and theirs  
✅ `23:00:40` e2e55-leaf's session: 401 at once  
✅ `23:00:41` e2e55-chain's session: 401 at once  
✅ `23:00:41` e2e55-coord is untouched  
✅ `23:00:41` The directory holds e2e55-leaf disabled  
✅ `23:00:41` Audited invitation.invitees.disabled  

## A revocation racing an acceptance: 'marked' never leaves a working link

✅ `23:00:41` Race 1: an invitation: 201  
✅ `23:00:41` …a link on the sign-in host, the token in its fragment  
ℹ️ `23:00:41` Race 1: DELETE answered 202 marked  
✅ `23:00:46` Race 1: marked, and it ended revoked by the administrator  
✅ `23:00:46` …the link stays dead  
✅ `23:00:46` …it made no account  
✅ `23:00:46` Race 2: an invitation: 201  
✅ `23:00:46` …a link on the sign-in host, the token in its fragment  
ℹ️ `23:00:47` Race 2: DELETE answered 202 marked  
✅ `23:00:51` Race 2: marked, and it ended revoked by the administrator  
✅ `23:00:51` …the link stays dead  
✅ `23:00:51` …it made no account  
ℹ️ `23:00:51` A revocation landed on an acceptance under way 2 time(s)  
✅ `23:00:51` The races' invitees disabled (cleanup of who joined)  

## The web surface deleted: what named it ends

✅ `23:00:51` e2e55-coord invites f1: 201  
✅ `23:00:51` …a link on the sign-in host, the token in its fragment  
✅ `23:00:52` The web surface deleted  
✅ `23:00:52` The open invitation is revoked (surface_removed)  
✅ `23:00:52` …its link 410  

## Audited; nothing restarted Authelia

✅ `23:00:52` A revocation is audited once  
✅ `23:00:52` …with no address  
✅ `23:00:52` invitation.created holds no address  
✅ `23:00:52` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `141` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `141` |

ℹ️ `23:00:52` Cleaning up test resources...  
