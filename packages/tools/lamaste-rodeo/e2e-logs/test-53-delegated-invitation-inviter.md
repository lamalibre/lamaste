# Lamaste E2E: 53 — Delegated invitations: an inviter grants only what it may (Three-VM)

> Started at `2026-12-24 20:22:22 UTC`


## Pre-flight

✅ `20:22:22` Onboarding is complete  
✅ `20:22:22` Agent test-agent is enrolled on the host  
✅ `20:22:23` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:22:23` The agent VM's lamaste-agent has the apphost command  
✅ `20:22:23` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:22:23` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator, a viewer, an outsider (external members of B); a member of A alone

✅ `20:22:24` Domain lamaste-second.local added (201)  
✅ `20:22:24` …pending until activated  
✅ `20:22:24` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:22:24` …the one required record is auth.lamaste-second.local  
✅ `20:22:25` lamaste-second.local is active  
✅ `20:22:27` User e2e53-coord created, member of lamaste-second.local (external)  
✅ `20:22:28` User e2e53-viewer created, member of lamaste-second.local (external)  
✅ `20:22:30` User e2e53-outsider created, member of lamaste-second.local (external)  
✅ `20:22:31` User e2e53-mem-a created, member of test.lamaste.local  

## The plugin, with an inviting role, installed, approved, hosted, on B

✅ `20:22:32` Fixture built: @lamalibre/e2e-xinv-server (coordinator invites coordinator and viewer; web surface e2e53web)  
✅ `20:22:40` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `20:22:40` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:22:42` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:22:42.019Z"})  
✅ `20:22:42` …through its own OIDC client  
✅ `20:22:46` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:22:50` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `20:22:51` …approved  
✅ `20:22:51` …moved to B, before any surface  
✅ `20:23:01` …hosted on test-agent ()  
✅ `20:23:21` …its hosting is up  
✅ `20:23:21` …ready: its agent half's first complete sync ended at the head  
✅ `20:23:21` The approved block names what the coordinator may give  

## The policy: off until the administrator enables it, and only with a restricted web surface

✅ `20:23:21` A plugin nobody set a policy for: off, the defaults  
✅ `20:23:21` …its inviting role listed  
✅ `20:23:21` Enabling with no e-mail domain: 400  
✅ `20:23:22` Enabling with no web surface: 409  
✅ `20:23:22` …invitations_unavailable  
✅ `20:23:24` POST /api/plugins/e2e-xinv/web-surface {accessMode: authenticated}  
✅ `20:23:24` …the site e2e53web.lamaste-second.local, authenticated, on B  
✅ `20:23:24` …served  
✅ `20:23:24` Enabling on an authenticated web surface: 409 (it refuses external members)  
✅ `20:23:24` …it says why  
✅ `20:23:26` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `20:23:26` …the site e2e53web.lamaste-second.local, restricted, on B  
✅ `20:23:26` …served  

## The people: roles and the site's grant, as the administrator gives them

✅ `20:23:26` e2e53-coord entitled as coordinator  
✅ `20:23:27` e2e53-viewer entitled as viewer  
✅ `20:23:27` Granted site 03fe3db0-f182-4376-a8a5-832aa6379fa1 to user e2e53-coord  
✅ `20:23:28` Granted site 03fe3db0-f182-4376-a8a5-832aa6379fa1 to user e2e53-viewer  
✅ `20:23:28` The audience holds e2e53-coord as coordinator  
✅ `20:23:28` …and e2e53-viewer as viewer  
✅ `20:23:28` users.yml gives e2e53-coord the site's hostname as a group  
✅ `20:23:30` e2e53-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:23:32` e2e53-viewer signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:23:34` e2e53-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:23:35` e2e53-mem-a signed in at auth.lamaste-second.local (password, TOTP)  

## Off: the coordinator is refused until the policy is enabled

✅ `20:23:36` GET with the policy off: 403  
✅ `20:23:36` …invitations_unavailable (never why)  
✅ `20:23:36` Enabled, for addresses under example.test  
✅ `20:23:36` …available  

## The inviter's page on auth.<B>: its own origin, by hash, unframed

✅ `20:23:36` GET auth.<B>/invitations/e2e-xinv: 200  
✅ `20:23:36` …the stock inviter's page  
✅ `20:23:36` …nothing from a foreign host  
✅ `20:23:36` …the CSP names the served script's hash  
✅ `20:23:36` …and the served style's  
✅ `20:23:36` …nothing frames it  
✅ `20:23:36` …nothing else loads  
✅ `20:23:36` X-Frame-Options: DENY  
✅ `20:23:36` Cross-Origin-Opener-Policy: same-origin  
✅ `20:23:36` Referrer-Policy: same-origin (no-referrer would make a fetch POST send Origin: null)  
✅ `20:23:36` Cache-Control: no-store  

## Who may ask

✅ `20:23:37` No session: 401  
✅ `20:23:37` …JSON, never a redirect (the page sends the browser to sign in)  
✅ `20:23:42` e2e53-mem-a, a member of A alone: 403 at auth.<B>  
✅ `20:23:47` e2e53-outsider, external on B with no role and no site: 403  

## What the coordinator may give, and what the viewer may not

✅ `20:23:47` e2e53-coord: GET 200  
✅ `20:23:47` …the roles they may give, editor not among them  
✅ `20:23:47` …the bounds; none open  
✅ `20:23:47` …the way back to the plugin's site  
✅ `20:23:47` …never cached  
✅ `20:23:47` editor, which the coordinator may not give: 403  
✅ `20:23:47` …role_not_grantable  
✅ `20:23:48` A role that does not exist: 403  
✅ `20:23:48` An address under another domain: 400  
✅ `20:23:48` …email_domain_not_allowed  
✅ `20:23:48` A body naming anything else (groups): 400, strict  
✅ `20:23:48` e2e53-viewer, whose role invites nobody: 403  
✅ `20:23:48` …role_not_grantable  

## From nowhere but the sign-in host's page

✅ `20:23:48` A POST the plugin's own pages would send (Origin of its site, same-site): 403  
✅ `20:23:48` …its Origin alone: 403  
✅ `20:23:48` …a same-site fetch alone: 403  
✅ `20:23:48` …no Origin at all: 403  
✅ `20:23:49` The same POST on the plugin's own host makes nothing  
✅ `20:23:49` …no link  
✅ `20:23:49` …and a GET there reads nothing  
✅ `20:23:50` No invitation was made by any of those  

## An invitation: a link the inviter sends themselves

✅ `20:23:50` e2e53-coord invites ayse@example.test as viewer: 201  
✅ `20:23:50` …a link on the sign-in host, the token in its fragment  
✅ `20:23:50` The panel lists it with its inviter  
✅ `20:23:51` e2e53-coord sees their own, pending  
✅ `20:23:51` …one open  
✅ `20:23:51` e2e53-viewer sees none of it  

## The link opens on B's sign-in host alone

✅ `20:23:51` POST auth.<B>/api/invite/lookup: 200  
✅ `20:23:51` …what it is for and who invited, by display name  
✅ `20:23:51` …never the inviter's username  
✅ `20:23:52` auth.<A>: 404, as no invitation at all  
✅ `20:23:52` :9292, Host and X-Forwarded-Host naming auth.<B>: 404  
✅ `20:23:52` The panel vhost, X-Forwarded-Host naming auth.<B>: 404  
✅ `20:23:52` auth.<A>, X-Forwarded-Host naming auth.<B>: 404  
✅ `20:23:52` The token in a URL opens nothing: the path routes are gone  
✅ `20:23:52` …it says nothing of the invitation  
✅ `20:23:52` A token that was never made: 404  
✅ `20:23:52` The invitation page at /invite: 200 (the fragment never reaches the server)  
✅ `20:23:52` …its CSP names the served script's hash  
✅ `20:23:52` …no foreign script: the QR is the panel's  

## A username anything names is refused, with one answer

✅ `20:23:54` User e2e53-gone created, member of lamaste-second.local (external)  
✅ `20:23:55` Granted tunnel e2e53-a-restricted-tunnel to user e2e53-future  
✅ `20:23:55` e2e53-future, which a Gatekeeper grant names for a user still to come: 409  
✅ `20:23:55` …username_unavailable  
✅ `20:23:56` e2e53-gone, a removed user's: 409  
✅ `20:23:56` …the same answer, whatever named it  
✅ `20:23:56` e2e53-coord, a living user's: 409  
✅ `20:23:56` …the same answer  
✅ `20:23:56` The invitation stays pending; no name is held  

## Accepted: a new external member of B, with the one role and the site

✅ `20:23:58` POST auth.<B>/api/invite/accept: 200  
✅ `20:23:58` …e2e53-invitee, access complete, sent to the plugin's site  
✅ `20:23:58` …the QR, drawn by the panel  
✅ `20:23:58` …with its TOTP secret  
✅ `20:23:58` The directory holds them by id  
✅ `20:23:58` The invitation is accepted, complete; its copy of the address gone  
✅ `20:23:59` e2e53-invitee is an external member of B, of nothing else  
✅ `20:23:59` …no Authelia group  
✅ `20:23:59` users.yml gives them the site's hostname, as a grant does  
✅ `20:23:59` …and holds nothing else in users.yml  
✅ `20:23:59` Gatekeeper holds exactly the role and the site's grant  
✅ `20:23:59` …with the role asked for  
✅ `20:23:59` The audience holds them as viewer  
✅ `20:24:00` …and the agent half's projection: the plugin learned of them through the feed  
✅ `20:24:00` …with the role and the declared attributes  

## They reach the plugin

✅ `20:24:01` e2e53-invitee signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:24:01` e2e53-invitee: the shell, signed in with the factor the invitation gave  
✅ `20:24:02` …GET /api/e2e-xinv/app/echo 200  
✅ `20:24:02` …the agent half sees the directory's user and their role  

## One use

✅ `20:24:02` The link again: lookup 410  
✅ `20:24:02` …accept 410  

## The cap

✅ `20:24:02` The administrator lowers the cap to one open invitation  
✅ `20:24:02` One more for e2e53-coord: 201  
✅ `20:24:02` …a link on the sign-in host, the token in its fragment  
✅ `20:24:02` The next: 409  
✅ `20:24:02` …invitation_cap, the inviter's  
✅ `20:24:02` People by invitation capped at 2 (one joined, one open)  
✅ `20:24:03` The next: 409  
✅ `20:24:03` …invitation_cap, the plugin's  
✅ `20:24:03` e2e53-coord revokes their own pending one  

## Oversight: audited with no address, the administrators notified

✅ `20:24:03` invitation.created by the inviter's id, the address's domain alone  
✅ `20:24:03` invitation.accepted by id, with its inviter  
✅ `20:24:03` No audit entry holds an address  
✅ `20:24:03` The administrators were told someone joined, once  

## No token at rest or in a log

✅ `20:24:04` The token is in no journal of the panel or Gatekeeper  
✅ `20:24:04` …in no nginx log line but the one this spec's GET of the removed path made  
✅ `20:24:04` …and state.db does not hold it  
✅ `20:24:04` …anywhere in its bytes, its write-ahead log included  

## Nothing restarted Authelia

✅ `20:24:04` An invitation, its acceptance and a new user: Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `159` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `159` |

ℹ️ `20:24:04` Cleaning up test resources...  
