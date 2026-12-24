# Lamaste E2E: 64 — Native app: refresh tokens and grants (Three-VM)

> Started at `2026-12-24 20:50:09 UTC`


## Pre-flight

✅ `20:50:09` Onboarding is complete  
✅ `20:50:10` Agent test-agent is enrolled on the host  
✅ `20:50:10` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:50:10` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:50:10` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e64app.test.lamaste.local  
✅ `20:50:11` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## The plugin's site, a native client, a person signed in to Authelia

✅ `20:50:20` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat64-server, @lamalibre/e2e-nat64-agent )  
✅ `20:50:20` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:50:21` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:50:21.552Z"})  
✅ `20:50:21` …through its own OIDC client  
✅ `20:50:22` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:50:24` User e2e64-person-145409 created  
✅ `20:50:28` Installed and approved: e2e-nat64  
✅ `20:50:30` Its web surface created on e2e64app.test.lamaste.local  
✅ `20:50:48` Hosted on test-agent ()  
✅ `20:50:48` Ready and served  
✅ `20:50:49` Native client lamaste-native-e2e64app registered for the site  
✅ `20:50:49` e2e64-person-145409 entitled as viewer  
✅ `20:50:50` Authelia knows the client; e2e64-person-145409 is in the audience  
✅ `20:51:03` e2e64-person-145409 signed in to Authelia from the visitor VM  

## Rotation, the grace window, and a spent token reused

✅ `20:51:03` Signed in on "E2E Phone"  
✅ `20:51:04` Its access token reaches the plugin  
✅ `20:51:04` Refreshed: 200  
✅ `20:51:04` …a new refresh token and a new access token  
✅ `20:51:04` …the new access token reaches the plugin  
✅ `20:51:04` The spent token again, within 30 s (a lost answer retried): 200  
✅ `20:51:04` …the very same answer, replayed  
✅ `20:51:04` …the grant stays live  
✅ `20:51:04` Refreshed again  
ℹ️ `20:51:04` Waiting out the grace window of the token just spent (30 s)...  
✅ `20:51:37` The spent token after its window: 400 invalid_grant  
✅ `20:51:37` …the grant ended: reuse  
✅ `20:51:37` Its live access token is refused at once: 401 invalid_token  
✅ `20:51:37` …and the one before it  
✅ `20:51:37` Its current refresh token: 400 invalid_grant  
✅ `20:51:37` Audited once: native-app.grant.reuse-detected  
✅ `20:51:37` Admins notified of the reuse  

## The app signs out (token revocation)

✅ `20:51:38` Signed in on "E2E Tablet"  
✅ `20:51:38` POST /api/oidc/revocation with its refresh token: 200  
✅ `20:51:38` …the grant ended: revoked_by_client  
✅ `20:51:39` …its access token is refused at once  

## Grants per device: listed and ended by the administrator

✅ `20:51:40` GET …/grants?status=live: "E2E Laptop" and "E2E Watch"  
✅ `20:51:40` …status=ended: the phone (reuse) and the tablet (signed out)  
✅ `20:51:40` …each with a summary of its user agent  
✅ `20:51:41` lamaste-server native-apps grants lamaste-native-e2e64app --status all --json: the four devices  
✅ `20:51:41` lamaste-server users native-grants e2e64-person-145409 --json: the person's live devices  
✅ `20:51:41` lamaste-server native-apps revoke --grant: one grant ended  
✅ `20:51:41` …revoked_by_admin  
✅ `20:51:41` …its access token refused at once  
✅ `20:51:42` …its refresh token refused  
✅ `20:51:42` DELETE /api/native-apps/lamaste-native-e2e64app/grants/<id>: one grant ended  
✅ `20:51:42` …revoked_by_admin  
✅ `20:51:42` …its access token refused at once  
✅ `20:51:42` …its refresh token refused  
✅ `20:51:42` Audited: native-app.grant.revoked, revoked_by_admin, twice  

## Lifetimes: absolute and idle

✅ `20:51:44` Two more devices signed in, both reaching the plugin  
✅ `20:51:44` "E2E Desk"'s grant moved past its absolute lifetime (its row in state.db, as the database's owner)  
✅ `20:51:44` …its access token is refused at once, unexpired as it is  
✅ `20:51:44` …its refresh: 400 invalid_grant  
✅ `20:51:44` …ended: absolute_expired  
✅ `20:51:45` "E2E Car"'s grant made idle a minute longer than the client's 30 days  
✅ `20:51:45` …its access token is refused at once  
✅ `20:51:45` …its refresh: 400 invalid_grant  
✅ `20:51:45` …ended: idle_expired  

## The client disabled, then enabled again

✅ `20:51:47` PATCH /api/native-apps/lamaste-native-e2e64app {enabled: false}  
✅ `20:51:47` …its live grant ended: client_disabled  
✅ `20:51:47` …its access token refused  
✅ `20:51:47` …its refresh refused  
✅ `20:51:47` Authelia no longer knows the client: nobody signs in with it  
✅ `20:51:48` Enabled again  
✅ `20:51:50` e2e64-person-145409 signs in to Authelia again (it restarted)  
✅ `20:51:51` …a new sign-in works and reaches the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `70` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `70` |

ℹ️ `20:51:51` Cleaning up test resources...  
