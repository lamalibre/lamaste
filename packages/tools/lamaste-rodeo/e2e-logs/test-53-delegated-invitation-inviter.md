# Lamaste E2E: 53 — Delegated invitations: an inviter grants only what it may (Three-VM)

> Started at `2026-12-18 22:54:16 UTC`


## Pre-flight

✅ `22:54:16` Onboarding is complete  
✅ `22:54:16` Agent test-agent is enrolled on the host  
✅ `22:54:16` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:54:16` The agent VM's lamaste-agent has the apphost command  
✅ `22:54:16` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `22:54:17` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator, a viewer, an outsider (external members of B); a member of A alone

✅ `22:54:17` Domain lamaste-second.local added (201)  
✅ `22:54:17` …pending until activated  
✅ `22:54:18` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:54:18` …the one required record is auth.lamaste-second.local  
✅ `22:54:19` lamaste-second.local is active  
✅ `22:54:20` User e2e53-coord created, member of lamaste-second.local (external)  
✅ `22:54:22` User e2e53-viewer created, member of lamaste-second.local (external)  
✅ `22:54:23` User e2e53-outsider created, member of lamaste-second.local (external)  
✅ `22:54:24` User e2e53-mem-a created, member of test.lamaste.local  

## The plugin, with an inviting role, installed, approved, hosted, on B

✅ `22:54:25` Fixture built: @lamalibre/e2e-xinv-server (coordinator invites coordinator and viewer; web surface e2e53web)  
✅ `22:54:33` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `22:54:33` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:54:35` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:54:35.086Z"})  
✅ `22:54:35` …through its own OIDC client  
✅ `22:54:39` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:54:43` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `22:54:44` …approved  
✅ `22:54:44` …moved to B, before any surface  
✅ `22:54:54` …hosted on test-agent ()  
✅ `22:55:11` …its hosting is up  
✅ `22:55:11` …ready: its agent half's first complete sync ended at the head  
✅ `22:55:11` The approved block names what the coordinator may give  

## The policy: off until the administrator enables it, and only with a restricted web surface

✅ `22:55:11` A plugin nobody set a policy for: off, the defaults  
✅ `22:55:11` …its inviting role listed  
✅ `22:55:11` Enabling with no e-mail domain: 400  
✅ `22:55:11` Enabling with no web surface: 409  
✅ `22:55:11` …invitations_unavailable  
✅ `22:55:13` POST /api/plugins/e2e-xinv/web-surface {accessMode: authenticated}  
✅ `22:55:13` …the site e2e53web.lamaste-second.local, authenticated, on B  
✅ `22:55:14` …served  
✅ `22:55:14` Enabling on an authenticated web surface: 409 (it refuses external members)  
✅ `22:55:14` …it says why  
✅ `22:55:15` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `22:55:15` …the site e2e53web.lamaste-second.local, restricted, on B  
✅ `22:55:16` …served  

## The people: roles and the site's grant, as the administrator gives them

✅ `22:55:16` e2e53-coord entitled as coordinator  
✅ `22:55:16` e2e53-viewer entitled as viewer  
✅ `22:55:16` Granted site 731985c5-0a32-40e4-8be4-9f27da4b6c59 to user e2e53-coord  
✅ `22:55:17` Granted site 731985c5-0a32-40e4-8be4-9f27da4b6c59 to user e2e53-viewer  
✅ `22:55:17` The audience holds e2e53-coord as coordinator  
✅ `22:55:17` …and e2e53-viewer as viewer  
✅ `22:55:17` users.yml gives e2e53-coord the site's hostname as a group  
✅ `22:55:19` e2e53-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:55:21` e2e53-viewer signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:55:23` e2e53-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:55:25` e2e53-mem-a signed in at auth.lamaste-second.local (password, TOTP)  

## Off: the coordinator is refused until the policy is enabled

✅ `22:55:25` GET with the policy off: 403  
✅ `22:55:25` …invitations_unavailable (never why)  
✅ `22:55:25` Enabled, for addresses under example.test  
✅ `22:55:25` …available  

## The inviter's page on auth.<B>: its own origin, by hash, unframed

✅ `22:55:25` GET auth.<B>/invitations/e2e-xinv: 200  
✅ `22:55:25` …the stock inviter's page  
✅ `22:55:25` …nothing from a foreign host  
✅ `22:55:25` …the CSP names the served script's hash  
✅ `22:55:25` …and the served style's  
✅ `22:55:25` …nothing frames it  
✅ `22:55:25` …nothing else loads  
✅ `22:55:25` X-Frame-Options: DENY  
✅ `22:55:25` Cross-Origin-Opener-Policy: same-origin  
✅ `22:55:25` Referrer-Policy: same-origin (no-referrer would make a fetch POST send Origin: null)  
✅ `22:55:25` Cache-Control: no-store  

## Who may ask

✅ `22:55:25` No session: 401  
✅ `22:55:25` …JSON, never a redirect (the page sends the browser to sign in)  
✅ `22:55:25` e2e53-mem-a, a member of A alone: 403 at auth.<B>  
✅ `22:55:25` e2e53-outsider, external on B with no role and no site: 403  

## What the coordinator may give, and what the viewer may not

✅ `22:55:26` e2e53-coord: GET 200  
✅ `22:55:26` …the roles they may give, editor not among them  
✅ `22:55:26` …the bounds; none open  
✅ `22:55:26` …the way back to the plugin's site  
✅ `22:55:26` …never cached  
✅ `22:55:26` editor, which the coordinator may not give: 403  
✅ `22:55:26` …role_not_grantable  
✅ `22:55:26` A role that does not exist: 403  
✅ `22:55:26` An address under another domain: 400  
✅ `22:55:26` …email_domain_not_allowed  
✅ `22:55:26` A body naming anything else (groups): 400, strict  
✅ `22:55:26` e2e53-viewer, whose role invites nobody: 403  
✅ `22:55:26` …role_not_grantable  

## From nowhere but the sign-in host's page

✅ `22:55:26` A POST the plugin's own pages would send (Origin of its site, same-site): 403  
✅ `22:55:27` …its Origin alone: 403  
✅ `22:55:27` …a same-site fetch alone: 403  
✅ `22:55:27` …no Origin at all: 403  
✅ `22:55:27` The same POST on the plugin's own host makes nothing  
✅ `22:55:27` …no link  
✅ `22:55:27` …and a GET there reads nothing  
✅ `22:55:27` No invitation was made by any of those  

## An invitation: a link the inviter sends themselves

✅ `22:55:27` e2e53-coord invites ayse@example.test as viewer: 201  
✅ `22:55:27` …a link on the sign-in host, the token in its fragment  
✅ `22:55:27` The panel lists it with its inviter  
✅ `22:55:28` e2e53-coord sees their own, pending  
✅ `22:55:28` …one open  
✅ `22:55:28` e2e53-viewer sees none of it  

## The link opens on B's sign-in host alone

✅ `22:55:28` POST auth.<B>/api/invite/lookup: 200  
✅ `22:55:28` …what it is for and who invited, by display name  
✅ `22:55:28` …never the inviter's username  
✅ `22:55:28` auth.<A>: 404, as no invitation at all  
✅ `22:55:28` :9292, Host and X-Forwarded-Host naming auth.<B>: 404  
✅ `22:55:28` The panel vhost, X-Forwarded-Host naming auth.<B>: 404  
✅ `22:55:28` auth.<A>, X-Forwarded-Host naming auth.<B>: 404  
✅ `22:55:28` The token in a URL opens nothing: the path routes are gone  
✅ `22:55:28` …it says nothing of the invitation  
✅ `22:55:29` A token that was never made: 404  
✅ `22:55:29` The invitation page at /invite: 200 (the fragment never reaches the server)  
✅ `22:55:29` …its CSP names the served script's hash  
✅ `22:55:29` …no foreign script: the QR is the panel's  

## A username anything names is refused, with one answer

✅ `22:55:30` User e2e53-gone created, member of lamaste-second.local (external)  
✅ `22:55:31` Granted tunnel e2e53-a-restricted-tunnel to user e2e53-future  
✅ `22:55:32` e2e53-future, which a Gatekeeper grant names for a user still to come: 409  
✅ `22:55:32` …username_unavailable  
✅ `22:55:32` e2e53-gone, a removed user's: 409  
✅ `22:55:32` …the same answer, whatever named it  
✅ `22:55:32` e2e53-coord, a living user's: 409  
✅ `22:55:32` …the same answer  
✅ `22:55:32` The invitation stays pending; no name is held  

## Accepted: a new external member of B, with the one role and the site

✅ `22:55:34` POST auth.<B>/api/invite/accept: 200  
✅ `22:55:34` …e2e53-invitee, access complete, sent to the plugin's site  
✅ `22:55:34` …the QR, drawn by the panel  
✅ `22:55:34` …with its TOTP secret  
✅ `22:55:34` The directory holds them by id  
✅ `22:55:34` The invitation is accepted, complete; its copy of the address gone  
✅ `22:55:34` e2e53-invitee is an external member of B, of nothing else  
✅ `22:55:34` …no Authelia group  
✅ `22:55:35` users.yml gives them the site's hostname, as a grant does  
✅ `22:55:35` …and holds nothing else in users.yml  
✅ `22:55:35` Gatekeeper holds exactly the role and the site's grant  
✅ `22:55:35` …with the role asked for  
✅ `22:55:35` The audience holds them as viewer  
✅ `22:55:35` …and the agent half's projection: the plugin learned of them through the feed  
✅ `22:55:35` …with the role and the declared attributes  

## They reach the plugin

✅ `22:55:37` e2e53-invitee signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:55:37` e2e53-invitee: the shell, signed in with the factor the invitation gave  
✅ `22:55:37` …GET /api/e2e-xinv/app/echo 200  
✅ `22:55:37` …the agent half sees the directory's user and their role  

## One use

✅ `22:55:37` The link again: lookup 410  
✅ `22:55:37` …accept 410  

## The cap

✅ `22:55:37` The administrator lowers the cap to one open invitation  
✅ `22:55:37` One more for e2e53-coord: 201  
✅ `22:55:37` …a link on the sign-in host, the token in its fragment  
✅ `22:55:38` The next: 409  
✅ `22:55:38` …invitation_cap, the inviter's  
✅ `22:55:38` People by invitation capped at 2 (one joined, one open)  
✅ `22:55:38` The next: 409  
✅ `22:55:38` …invitation_cap, the plugin's  
✅ `22:55:38` e2e53-coord revokes their own pending one  

## Oversight: audited with no address, the administrators notified

✅ `22:55:38` invitation.created by the inviter's id, the address's domain alone  
✅ `22:55:38` invitation.accepted by id, with its inviter  
✅ `22:55:38` No audit entry holds an address  
✅ `22:55:38` The administrators were told someone joined, once  

## No token at rest or in a log

✅ `22:55:39` The token is in no journal of the panel or Gatekeeper  
✅ `22:55:39` …in no nginx log line but the one this spec's GET of the removed path made  
✅ `22:55:39` …and state.db does not hold it  
✅ `22:55:39` …anywhere in its bytes, its write-ahead log included  

## Nothing restarted Authelia

✅ `22:55:39` An invitation, its acceptance and a new user: Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `159` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `159` |

ℹ️ `22:55:39` Cleaning up test resources...  
