# Lamaste E2E: 65 — Native app: sign-ins end with the person's standing (Three-VM)

> Started at `2026-12-19 10:02:10 UTC`


## Pre-flight

✅ `10:02:10` Onboarding is complete  
✅ `10:02:10` Agent test-agent is enrolled on the host  
✅ `10:02:11` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:02:11` The agent VM's lamaste-agent has the apphost command  
ℹ️ `10:02:11` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e65app.test.lamaste.local  
✅ `10:02:11` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## Two plugins on one site, a native client, four people signed in

✅ `10:02:13` Fixtures built: e2e-nat65a (signInEvents, a web tree), e2e-nat65b  
✅ `10:02:28` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat65a-server, @lamalibre/e2e-nat65a-agent, @lamalibre/e2e-nat65b-server, @lamalibre/e2e-nat65b-agent )  
✅ `10:02:28` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:02:29` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:02:29.911Z"})  
✅ `10:02:29` …through its own OIDC client  
✅ `10:02:30` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:02:32` User e2e65-disabled-674530 created  
✅ `10:02:34` User e2e65-erased-674530 created  
✅ `10:02:35` User e2e65-member-674530 created  
✅ `10:02:37` User e2e65-roleless-674530 created  
✅ `10:02:41` Installed and approved: e2e-nat65a  
✅ `10:02:42` …its approved identity block declares signInEvents  
✅ `10:02:46` Installed and approved: e2e-nat65b  
✅ `10:02:46` …its identity block does not  
✅ `10:02:49` e2e-nat65a's web surface created on e2e65app.test.lamaste.local  
✅ `10:03:00` e2e-nat65a hosted ()  
✅ `10:03:10` e2e-nat65b hosted ()  
✅ `10:03:11` Both ready, the site served  
✅ `10:03:11` e2e-nat65b joins the site  
✅ `10:03:12` Native client lamaste-native-e2e65app registered for the site  
✅ `10:03:13` e2e65-disabled-674530, e2e65-erased-674530 and e2e65-member-674530 entitled on both plugins; e2e65-roleless-674530 on e2e-nat65a alone  
✅ `10:03:14` Authelia knows the client; the audiences hold the people  
✅ `10:03:37` The four signed in to Authelia from the visitor VM  
✅ `10:03:41` Each signed in on their device; each reaches e2e-nat65a  
✅ `10:03:41` Four live grants  

## Sign-in events reach the plugin that declares them, and only it

✅ `10:03:42` e2e-nat65a's agent half holds one sign-in event per person, naming lamaste-native-e2e65app  
✅ `10:03:42` …each with its time, a sequence number and the client's kind  
✅ `10:03:42` e2e-nat65b declares none: its agent half holds no event  
✅ `10:03:43` …and never received the call  

## Disabled, erased, removed from the domain, role lost

✅ `10:03:43` e2e65-disabled-674530 disabled  
✅ `10:03:45` e2e65-erased-674530 deleted and erased  
✅ `10:03:45` e2e65-member-674530 removed from test.lamaste.local's members  
✅ `10:03:45` e2e65-roleless-674530's only entitlement (its Gatekeeper grant) revoked  
✅ `10:03:45` e2e65-disabled-674530's grant ended: standing:disabled  
✅ `10:03:46` …e2e65-disabled-674530's access token is refused (403)  
✅ `10:03:46` …e2e65-disabled-674530's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `10:03:46` e2e65-erased-674530's grant is gone with them: erased, nothing listed  
✅ `10:03:46` …e2e65-erased-674530's access token is refused (403)  
✅ `10:03:46` …e2e65-erased-674530's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `10:03:46` e2e65-member-674530's grant ended: standing:not_member  
✅ `10:03:47` …e2e65-member-674530's access token is refused (403)  
✅ `10:03:47` …e2e65-member-674530's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `10:03:47` e2e65-roleless-674530's grant ended: standing:no_role  
✅ `10:03:47` …e2e65-roleless-674530's access token is refused (401)  
✅ `10:03:47` …e2e65-roleless-674530's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `10:03:48` e2e65-roleless-674530 signs in again without a role: 400 invalid_grant, lamaste_error not_permitted  
✅ `10:03:48` No live grant is left  
✅ `10:03:49` Audited: native-app.grant.revoked — disabled, no_role, not_member, removed (the erased person's grant ended at the removal)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `53` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `53` |

ℹ️ `10:03:49` Cleaning up test resources...  
