# Lamaste E2E: 53 — Delegated invitations: an inviter grants only what it may (Three-VM)

> Started at `2026-12-19 09:31:21 UTC`


## Pre-flight

✅ `09:31:21` Onboarding is complete  
✅ `09:31:21` Agent test-agent is enrolled on the host  
✅ `09:31:21` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:31:22` The agent VM's lamaste-agent has the apphost command  
✅ `09:31:22` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `09:31:22` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator, a viewer, an outsider (external members of B); a member of A alone

✅ `09:31:23` Domain lamaste-second.local added (201)  
✅ `09:31:23` …pending until activated  
✅ `09:31:23` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:31:23` …the one required record is auth.lamaste-second.local  
✅ `09:31:25` lamaste-second.local is active  
✅ `09:31:26` User e2e53-coord created, member of lamaste-second.local (external)  
✅ `09:31:28` User e2e53-viewer created, member of lamaste-second.local (external)  
✅ `09:31:29` User e2e53-outsider created, member of lamaste-second.local (external)  
✅ `09:31:31` User e2e53-mem-a created, member of test.lamaste.local  

## The plugin, with an inviting role, installed, approved, hosted, on B

✅ `09:31:31` Fixture built: @lamalibre/e2e-xinv-server (coordinator invites coordinator and viewer; web surface e2e53web)  
✅ `09:31:40` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent )  
✅ `09:31:40` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:31:41` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:31:41.797Z"})  
✅ `09:31:41` …through its own OIDC client  
✅ `09:31:46` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:31:50` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `09:31:51` …approved  
✅ `09:31:51` …moved to B, before any surface  
✅ `09:32:02` …hosted on test-agent ()  
✅ `09:32:22` …its hosting is up  
✅ `09:32:22` …ready: its agent half's first complete sync ended at the head  
✅ `09:32:22` The approved block names what the coordinator may give  

## The policy: off until the administrator enables it, and only with a restricted web surface

✅ `09:32:22` A plugin nobody set a policy for: off, the defaults  
✅ `09:32:22` …its inviting role listed  
✅ `09:32:22` Enabling with no e-mail domain: 400  
✅ `09:32:22` Enabling with no web surface: 409  
✅ `09:32:22` …invitations_unavailable  
✅ `09:32:25` POST /api/plugins/e2e-xinv/web-surface {accessMode: authenticated}  
✅ `09:32:25` …the site e2e53web.lamaste-second.local, authenticated, on B  
✅ `09:32:25` …served  
✅ `09:32:25` Enabling on an authenticated web surface: 409 (it refuses external members)  
✅ `09:32:25` …it says why  
✅ `09:32:27` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `09:32:27` …the site e2e53web.lamaste-second.local, restricted, on B  
✅ `09:32:27` …served  

## The people: roles and the site's grant, as the administrator gives them

✅ `09:32:28` e2e53-coord entitled as coordinator  
✅ `09:32:28` e2e53-viewer entitled as viewer  
✅ `09:32:28` Granted site 6525b2f0-af5f-41fa-a9b4-6e2b0d07973f to user e2e53-coord  
✅ `09:32:29` Granted site 6525b2f0-af5f-41fa-a9b4-6e2b0d07973f to user e2e53-viewer  
✅ `09:32:29` The audience holds e2e53-coord as coordinator  
✅ `09:32:29` …and e2e53-viewer as viewer  
✅ `09:32:29` users.yml gives e2e53-coord the site's hostname as a group  
✅ `09:32:31` e2e53-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:32:33` e2e53-viewer signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:32:35` e2e53-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:32:37` e2e53-mem-a signed in at auth.lamaste-second.local (password, TOTP)  

## Off: the coordinator is refused until the policy is enabled

✅ `09:32:37` GET with the policy off: 403  
✅ `09:32:38` …invitations_unavailable (never why)  
✅ `09:32:38` Enabled, for addresses under example.test  
✅ `09:32:38` …available  

## The inviter's page on auth.<B>: its own origin, by hash, unframed

✅ `09:32:38` GET auth.<B>/invitations/e2e-xinv: 200  
✅ `09:32:38` …the stock inviter's page  
✅ `09:32:38` …nothing from a foreign host  
✅ `09:32:38` …the CSP names the served script's hash  
✅ `09:32:38` …and the served style's  
✅ `09:32:38` …nothing frames it  
✅ `09:32:38` …nothing else loads  
✅ `09:32:38` X-Frame-Options: DENY  
✅ `09:32:38` Cross-Origin-Opener-Policy: same-origin  
✅ `09:32:38` Referrer-Policy: same-origin (no-referrer would make a fetch POST send Origin: null)  
✅ `09:32:38` Cache-Control: no-store  

## Who may ask

✅ `09:32:38` No session: 401  
✅ `09:32:38` …JSON, never a redirect (the page sends the browser to sign in)  
✅ `09:32:38` e2e53-mem-a, a member of A alone: 403 at auth.<B>  
✅ `09:32:39` e2e53-outsider, external on B with no role and no site: 403  

## What the coordinator may give, and what the viewer may not

✅ `09:32:39` e2e53-coord: GET 200  
✅ `09:32:39` …the roles they may give, editor not among them  
✅ `09:32:39` …the bounds; none open  
✅ `09:32:39` …the way back to the plugin's site  
✅ `09:32:39` …never cached  
✅ `09:32:39` editor, which the coordinator may not give: 403  
✅ `09:32:39` …role_not_grantable  
✅ `09:32:39` A role that does not exist: 403  
✅ `09:32:39` An address under another domain: 400  
✅ `09:32:39` …email_domain_not_allowed  
✅ `09:32:39` A body naming anything else (groups): 400, strict  
✅ `09:32:40` e2e53-viewer, whose role invites nobody: 403  
✅ `09:32:40` …role_not_grantable  

## From nowhere but the sign-in host's page

✅ `09:32:40` A POST the plugin's own pages would send (Origin of its site, same-site): 403  
✅ `09:32:40` …its Origin alone: 403  
✅ `09:32:40` …a same-site fetch alone: 403  
✅ `09:32:40` …no Origin at all: 403  
✅ `09:32:40` The same POST on the plugin's own host makes nothing  
✅ `09:32:40` …no link  
✅ `09:32:41` …and a GET there reads nothing  
✅ `09:32:41` No invitation was made by any of those  

## An invitation: a link the inviter sends themselves

✅ `09:32:41` e2e53-coord invites ayse@example.test as viewer: 201  
✅ `09:32:41` …a link on the sign-in host, the token in its fragment  
✅ `09:32:41` The panel lists it with its inviter  
✅ `09:32:41` e2e53-coord sees their own, pending  
✅ `09:32:41` …one open  
✅ `09:32:41` e2e53-viewer sees none of it  

## The link opens on B's sign-in host alone

✅ `09:32:41` POST auth.<B>/api/invite/lookup: 200  
✅ `09:32:41` …what it is for and who invited, by display name  
✅ `09:32:41` …never the inviter's username  
✅ `09:32:42` auth.<A>: 404, as no invitation at all  
✅ `09:32:42` :9292, Host and X-Forwarded-Host naming auth.<B>: 404  
✅ `09:32:42` The panel vhost, X-Forwarded-Host naming auth.<B>: 404  
✅ `09:32:42` auth.<A>, X-Forwarded-Host naming auth.<B>: 404  
✅ `09:32:42` The token in a URL opens nothing: the path routes are gone  
✅ `09:32:42` …it says nothing of the invitation  
✅ `09:32:42` A token that was never made: 404  
✅ `09:32:42` The invitation page at /invite: 200 (the fragment never reaches the server)  
✅ `09:32:42` …its CSP names the served script's hash  
✅ `09:32:42` …no foreign script: the QR is the panel's  

## A username anything names is refused, with one answer

✅ `09:32:44` User e2e53-gone created, member of lamaste-second.local (external)  
✅ `09:32:45` Granted tunnel e2e53-a-restricted-tunnel to user e2e53-future  
✅ `09:32:45` e2e53-future, which a Gatekeeper grant names for a user still to come: 409  
✅ `09:32:45` …username_unavailable  
✅ `09:32:46` e2e53-gone, a removed user's: 409  
✅ `09:32:46` …the same answer, whatever named it  
✅ `09:32:46` e2e53-coord, a living user's: 409  
✅ `09:32:46` …the same answer  
✅ `09:32:46` The invitation stays pending; no name is held  

## Accepted: a new external member of B, with the one role and the site

✅ `09:32:48` POST auth.<B>/api/invite/accept: 200  
✅ `09:32:48` …e2e53-invitee, access complete, sent to the plugin's site  
✅ `09:32:48` …the QR, drawn by the panel  
✅ `09:32:48` …with its TOTP secret  
✅ `09:32:48` The directory holds them by id  
✅ `09:32:49` The invitation is accepted, complete; its copy of the address gone  
✅ `09:32:49` e2e53-invitee is an external member of B, of nothing else  
✅ `09:32:49` …no Authelia group  
✅ `09:32:49` users.yml gives them the site's hostname, as a grant does  
✅ `09:32:49` …and holds nothing else in users.yml  
✅ `09:32:50` Gatekeeper holds exactly the role and the site's grant  
✅ `09:32:50` …with the role asked for  
✅ `09:32:50` The audience holds them as viewer  
✅ `09:32:50` …and the agent half's projection: the plugin learned of them through the feed  
✅ `09:32:50` …with the role and the declared attributes  

## They reach the plugin

✅ `09:32:51` e2e53-invitee signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:32:52` e2e53-invitee: the shell, signed in with the factor the invitation gave  
✅ `09:32:52` …GET /api/e2e-xinv/app/echo 200  
✅ `09:32:52` …the agent half sees the directory's user and their role  

## One use

✅ `09:32:52` The link again: lookup 410  
✅ `09:32:52` …accept 410  

## The cap

✅ `09:32:52` The administrator lowers the cap to one open invitation  
✅ `09:32:53` One more for e2e53-coord: 201  
✅ `09:32:53` …a link on the sign-in host, the token in its fragment  
✅ `09:32:53` The next: 409  
✅ `09:32:53` …invitation_cap, the inviter's  
✅ `09:32:53` People by invitation capped at 2 (one joined, one open)  
✅ `09:32:53` The next: 409  
✅ `09:32:53` …invitation_cap, the plugin's  
✅ `09:32:53` e2e53-coord revokes their own pending one  

## Oversight: audited with no address, the administrators notified

✅ `09:32:53` invitation.created by the inviter's id, the address's domain alone  
✅ `09:32:53` invitation.accepted by id, with its inviter  
✅ `09:32:54` No audit entry holds an address  
✅ `09:32:54` The administrators were told someone joined, once  

## No token at rest or in a log

✅ `09:32:54` The token is in no journal of the panel or Gatekeeper  
✅ `09:32:54` …in no nginx log line but the one this spec's GET of the removed path made  
✅ `09:32:54` …and state.db does not hold it  
✅ `09:32:54` …anywhere in its bytes, its write-ahead log included  

## Nothing restarted Authelia

✅ `09:32:55` An invitation, its acceptance and a new user: Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `159` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `159` |

ℹ️ `09:32:55` Cleaning up test resources...  
