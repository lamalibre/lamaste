# Lamaste E2E: 64 — Native app: refresh tokens and grants (Three-VM)

> Started at `2026-12-19 10:00:14 UTC`


## Pre-flight

✅ `10:00:14` Onboarding is complete  
✅ `10:00:14` Agent test-agent is enrolled on the host  
✅ `10:00:15` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:00:15` The agent VM's lamaste-agent has the apphost command  
ℹ️ `10:00:15` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e64app.test.lamaste.local  
✅ `10:00:15` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## The plugin's site, a native client, a person signed in to Authelia

✅ `10:00:25` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat64-server, @lamalibre/e2e-nat64-agent )  
✅ `10:00:25` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:00:27` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:00:26.993Z"})  
✅ `10:00:27` …through its own OIDC client  
✅ `10:00:27` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:00:30` User e2e64-person-674414 created  
✅ `10:00:34` Installed and approved: e2e-nat64  
✅ `10:00:37` Its web surface created on e2e64app.test.lamaste.local  
✅ `10:00:48` Hosted on test-agent ()  
✅ `10:00:48` Ready and served  
✅ `10:00:49` Native client lamaste-native-e2e64app registered for the site  
✅ `10:00:49` e2e64-person-674414 entitled as viewer  
✅ `10:00:49` Authelia knows the client; e2e64-person-674414 is in the audience  
✅ `10:01:02` e2e64-person-674414 signed in to Authelia from the visitor VM  

## Rotation, the grace window, and a spent token reused

✅ `10:01:03` Signed in on "E2E Phone"  
✅ `10:01:03` Its access token reaches the plugin  
✅ `10:01:04` Refreshed: 200  
✅ `10:01:04` …a new refresh token and a new access token  
✅ `10:01:04` …the new access token reaches the plugin  
✅ `10:01:04` The spent token again, within 30 s (a lost answer retried): 200  
✅ `10:01:04` …the very same answer, replayed  
✅ `10:01:04` …the grant stays live  
✅ `10:01:04` Refreshed again  
ℹ️ `10:01:04` Waiting out the grace window of the token just spent (30 s)...  
✅ `10:01:37` The spent token after its window: 400 invalid_grant  
✅ `10:01:37` …the grant ended: reuse  
✅ `10:01:37` Its live access token is refused at once: 401 invalid_token  
✅ `10:01:37` …and the one before it  
✅ `10:01:37` Its current refresh token: 400 invalid_grant  
✅ `10:01:38` Audited once: native-app.grant.reuse-detected  
✅ `10:01:38` Admins notified of the reuse  

## The app signs out (token revocation)

✅ `10:01:39` Signed in on "E2E Tablet"  
✅ `10:01:39` POST /api/oidc/revocation with its refresh token: 200  
✅ `10:01:39` …the grant ended: revoked_by_client  
✅ `10:01:39` …its access token is refused at once  

## Grants per device: listed and ended by the administrator

✅ `10:01:41` GET …/grants?status=live: "E2E Laptop" and "E2E Watch"  
✅ `10:01:41` …status=ended: the phone (reuse) and the tablet (signed out)  
✅ `10:01:41` …each with a summary of its user agent  
✅ `10:01:41` lamaste-server native-apps grants lamaste-native-e2e64app --status all --json: the four devices  
✅ `10:01:42` lamaste-server users native-grants e2e64-person-674414 --json: the person's live devices  
✅ `10:01:42` lamaste-server native-apps revoke --grant: one grant ended  
✅ `10:01:42` …revoked_by_admin  
✅ `10:01:42` …its access token refused at once  
✅ `10:01:42` …its refresh token refused  
✅ `10:01:43` DELETE /api/native-apps/lamaste-native-e2e64app/grants/<id>: one grant ended  
✅ `10:01:43` …revoked_by_admin  
✅ `10:01:43` …its access token refused at once  
✅ `10:01:43` …its refresh token refused  
✅ `10:01:43` Audited: native-app.grant.revoked, revoked_by_admin, twice  

## Lifetimes: absolute and idle

✅ `10:01:45` Two more devices signed in, both reaching the plugin  
✅ `10:01:46` "E2E Desk"'s grant moved past its absolute lifetime (its row in state.db, as the database's owner)  
✅ `10:01:46` …its access token is refused at once, unexpired as it is  
✅ `10:01:46` …its refresh: 400 invalid_grant  
✅ `10:01:46` …ended: absolute_expired  
✅ `10:01:46` "E2E Car"'s grant made idle a minute longer than the client's 30 days  
✅ `10:01:46` …its access token is refused at once  
✅ `10:01:47` …its refresh: 400 invalid_grant  
✅ `10:01:47` …ended: idle_expired  

## The client disabled, then enabled again

✅ `10:01:48` PATCH /api/native-apps/lamaste-native-e2e64app {enabled: false}  
✅ `10:01:49` …its live grant ended: client_disabled  
✅ `10:01:49` …its access token refused  
✅ `10:01:49` …its refresh refused  
✅ `10:01:49` Authelia no longer knows the client: nobody signs in with it  
✅ `10:01:50` Enabled again  
✅ `10:01:52` e2e64-person-674414 signs in to Authelia again (it restarted)  
✅ `10:01:53` …a new sign-in works and reaches the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `70` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `70` |

ℹ️ `10:01:53` Cleaning up test resources...  
