# Lamaste E2E: 65 — Native app: sign-ins end with the person's standing (Three-VM)

> Started at `2026-12-24 20:52:07 UTC`


## Pre-flight

✅ `20:52:07` Onboarding is complete  
✅ `20:52:07` Agent test-agent is enrolled on the host  
✅ `20:52:07` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:52:08` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:52:08` Hosting agent: test-agent, relay domain test.lamaste.local, site e2e65app.test.lamaste.local  
✅ `20:52:08` The agent VM's Node.js has node:sqlite and the visitor VM has oathtool  

## Two plugins on one site, a native client, four people signed in

✅ `20:52:09` Fixtures built: e2e-nat65a (signInEvents, a web tree), e2e-nat65b  
✅ `20:52:24` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-nat65a-server, @lamalibre/e2e-nat65a-agent, @lamalibre/e2e-nat65b-server, @lamalibre/e2e-nat65b-agent )  
✅ `20:52:24` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:52:25` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:52:25.834Z"})  
✅ `20:52:25` …through its own OIDC client  
✅ `20:52:26` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:52:28` User e2e65-disabled-145527 created  
✅ `20:52:29` User e2e65-erased-145527 created  
✅ `20:52:31` User e2e65-member-145527 created  
✅ `20:52:32` User e2e65-roleless-145527 created  
✅ `20:52:37` Installed and approved: e2e-nat65a  
✅ `20:52:37` …its approved identity block declares signInEvents  
✅ `20:52:41` Installed and approved: e2e-nat65b  
✅ `20:52:41` …its identity block does not  
✅ `20:52:44` e2e-nat65a's web surface created on e2e65app.test.lamaste.local  
✅ `20:52:54` e2e-nat65a hosted ()  
✅ `20:53:05` e2e-nat65b hosted ()  
✅ `20:53:05` Both ready, the site served  
✅ `20:53:06` e2e-nat65b joins the site  
✅ `20:53:07` Native client lamaste-native-e2e65app registered for the site  
✅ `20:53:08` e2e65-disabled-145527, e2e65-erased-145527 and e2e65-member-145527 entitled on both plugins; e2e65-roleless-145527 on e2e-nat65a alone  
✅ `20:53:08` Authelia knows the client; the audiences hold the people  
✅ `20:53:47` The four signed in to Authelia from the visitor VM  
✅ `20:53:52` Each signed in on their device; each reaches e2e-nat65a  
✅ `20:53:52` Four live grants  

## Sign-in events reach the plugin that declares them, and only it

✅ `20:53:52` e2e-nat65a's agent half holds one sign-in event per person, naming lamaste-native-e2e65app  
✅ `20:53:53` …each with its time, a sequence number and the client's kind  
✅ `20:53:53` e2e-nat65b declares none: its agent half holds no event  
✅ `20:53:53` …and never received the call  

## Disabled, erased, removed from the domain, role lost

✅ `20:53:54` e2e65-disabled-145527 disabled  
✅ `20:53:55` e2e65-erased-145527 deleted and erased  
✅ `20:53:55` e2e65-member-145527 removed from test.lamaste.local's members  
✅ `20:53:56` e2e65-roleless-145527's only entitlement (its Gatekeeper grant) revoked  
✅ `20:53:56` e2e65-disabled-145527's grant ended: standing:disabled  
✅ `20:53:56` …e2e65-disabled-145527's access token is refused (403)  
✅ `20:53:56` …e2e65-disabled-145527's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `20:53:56` e2e65-erased-145527's grant is gone with them: erased, nothing listed  
✅ `20:53:57` …e2e65-erased-145527's access token is refused (403)  
✅ `20:53:57` …e2e65-erased-145527's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `20:53:57` e2e65-member-145527's grant ended: standing:not_member  
✅ `20:53:57` …e2e65-member-145527's access token is refused (403)  
✅ `20:53:57` …e2e65-member-145527's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `20:53:58` e2e65-roleless-145527's grant ended: standing:no_role  
✅ `20:53:58` …e2e65-roleless-145527's access token is refused (401)  
✅ `20:53:58` …e2e65-roleless-145527's refresh token: 400 invalid_grant (the grant had ended: no lamaste_error)  
✅ `20:53:59` e2e65-roleless-145527 signs in again without a role: 400 invalid_grant, lamaste_error not_permitted  
✅ `20:53:59` No live grant is left  
✅ `20:53:59` Audited: native-app.grant.revoked — disabled, no_role, not_member, removed (the erased person's grant ended at the removal)  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `53` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `53` |

ℹ️ `20:53:59` Cleaning up test resources...  
