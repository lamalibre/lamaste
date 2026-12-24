# Lamaste E2E: 57 — Web surface site grants (Three-VM)

> Started at `2026-12-24 20:32:04 UTC`


## Pre-flight

✅ `20:32:04` Onboarding is complete  
✅ `20:32:04` Agent test-agent is enrolled on the host  
✅ `20:32:04` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:32:04` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:32:04` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e57web.test.lamaste.local  
✅ `20:32:05` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:32:05` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, users and a group; a restricted web surface, served

✅ `20:32:06` Fixture built: @lamalibre/e2e-sitegrant-server 1.0.0 with a web tree  
✅ `20:32:14` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-sitegrant-server, @lamalibre/e2e-sitegrant-agent )  
✅ `20:32:15` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:32:16` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:32:16.255Z"})  
✅ `20:32:16` …through its own OIDC client  
✅ `20:32:17` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:32:19` User e2e57-member created  
✅ `20:32:20` User e2e57-groupie created — to reach the plugin through a Lamaste group  
✅ `20:32:20` Lamaste group e2e57-team created  
✅ `20:32:20` …with e2e57-groupie in it  
✅ `20:32:24` Installed @lamalibre/e2e-sitegrant-server@1.0.0  
✅ `20:32:27` Its web surface created, restricted  
✅ `20:32:27` …on e2e57web.test.lamaste.local, with no grant  
✅ `20:32:27` Approved  
✅ `20:32:38` Hosted on test-agent ()  
✅ `20:32:38` Served: approved, hosted, its tree current  
✅ `20:32:38` Ready: its agent half's first complete sync ended at the head  

## Entitled, no site grant: the status names them, Gatekeeper refuses them

✅ `20:32:38` e2e57-member entitled as viewer  
✅ `20:32:38` Group e2e57-team entitled as viewer  
✅ `20:32:39` Both are active members of the audience  
✅ `20:32:39` GET /api/plugins/e2e-sitegrant/web-surface: no grant on the site  
✅ `20:32:39` …membersWithoutGrant names both, by username  
✅ `20:32:39` …each with their directory id  
✅ `20:33:02` e2e57-member signed in from the visitor VM  
✅ `20:33:04` e2e57-groupie signed in  
✅ `20:33:04` e2e57-member, entitled without a site grant: 403  
✅ `20:33:04` …the access-request page, never the shell  
✅ `20:33:04` e2e57-groupie, entitled through e2e57-team without a site grant: 403  

## The proxy refuses a grant on no site, and on a static site

✅ `20:33:04` A site grant naming no site: 400 unknown_site  
✅ `20:33:07` A static site e2e57static created  
✅ `20:33:07` A site grant on a static site: 400 site_not_grantable — its access is its allowed users  
✅ `20:33:07` …nothing reached Gatekeeper  
✅ `20:33:07` The static site deleted  

## Granted: the CLI to a user, the proxy to a group

✅ `20:33:07` lamaste-server plugins web-surface e2e-sitegrant grant --user e2e57-member  
✅ `20:33:08` e2e57-member reaches the shell (200)  
✅ `20:33:08` …index.html of the plugin's tree  
✅ `20:33:08` e2e57-groupie is still refused: the grant names e2e57-member alone  
✅ `20:33:08` The status lists the grant  
✅ `20:33:08` …and only e2e57-groupie without one  
✅ `20:33:08` A second grant to e2e57-member changes nothing (changed: false)  
✅ `20:33:09` POST /api/gatekeeper/grants: the site to group e2e57-team  
✅ `20:33:09` e2e57-groupie reaches the shell through e2e57-team (200)  
✅ `20:33:09` Nobody of the audience is without a grant  
✅ `20:33:09` lamaste-server plugins web-surface e2e-sitegrant grants --json  
✅ `20:33:09` Audited twice: plugin.web-surface.grant.created  
✅ `20:33:09` …the user by directory id, never by username  
✅ `20:33:10` …the group by name  

## Revoked: the CLI for the group, the bulk route for the user

✅ `20:33:10` lamaste-server plugins web-surface e2e-sitegrant revoke --group e2e57-team  
✅ `20:33:10` e2e57-groupie is refused again (403)  
✅ `20:33:10` e2e57-member keeps the site: their own grant  
✅ `20:33:10` The status names e2e57-groupie without a grant again  
✅ `20:33:10` Audited: plugin.web-surface.grant.revoked, the group  
✅ `20:33:11` Revoking a grant the group no longer holds: refused (no_grant)  
✅ `20:33:11` DELETE /api/gatekeeper/grants?principalType=user&principalId=e2e57-member: every grant of the user  
✅ `20:33:11` e2e57-member is refused (403)  
✅ `20:33:11` Audited: the site grant among them, by directory id  
✅ `20:33:11` No grant left on the site  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `63` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `63` |

ℹ️ `20:33:11` Cleaning up test resources...  
