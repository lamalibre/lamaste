# Lamaste E2E: 57 — Web surface site grants (Three-VM)

> Started at `2026-12-19 09:41:37 UTC`


## Pre-flight

✅ `09:41:37` Onboarding is complete  
✅ `09:41:37` Agent test-agent is enrolled on the host  
✅ `09:41:38` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:41:38` The agent VM's lamaste-agent has the apphost command  
ℹ️ `09:41:38` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e57web.test.lamaste.local  
✅ `09:41:38` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `09:41:38` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, users and a group; a restricted web surface, served

✅ `09:41:40` Fixture built: @lamalibre/e2e-sitegrant-server 1.0.0 with a web tree  
✅ `09:41:49` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-sitegrant-server, @lamalibre/e2e-sitegrant-agent )  
✅ `09:41:49` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:41:50` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:41:50.564Z"})  
✅ `09:41:50` …through its own OIDC client  
✅ `09:41:51` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:41:53` User e2e57-member created  
✅ `09:41:55` User e2e57-groupie created — to reach the plugin through a Lamaste group  
✅ `09:41:55` Lamaste group e2e57-team created  
✅ `09:41:55` …with e2e57-groupie in it  
✅ `09:41:59` Installed @lamalibre/e2e-sitegrant-server@1.0.0  
✅ `09:42:02` Its web surface created, restricted  
✅ `09:42:02` …on e2e57web.test.lamaste.local, with no grant  
✅ `09:42:03` Approved  
✅ `09:42:13` Hosted on test-agent ()  
✅ `09:42:13` Served: approved, hosted, its tree current  
✅ `09:42:13` Ready: its agent half's first complete sync ended at the head  

## Entitled, no site grant: the status names them, Gatekeeper refuses them

✅ `09:42:14` e2e57-member entitled as viewer  
✅ `09:42:14` Group e2e57-team entitled as viewer  
✅ `09:42:14` Both are active members of the audience  
✅ `09:42:14` GET /api/plugins/e2e-sitegrant/web-surface: no grant on the site  
✅ `09:42:14` …membersWithoutGrant names both, by username  
✅ `09:42:14` …each with their directory id  
✅ `09:42:33` e2e57-member signed in from the visitor VM  
✅ `09:42:35` e2e57-groupie signed in  
✅ `09:42:35` e2e57-member, entitled without a site grant: 403  
✅ `09:42:35` …the access-request page, never the shell  
✅ `09:42:35` e2e57-groupie, entitled through e2e57-team without a site grant: 403  

## The proxy refuses a grant on no site, and on a static site

✅ `09:42:35` A site grant naming no site: 400 unknown_site  
✅ `09:42:38` A static site e2e57static created  
✅ `09:42:38` A site grant on a static site: 400 site_not_grantable — its access is its allowed users  
✅ `09:42:38` …nothing reached Gatekeeper  
✅ `09:42:39` The static site deleted  

## Granted: the CLI to a user, the proxy to a group

✅ `09:42:39` lamaste-server plugins web-surface e2e-sitegrant grant --user e2e57-member  
✅ `09:42:39` e2e57-member reaches the shell (200)  
✅ `09:42:39` …index.html of the plugin's tree  
✅ `09:42:40` e2e57-groupie is still refused: the grant names e2e57-member alone  
✅ `09:42:40` The status lists the grant  
✅ `09:42:40` …and only e2e57-groupie without one  
✅ `09:42:40` A second grant to e2e57-member changes nothing (changed: false)  
✅ `09:42:40` POST /api/gatekeeper/grants: the site to group e2e57-team  
✅ `09:42:41` e2e57-groupie reaches the shell through e2e57-team (200)  
✅ `09:42:41` Nobody of the audience is without a grant  
✅ `09:42:41` lamaste-server plugins web-surface e2e-sitegrant grants --json  
✅ `09:42:41` Audited twice: plugin.web-surface.grant.created  
✅ `09:42:41` …the user by directory id, never by username  
✅ `09:42:42` …the group by name  

## Revoked: the CLI for the group, the bulk route for the user

✅ `09:42:42` lamaste-server plugins web-surface e2e-sitegrant revoke --group e2e57-team  
✅ `09:42:42` e2e57-groupie is refused again (403)  
✅ `09:42:42` e2e57-member keeps the site: their own grant  
✅ `09:42:42` The status names e2e57-groupie without a grant again  
✅ `09:42:43` Audited: plugin.web-surface.grant.revoked, the group  
✅ `09:42:43` Revoking a grant the group no longer holds: refused (no_grant)  
✅ `09:42:43` DELETE /api/gatekeeper/grants?principalType=user&principalId=e2e57-member: every grant of the user  
✅ `09:42:43` e2e57-member is refused (403)  
✅ `09:42:43` Audited: the site grant among them, by directory id  
✅ `09:42:44` No grant left on the site  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `63` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `63` |

ℹ️ `09:42:44` Cleaning up test resources...  
