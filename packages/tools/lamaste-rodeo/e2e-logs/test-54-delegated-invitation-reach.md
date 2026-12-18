# Lamaste E2E: 54 — Delegated invitations: an invitee reaches only that plugin's site (Three-VM)

> Started at `2026-12-18 22:56:01 UTC`


## Pre-flight

✅ `22:56:01` Onboarding is complete  
✅ `22:56:01` Agent test-agent is enrolled on the host  
✅ `22:56:01` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:56:01` The agent VM's lamaste-agent has the apphost command  
✅ `22:56:01` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `22:56:02` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator (external) and a member

✅ `22:56:02` Domain lamaste-second.local added (201)  
✅ `22:56:02` …pending until activated  
✅ `22:56:03` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:56:03` …the one required record is auth.lamaste-second.local  
✅ `22:56:04` lamaste-second.local is active  
✅ `22:56:05` User e2e54-coord created, member of lamaste-second.local (external)  
✅ `22:56:07` User e2e54-member-1797634561 created, member of lamaste-second.local  

## Two app plugins on B, each with its restricted web surface; an OIDC client of B

✅ `22:56:07` Fixtures built: @lamalibre/e2e-xinv-server, @lamalibre/e2e-xoth-server, @lamalibre/e2e-emoidc-server  
✅ `22:56:25` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent, @lamalibre/e2e-xoth-server, @lamalibre/e2e-xoth-agent, @lamalibre/e2e-emoidc-server )  
✅ `22:56:25` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:56:27` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:56:27.110Z"})  
✅ `22:56:27` …through its own OIDC client  
✅ `22:56:27` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `22:56:32` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `22:56:32` …approved  
✅ `22:56:32` …moved to B, before any surface  
✅ `22:56:43` …hosted on test-agent ()  
✅ `22:57:02` …its hosting is up  
✅ `22:57:03` …ready: its agent half's first complete sync ended at the head  
✅ `22:57:07` Installed @lamalibre/e2e-xoth-server@1.0.0  
✅ `22:57:07` …approved  
✅ `22:57:07` …moved to B, before any surface  
✅ `22:57:18` …hosted on test-agent ()  
✅ `22:57:34` …its hosting is up  
✅ `22:57:34` …ready: its agent half's first complete sync ended at the head  
✅ `22:57:36` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `22:57:36` …the site e2e54web.lamaste-second.local, restricted, on B  
✅ `22:57:36` …served  
✅ `22:57:38` POST /api/plugins/e2e-xoth/web-surface {accessMode: restricted}  
✅ `22:57:38` …the site e2e54oth.lamaste-second.local, restricted, on B  
✅ `22:57:38` …served  
✅ `22:57:42` Installed @lamalibre/e2e-emoidc-server  
✅ `22:57:42` …on B  
✅ `22:57:43` …enabled: B has an OIDC client  

## Tunnels on B (authenticated, restricted) and on A (authenticated)

✅ `22:57:45` Tunnel e2e54auth.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:57:47` Tunnel e2e54res.lamaste-second.local (restricted), carried by test-agent  
✅ `22:57:49` Tunnel e2e54a.test.lamaste.local (authenticated), carried by test-agent  
✅ `22:57:53` Port 19954: the backend answers through chisel  
✅ `22:57:53` Port 19955: the backend answers through chisel  
✅ `22:57:54` Port 19956: the backend answers through chisel  

## The coordinator invites a colleague; they accept

✅ `22:57:54` e2e54-coord entitled as coordinator  
✅ `22:57:54` Granted site 58a8fe69-9fdd-4455-aa09-25cade9cd471 to user e2e54-coord  
✅ `22:57:54` The audience holds e2e54-coord as coordinator  
✅ `22:57:54` Invitations enabled for e2e-xinv  
✅ `22:57:56` e2e54-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:57:58` e2e54-member-1797634561 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:57:58` e2e54-coord invites deniz@example.test as viewer: 201  
✅ `22:57:58` …a link on the sign-in host, the token in its fragment  
✅ `22:58:00` Accepted  
✅ `22:58:00` …access complete  
✅ `22:58:00` …a directory user  
✅ `22:58:01` users.yml gives them the site's hostname  
✅ `22:58:02` e2e54-invitee-1797634561 signed in at auth.lamaste-second.local (password, TOTP)  

## That plugin's site: the shell and the API

✅ `22:58:02` e2e54-invitee-1797634561: the shell  
✅ `22:58:02` …the API, as a viewer  

## Nothing else on B: the other plugin

✅ `22:58:03` e2e54-invitee-1797634561 on the other plugin's shell: 403  
✅ `22:58:03` …the access-request page  
✅ `22:58:03` …not the domain refusal  
✅ `22:58:03` …never a redirect to a sign-in page  
✅ `22:58:03` …never its tree  
✅ `22:58:03` e2e54-invitee-1797634561 on the other plugin's API: 403  
✅ `22:58:03` …JSON {error: forbidden}, not 'not a member': they are on the domain  
✅ `22:58:03` …never a redirect  
✅ `22:58:03` The other plugin's audience does not hold them  
✅ `22:58:03` …nor its agent half  

## Nothing else on B: its tunnels

✅ `22:58:03` e2e54-invitee-1797634561 on B's authenticated tunnel: 403  
✅ `22:58:03` …the access-request page  
✅ `22:58:03` …not the domain refusal  
✅ `22:58:03` …never a redirect to a sign-in page  
✅ `22:58:03` …never its backend  
✅ `22:58:03` e2e54-member-1797634561, a member of B, on the same tunnel: 200  
✅ `22:58:03` …from its backend  
✅ `22:58:04` e2e54-invitee-1797634561 on B's restricted tunnel: 403  
✅ `22:58:04` …the access-request page  
✅ `22:58:04` …not the domain refusal  
✅ `22:58:04` …never a redirect to a sign-in page  
✅ `22:58:04` …never its backend  

## Nothing on A

✅ `22:58:32` e2e54-invitee-1797634561 signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:58:33` e2e54-invitee-1797634561, signed in at A's portal, on A's tunnel: 403  
✅ `22:58:33` …the domain refusal page  
✅ `22:58:33` …naming test.lamaste.local  
✅ `22:58:33` …never a redirect to a sign-in page (no login loop)  
✅ `22:58:33` …never its backend  

## Nothing through OIDC: no client of the domain admits them

✅ `22:58:33` e2e54-member-1797634561, a member of B: the client's authorization request goes on  
✅ `22:58:33` e2e54-invitee-1797634561: refused (access_denied)  
✅ `22:58:33` users.yml gives them the site's hostname and the external group, no client  

## They invite no one, and the panel is not theirs

✅ `22:58:33` e2e54-invitee-1797634561, a viewer, on the inviter's API: 403  
✅ `22:58:33` …role_not_grantable  
✅ `22:58:34` …and sees nothing of e2e54-coord's invitations  
✅ `22:58:34` The admin panel's API, their session cookie and no certificate: not 200  

## Nothing restarted Authelia

✅ `22:58:34` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `97` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `97` |

ℹ️ `22:58:34` Cleaning up test resources...  
