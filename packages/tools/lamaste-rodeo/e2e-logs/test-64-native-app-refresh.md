# Lamaste E2E: 64 — Native app: refresh tokens and grants (Three-VM)

> Started at `2026-12-18 23:22:09 UTC`


## Pre-flight

✅ `23:22:10` Onboarding is complete  
✅ `23:22:10` Agent test-agent is enrolled on the host  
✅ `23:22:10` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:22:10` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:22:10` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e64app.test.lamaste.local  
✅ `23:22:11` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## The plugin's site, a native client, a person signed in to Authelia

✅ `23:22:20` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat64-server, @lamalibre/e2e-nat64-agent )  
✅ `23:22:20` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:22:21` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:22:21.911Z"})  
✅ `23:22:21` …through its own OIDC client  
✅ `23:22:22` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:22:24` User e2e64-person-636129 created  
✅ `23:22:28` Installed and approved: e2e-nat64  
✅ `23:22:31` Its web surface created on e2e64app.test.lamaste.local  
✅ `23:22:41` Hosted on test-agent ()  
✅ `23:22:41` Ready and served  
✅ `23:22:42` Native client lamaste-native-e2e64app registered for the site  
✅ `23:22:42` e2e64-person-636129 entitled as viewer  
✅ `23:22:42` Authelia knows the client; e2e64-person-636129 is in the audience  
✅ `23:23:02` e2e64-person-636129 signed in to Authelia from the visitor VM  

## Rotation, the grace window, and a spent token reused

✅ `23:23:03` Signed in on "E2E Phone"  
✅ `23:23:03` Its access token reaches the plugin  
✅ `23:23:03` Refreshed: 200  
✅ `23:23:03` …a new refresh token and a new access token  
✅ `23:23:03` …the new access token reaches the plugin  
✅ `23:23:04` The spent token again, within 30 s (a lost answer retried): 200  
✅ `23:23:04` …the very same answer, replayed  
✅ `23:23:04` …the grant stays live  
✅ `23:23:04` Refreshed again  
ℹ️ `23:23:04` Waiting out the grace window of the token just spent (30 s)...  
✅ `23:23:36` The spent token after its window: 400 invalid_grant  
✅ `23:23:37` …the grant ended: reuse  
✅ `23:23:37` Its live access token is refused at once: 401 invalid_token  
✅ `23:23:37` …and the one before it  
✅ `23:23:37` Its current refresh token: 400 invalid_grant  
✅ `23:23:37` Audited once: native-app.grant.reuse-detected  
✅ `23:23:37` Admins notified of the reuse  

## The app signs out (token revocation)

✅ `23:23:38` Signed in on "E2E Tablet"  
✅ `23:23:38` POST /api/oidc/revocation with its refresh token: 200  
✅ `23:23:38` …the grant ended: revoked_by_client  
✅ `23:23:38` …its access token is refused at once  

## Grants per device: listed and ended by the administrator

✅ `23:23:40` GET …/grants?status=live: "E2E Laptop" and "E2E Watch"  
✅ `23:23:40` …status=ended: the phone (reuse) and the tablet (signed out)  
✅ `23:23:40` …each with a summary of its user agent  
✅ `23:23:40` lamaste-server native-apps grants lamaste-native-e2e64app --status all --json: the four devices  
✅ `23:23:41` lamaste-server users native-grants e2e64-person-636129 --json: the person's live devices  
✅ `23:23:41` lamaste-server native-apps revoke --grant: one grant ended  
✅ `23:23:41` …revoked_by_admin  
✅ `23:23:41` …its access token refused at once  
✅ `23:23:42` …its refresh token refused  
✅ `23:23:42` DELETE /api/native-apps/lamaste-native-e2e64app/grants/<id>: one grant ended  
✅ `23:23:42` …revoked_by_admin  
✅ `23:23:42` …its access token refused at once  
✅ `23:23:42` …its refresh token refused  
✅ `23:23:42` Audited: native-app.grant.revoked, revoked_by_admin, twice  

## Lifetimes: absolute and idle

✅ `23:23:44` Two more devices signed in, both reaching the plugin  
✅ `23:23:44` "E2E Desk"'s grant moved past its absolute lifetime (its row in state.db, as the database's owner)  
✅ `23:23:44` …its access token is refused at once, unexpired as it is  
✅ `23:23:44` …its refresh: 400 invalid_grant  
✅ `23:23:44` …ended: absolute_expired  
✅ `23:23:44` "E2E Car"'s grant made idle a minute longer than the client's 30 days  
✅ `23:23:45` …its access token is refused at once  
✅ `23:23:45` …its refresh: 400 invalid_grant  
✅ `23:23:45` …ended: idle_expired  

## The client disabled, then enabled again

✅ `23:23:46` PATCH /api/native-apps/lamaste-native-e2e64app {enabled: false}  
✅ `23:23:46` …its live grant ended: client_disabled  
✅ `23:23:47` …its access token refused  
✅ `23:23:47` …its refresh refused  
✅ `23:23:47` Authelia no longer knows the client: nobody signs in with it  
✅ `23:23:48` Enabled again  
✅ `23:23:49` e2e64-person-636129 signs in to Authelia again (it restarted)  
✅ `23:23:50` …a new sign-in works and reaches the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `70` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `70` |

ℹ️ `23:23:50` Cleaning up test resources...  
