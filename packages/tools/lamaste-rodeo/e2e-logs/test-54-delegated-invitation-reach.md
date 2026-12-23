# Lamaste E2E: 54 — Delegated invitations: an invitee reaches only that plugin's site (Three-VM)

> Started at `2026-12-19 09:33:17 UTC`


## Pre-flight

✅ `09:33:17` Onboarding is complete  
✅ `09:33:18` Agent test-agent is enrolled on the host  
✅ `09:33:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:33:18` The agent VM's lamaste-agent has the apphost command  
✅ `09:33:18` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `09:33:19` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator (external) and a member

✅ `09:33:20` Domain lamaste-second.local added (201)  
✅ `09:33:20` …pending until activated  
✅ `09:33:20` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:33:20` …the one required record is auth.lamaste-second.local  
✅ `09:33:21` lamaste-second.local is active  
✅ `09:33:23` User e2e54-coord created, member of lamaste-second.local (external)  
✅ `09:33:24` User e2e54-member-1797672797 created, member of lamaste-second.local  

## Two app plugins on B, each with its restricted web surface; an OIDC client of B

✅ `09:33:25` Fixtures built: @lamalibre/e2e-xinv-server, @lamalibre/e2e-xoth-server, @lamalibre/e2e-emoidc-server  
✅ `09:33:43` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent, @lamalibre/e2e-xoth-server, @lamalibre/e2e-xoth-agent, @lamalibre/e2e-emoidc-server )  
✅ `09:33:43` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:33:44` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:33:44.262Z"})  
✅ `09:33:44` …through its own OIDC client  
✅ `09:33:48` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:33:53` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `09:33:53` …approved  
✅ `09:33:54` …moved to B, before any surface  
✅ `09:34:05` …hosted on test-agent ()  
✅ `09:34:21` …its hosting is up  
✅ `09:34:22` …ready: its agent half's first complete sync ended at the head  
✅ `09:34:26` Installed @lamalibre/e2e-xoth-server@1.0.0  
✅ `09:34:26` …approved  
✅ `09:34:26` …moved to B, before any surface  
✅ `09:34:37` …hosted on test-agent ()  
✅ `09:34:50` …its hosting is up  
✅ `09:34:50` …ready: its agent half's first complete sync ended at the head  
✅ `09:34:53` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `09:34:53` …the site e2e54web.lamaste-second.local, restricted, on B  
✅ `09:34:53` …served  
✅ `09:34:55` POST /api/plugins/e2e-xoth/web-surface {accessMode: restricted}  
✅ `09:34:55` …the site e2e54oth.lamaste-second.local, restricted, on B  
✅ `09:34:55` …served  
✅ `09:35:00` Installed @lamalibre/e2e-emoidc-server  
✅ `09:35:00` …on B  
✅ `09:35:01` …enabled: B has an OIDC client  

## Tunnels on B (authenticated, restricted) and on A (authenticated)

✅ `09:35:03` Tunnel e2e54auth.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:35:06` Tunnel e2e54res.lamaste-second.local (restricted), carried by test-agent  
✅ `09:35:08` Tunnel e2e54a.test.lamaste.local (authenticated), carried by test-agent  
✅ `09:35:13` Port 19954: the backend answers through chisel  
✅ `09:35:13` Port 19955: the backend answers through chisel  
✅ `09:35:13` Port 19956: the backend answers through chisel  

## The coordinator invites a colleague; they accept

✅ `09:35:14` e2e54-coord entitled as coordinator  
✅ `09:35:14` Granted site b245b8c5-18d6-4090-a172-9e988c2b6763 to user e2e54-coord  
✅ `09:35:14` The audience holds e2e54-coord as coordinator  
✅ `09:35:14` Invitations enabled for e2e-xinv  
✅ `09:35:16` e2e54-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:35:18` e2e54-member-1797672797 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:35:18` e2e54-coord invites deniz@example.test as viewer: 201  
✅ `09:35:18` …a link on the sign-in host, the token in its fragment  
✅ `09:35:21` Accepted  
✅ `09:35:21` …access complete  
✅ `09:35:21` …a directory user  
✅ `09:35:21` users.yml gives them the site's hostname  
✅ `09:35:22` e2e54-invitee-1797672797 signed in at auth.lamaste-second.local (password, TOTP)  

## That plugin's site: the shell and the API

✅ `09:35:23` e2e54-invitee-1797672797: the shell  
✅ `09:35:23` …the API, as a viewer  

## Nothing else on B: the other plugin

✅ `09:35:23` e2e54-invitee-1797672797 on the other plugin's shell: 403  
✅ `09:35:23` …the access-request page  
✅ `09:35:23` …not the domain refusal  
✅ `09:35:23` …never a redirect to a sign-in page  
✅ `09:35:23` …never its tree  
✅ `09:35:23` e2e54-invitee-1797672797 on the other plugin's API: 403  
✅ `09:35:23` …JSON {error: forbidden}, not 'not a member': they are on the domain  
✅ `09:35:23` …never a redirect  
✅ `09:35:24` The other plugin's audience does not hold them  
✅ `09:35:24` …nor its agent half  

## Nothing else on B: its tunnels

✅ `09:35:24` e2e54-invitee-1797672797 on B's authenticated tunnel: 403  
✅ `09:35:24` …the access-request page  
✅ `09:35:24` …not the domain refusal  
✅ `09:35:24` …never a redirect to a sign-in page  
✅ `09:35:24` …never its backend  
✅ `09:35:24` e2e54-member-1797672797, a member of B, on the same tunnel: 200  
✅ `09:35:24` …from its backend  
✅ `09:35:24` e2e54-invitee-1797672797 on B's restricted tunnel: 403  
✅ `09:35:24` …the access-request page  
✅ `09:35:24` …not the domain refusal  
✅ `09:35:24` …never a redirect to a sign-in page  
✅ `09:35:25` …never its backend  

## Nothing on A

✅ `09:35:33` e2e54-invitee-1797672797 signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:35:33` e2e54-invitee-1797672797, signed in at A's portal, on A's tunnel: 403  
✅ `09:35:33` …the domain refusal page  
✅ `09:35:33` …naming test.lamaste.local  
✅ `09:35:33` …never a redirect to a sign-in page (no login loop)  
✅ `09:35:33` …never its backend  

## Nothing through OIDC: no client of the domain admits them

✅ `09:35:33` e2e54-member-1797672797, a member of B: the client's authorization request goes on  
✅ `09:35:33` e2e54-invitee-1797672797: refused (access_denied)  
✅ `09:35:33` users.yml gives them the site's hostname and the external group, no client  

## They invite no one, and the panel is not theirs

✅ `09:35:34` e2e54-invitee-1797672797, a viewer, on the inviter's API: 403  
✅ `09:35:34` …role_not_grantable  
✅ `09:35:34` …and sees nothing of e2e54-coord's invitations  
✅ `09:35:34` The admin panel's API, their session cookie and no certificate: not 200  

## Nothing restarted Authelia

✅ `09:35:34` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `97` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `97` |

ℹ️ `09:35:34` Cleaning up test resources...  
