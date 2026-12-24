# Lamaste E2E: 54 — Delegated invitations: an invitee reaches only that plugin's site (Three-VM)

> Started at `2026-12-24 20:24:26 UTC`


## Pre-flight

✅ `20:24:26` Onboarding is complete  
✅ `20:24:26` Agent test-agent is enrolled on the host  
✅ `20:24:27` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:24:27` The agent VM's lamaste-agent has the apphost command  
✅ `20:24:27` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:24:27` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## Domain B; a coordinator (external) and a member

✅ `20:24:29` Domain lamaste-second.local added (201)  
✅ `20:24:29` …pending until activated  
✅ `20:24:29` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:24:29` …the one required record is auth.lamaste-second.local  
✅ `20:24:30` lamaste-second.local is active  
✅ `20:24:32` User e2e54-coord created, member of lamaste-second.local (external)  
✅ `20:24:33` User e2e54-member-1798143866 created, member of lamaste-second.local  

## Two app plugins on B, each with its restricted web surface; an OIDC client of B

✅ `20:24:33` Fixtures built: @lamalibre/e2e-xinv-server, @lamalibre/e2e-xoth-server, @lamalibre/e2e-emoidc-server  
✅ `20:24:52` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-xinv-server, @lamalibre/e2e-xinv-agent, @lamalibre/e2e-xoth-server, @lamalibre/e2e-xoth-agent, @lamalibre/e2e-emoidc-server )  
✅ `20:24:52` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:24:53` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:24:53.460Z"})  
✅ `20:24:53` …through its own OIDC client  
✅ `20:24:54` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:24:58` Installed @lamalibre/e2e-xinv-server@1.0.0  
✅ `20:24:59` …approved  
✅ `20:24:59` …moved to B, before any surface  
✅ `20:25:09` …hosted on test-agent ()  
✅ `20:25:23` …its hosting is up  
✅ `20:25:23` …ready: its agent half's first complete sync ended at the head  
✅ `20:25:26` Installed @lamalibre/e2e-xoth-server@1.0.0  
✅ `20:25:27` …approved  
✅ `20:25:27` …moved to B, before any surface  
✅ `20:25:38` …hosted on test-agent ()  
✅ `20:25:54` …its hosting is up  
✅ `20:25:54` …ready: its agent half's first complete sync ended at the head  
✅ `20:25:56` POST /api/plugins/e2e-xinv/web-surface {accessMode: restricted}  
✅ `20:25:56` …the site e2e54web.lamaste-second.local, restricted, on B  
✅ `20:25:56` …served  
✅ `20:25:58` POST /api/plugins/e2e-xoth/web-surface {accessMode: restricted}  
✅ `20:25:58` …the site e2e54oth.lamaste-second.local, restricted, on B  
✅ `20:25:59` …served  
✅ `20:26:03` Installed @lamalibre/e2e-emoidc-server  
✅ `20:26:03` …on B  
✅ `20:26:04` …enabled: B has an OIDC client  

## Tunnels on B (authenticated, restricted) and on A (authenticated)

✅ `20:26:05` Tunnel e2e54auth.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:26:08` Tunnel e2e54res.lamaste-second.local (restricted), carried by test-agent  
✅ `20:26:10` Tunnel e2e54a.test.lamaste.local (authenticated), carried by test-agent  
✅ `20:26:14` Port 19954: the backend answers through chisel  
✅ `20:26:14` Port 19955: the backend answers through chisel  
✅ `20:26:15` Port 19956: the backend answers through chisel  

## The coordinator invites a colleague; they accept

✅ `20:26:15` e2e54-coord entitled as coordinator  
✅ `20:26:15` Granted site 8d060ef1-7f7e-40d5-a6be-dc303b46f9a1 to user e2e54-coord  
✅ `20:26:15` The audience holds e2e54-coord as coordinator  
✅ `20:26:15` Invitations enabled for e2e-xinv  
✅ `20:26:17` e2e54-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:26:19` e2e54-member-1798143866 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:26:20` e2e54-coord invites deniz@example.test as viewer: 201  
✅ `20:26:20` …a link on the sign-in host, the token in its fragment  
✅ `20:26:22` Accepted  
✅ `20:26:22` …access complete  
✅ `20:26:22` …a directory user  
✅ `20:26:22` users.yml gives them the site's hostname  
✅ `20:26:24` e2e54-invitee-1798143866 signed in at auth.lamaste-second.local (password, TOTP)  

## That plugin's site: the shell and the API

✅ `20:26:24` e2e54-invitee-1798143866: the shell  
✅ `20:26:24` …the API, as a viewer  

## Nothing else on B: the other plugin

✅ `20:26:24` e2e54-invitee-1798143866 on the other plugin's shell: 403  
✅ `20:26:24` …the access-request page  
✅ `20:26:24` …not the domain refusal  
✅ `20:26:24` …never a redirect to a sign-in page  
✅ `20:26:24` …never its tree  
✅ `20:26:24` e2e54-invitee-1798143866 on the other plugin's API: 403  
✅ `20:26:24` …JSON {error: forbidden}, not 'not a member': they are on the domain  
✅ `20:26:24` …never a redirect  
✅ `20:26:25` The other plugin's audience does not hold them  
✅ `20:26:25` …nor its agent half  

## Nothing else on B: its tunnels

✅ `20:26:25` e2e54-invitee-1798143866 on B's authenticated tunnel: 403  
✅ `20:26:25` …the access-request page  
✅ `20:26:25` …not the domain refusal  
✅ `20:26:25` …never a redirect to a sign-in page  
✅ `20:26:25` …never its backend  
✅ `20:26:25` e2e54-member-1798143866, a member of B, on the same tunnel: 200  
✅ `20:26:25` …from its backend  
✅ `20:26:25` e2e54-invitee-1798143866 on B's restricted tunnel: 403  
✅ `20:26:25` …the access-request page  
✅ `20:26:25` …not the domain refusal  
✅ `20:26:25` …never a redirect to a sign-in page  
✅ `20:26:25` …never its backend  

## Nothing on A

✅ `20:26:32` e2e54-invitee-1798143866 signed in at auth.test.lamaste.local (password, TOTP)  
✅ `20:26:32` e2e54-invitee-1798143866, signed in at A's portal, on A's tunnel: 403  
✅ `20:26:32` …the domain refusal page  
✅ `20:26:32` …naming test.lamaste.local  
✅ `20:26:32` …never a redirect to a sign-in page (no login loop)  
✅ `20:26:32` …never its backend  

## Nothing through OIDC: no client of the domain admits them

✅ `20:26:32` e2e54-member-1798143866, a member of B: the client's authorization request goes on  
✅ `20:26:33` e2e54-invitee-1798143866: refused (access_denied)  
✅ `20:26:33` users.yml gives them the site's hostname and the external group, no client  

## They invite no one, and the panel is not theirs

✅ `20:26:33` e2e54-invitee-1798143866, a viewer, on the inviter's API: 403  
✅ `20:26:33` …role_not_grantable  
✅ `20:26:33` …and sees nothing of e2e54-coord's invitations  
✅ `20:26:33` The admin panel's API, their session cookie and no certificate: not 200  

## Nothing restarted Authelia

✅ `20:26:33` Authelia's MainPID unchanged  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `97` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `97` |

ℹ️ `20:26:33` Cleaning up test resources...  
