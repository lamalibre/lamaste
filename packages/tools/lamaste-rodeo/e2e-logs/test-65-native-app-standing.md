# Lamaste E2E: 65 — Native app: sign-ins end with the person's standing (Three-VM)

> Started at `2026-12-18 23:24:06 UTC`


## Pre-flight

✅ `23:24:06` Onboarding is complete  
✅ `23:24:07` Agent test-agent is enrolled on the host  
✅ `23:24:07` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:24:07` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:24:07` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e65app.test.lamaste.local  
✅ `23:24:07` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## Two plugins on one site, a native client, four people signed in

✅ `23:24:08` Fixtures built: e2e-nat65a (signInEvents, a web tree), e2e-nat65b  
✅ `23:24:23` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat65a-server, @lamalibre/e2e-nat65a-agent, @lamalibre/e2e-nat65b-server, @lamalibre/e2e-nat65b-agent )  
✅ `23:24:23` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:24:25` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:24:25.092Z"})  
✅ `23:24:25` …through its own OIDC client  
✅ `23:24:25` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:24:27` User e2e65-disabled-636246 created  
✅ `23:24:29` User e2e65-erased-636246 created  
✅ `23:24:30` User e2e65-member-636246 created  
✅ `23:24:31` User e2e65-roleless-636246 created  
✅ `23:24:36` Installed and approved: e2e-nat65a  
✅ `23:24:36` …its approved identity block declares signInEvents  
✅ `23:24:40` Installed and approved: e2e-nat65b  
✅ `23:24:40` …its identity block does not  
✅ `23:24:42` e2e-nat65a's web surface created on e2e65app.test.lamaste.local  
✅ `23:24:53` e2e-nat65a hosted ()  
✅ `23:25:04` e2e-nat65b hosted ()  
✅ `23:25:04` Both ready, the site served  
✅ `23:25:05` e2e-nat65b joins the site  
✅ `23:25:06` Native client lamaste-native-e2e65app registered for the site  
✅ `23:25:06` e2e65-disabled-636246, e2e65-erased-636246 and e2e65-member-636246 entitled on both plugins; e2e65-roleless-636246 on e2e-nat65a alone  
✅ `23:25:07` Authelia knows the client; the audiences hold the people  
✅ `23:25:37` The four signed in to Authelia from the visitor VM  
✅ `23:25:40` Each signed in on their device; each reaches e2e-nat65a  
✅ `23:25:40` Four live grants  

## Sign-in events reach the plugin that declares them, and only it

✅ `23:25:40` e2e-nat65a's agent half holds one sign-in event per person, naming lamaste-native-e2e65app  
✅ `23:25:40` …each with its time, a sequence number and the client's kind  
✅ `23:25:41` e2e-nat65b declares none: its agent half holds no event  
✅ `23:25:41` …and never received the call  

## Disabled, erased, removed from the domain, role lost

✅ `23:25:42` e2e65-disabled-636246 disabled  
✅ `23:25:42` e2e65-erased-636246 deleted and erased  
✅ `23:25:43` e2e65-member-636246 removed from test.lamaste.local's members  
✅ `23:25:43` e2e65-roleless-636246's only entitlement (its Gatekeeper grant) revoked  
✅ `23:25:43` e2e65-disabled-636246's grant ended: standing:disabled  
✅ `23:25:44` …e2e65-disabled-636246's access token is refused (403)  
✅ `23:25:44` …e2e65-disabled-636246's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `23:25:44` e2e65-erased-636246's grant is gone with them: erased, nothing listed  
✅ `23:25:44` …e2e65-erased-636246's access token is refused (403)  
✅ `23:25:44` …e2e65-erased-636246's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `23:25:44` e2e65-member-636246's grant ended: standing:not_member  
✅ `23:25:45` …e2e65-member-636246's access token is refused (403)  
✅ `23:25:45` …e2e65-member-636246's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `23:25:45` e2e65-roleless-636246's grant ended: standing:no_role  
✅ `23:25:45` …e2e65-roleless-636246's access token is refused (401)  
✅ `23:25:45` …e2e65-roleless-636246's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `23:25:46` e2e65-roleless-636246 signs in again without a role: 400 invalid_grant, lamaste_error not_permitted  
✅ `23:25:46` No live grant is left  
✅ `23:25:46` Audited: native-app.grant.revoked — disabled, no_role, not_member, removed (the erased person's grant ended at the removal)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `53` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `53` |

ℹ️ `23:25:46` Cleaning up test resources...  
