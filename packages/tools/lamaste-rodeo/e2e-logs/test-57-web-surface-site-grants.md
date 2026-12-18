# Lamaste E2E: 57 — Web surface site grants (Three-VM)

> Started at `2026-12-18 23:04:04 UTC`


## Pre-flight

✅ `23:04:04` Onboarding is complete  
✅ `23:04:04` Agent test-agent is enrolled on the host  
✅ `23:04:04` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:04:05` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:04:05` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e57web.test.lamaste.local  
✅ `23:04:05` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `23:04:05` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures, users and a group; a restricted web surface, served

✅ `23:04:06` Fixture built: @lamalibre/e2e-sitegrant-server 1.0.0 with a web tree  
✅ `23:04:15` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-sitegrant-server, @lamalibre/e2e-sitegrant-agent )  
✅ `23:04:15` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:04:16` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:04:16.310Z"})  
✅ `23:04:16` …through its own OIDC client  
✅ `23:04:17` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:04:19` User e2e57-member created  
✅ `23:04:20` User e2e57-groupie created — to reach the plugin through a Lamaste group  
✅ `23:04:20` Lamaste group e2e57-team created  
✅ `23:04:20` …with e2e57-groupie in it  
✅ `23:04:24` Installed @lamalibre/e2e-sitegrant-server@1.0.0  
✅ `23:04:26` Its web surface created, restricted  
✅ `23:04:26` …on e2e57web.test.lamaste.local, with no grant  
✅ `23:04:27` Approved  
✅ `23:04:37` Hosted on test-agent ()  
✅ `23:04:37` Served: approved, hosted, its tree current  
✅ `23:04:37` Ready: its agent half's first complete sync ended at the head  

## Entitled, no site grant: the status names them, Gatekeeper refuses them

✅ `23:04:38` e2e57-member entitled as viewer  
✅ `23:04:38` Group e2e57-team entitled as viewer  
✅ `23:04:38` Both are active members of the audience  
✅ `23:04:38` GET /api/plugins/e2e-sitegrant/web-surface: no grant on the site  
✅ `23:04:38` …membersWithoutGrant names both, by username  
✅ `23:04:38` …each with their directory id  
✅ `23:05:03` e2e57-member signed in from the visitor VM  
✅ `23:05:04` e2e57-groupie signed in  
✅ `23:05:04` e2e57-member, entitled without a site grant: 403  
✅ `23:05:04` …the access-request page, never the shell  
✅ `23:05:04` e2e57-groupie, entitled through e2e57-team without a site grant: 403  

## The proxy refuses a grant on no site, and on a static site

✅ `23:05:05` A site grant naming no site: 400 unknown_site  
✅ `23:05:07` A static site e2e57static created  
✅ `23:05:07` A site grant on a static site: 400 site_not_grantable — its access is its allowed users  
✅ `23:05:07` …nothing reached Gatekeeper  
✅ `23:05:07` The static site deleted  

## Granted: the CLI to a user, the proxy to a group

✅ `23:05:08` lamaste-server plugins web-surface e2e-sitegrant grant --user e2e57-member  
✅ `23:05:08` e2e57-member reaches the shell (200)  
✅ `23:05:08` …index.html of the plugin's tree  
✅ `23:05:08` e2e57-groupie is still refused: the grant names e2e57-member alone  
✅ `23:05:08` The status lists the grant  
✅ `23:05:08` …and only e2e57-groupie without one  
✅ `23:05:09` A second grant to e2e57-member changes nothing (changed: false)  
✅ `23:05:09` POST /api/gatekeeper/grants: the site to group e2e57-team  
✅ `23:05:09` e2e57-groupie reaches the shell through e2e57-team (200)  
✅ `23:05:09` Nobody of the audience is without a grant  
✅ `23:05:10` lamaste-server plugins web-surface e2e-sitegrant grants --json  
✅ `23:05:10` Audited twice: plugin.web-surface.grant.created  
✅ `23:05:10` …the user by directory id, never by username  
✅ `23:05:10` …the group by name  

## Revoked: the CLI for the group, the bulk route for the user

✅ `23:05:10` lamaste-server plugins web-surface e2e-sitegrant revoke --group e2e57-team  
✅ `23:05:11` e2e57-groupie is refused again (403)  
✅ `23:05:11` e2e57-member keeps the site: their own grant  
✅ `23:05:11` The status names e2e57-groupie without a grant again  
✅ `23:05:11` Audited: plugin.web-surface.grant.revoked, the group  
✅ `23:05:11` Revoking a grant the group no longer holds: refused (no_grant)  
✅ `23:05:12` DELETE /api/gatekeeper/grants?principalType=user&principalId=e2e57-member: every grant of the user  
✅ `23:05:12` e2e57-member is refused (403)  
✅ `23:05:12` Audited: the site grant among them, by directory id  
✅ `23:05:12` No grant left on the site  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `63` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `63` |

ℹ️ `23:05:12` Cleaning up test resources...  
