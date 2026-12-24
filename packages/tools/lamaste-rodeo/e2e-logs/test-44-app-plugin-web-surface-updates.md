# Lamaste E2E: 44 — App plugin web surface: updates and a rollback (Three-VM)

> Started at `2026-12-24 20:10:22 UTC`


## Pre-flight

✅ `20:10:22` Onboarding is complete  
✅ `20:10:22` Agent test-agent is enrolled on the host  
✅ `20:10:22` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:10:23` The agent VM's lamaste-agent has the apphost command  
ℹ️ `20:10:23` Hosting agent: test-agent, relay domain test.lamaste.local, web surface e2e44web.test.lamaste.local  
✅ `20:10:23` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:10:23` The visitor VM has oathtool (Authelia's second factor)  

## Fixtures; the site created, the plugin approved and hosted; the viewer signed in

✅ `20:10:24` Fixtures built: @lamalibre/e2e-webupd-server 1.0.0, 1.1.0, 1.2.0 (a bad release) with trees v1, v2, v3  
✅ `20:10:45` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-webupd-server, @lamalibre/e2e-webupd-agent )  
✅ `20:10:45` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:10:46` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:10:46.633Z"})  
✅ `20:10:46` …through its own OIDC client  
✅ `20:10:47` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:10:49` User e2e44-viewer created  
✅ `20:10:53` Installed @lamalibre/e2e-webupd-server@1.0.0  
✅ `20:10:54` POST /api/plugins/e2e-webupd/web-surface: the site e2e44web.test.lamaste.local  
✅ `20:10:55` Approved: its agent half, identity block and web tree  
✅ `20:11:05` Hosted on test-agent ()  
✅ `20:11:05` Served: approved, hosted, tree v1 current  
✅ `20:11:06` The store: current → tree v1, the only tree  
✅ `20:11:06` e2e44-viewer entitled as viewer  
✅ `20:11:06` …an active member of the audience  
✅ `20:11:33` e2e44-viewer signed in from the visitor VM  
✅ `20:11:33` GET / as e2e44-viewer: index.html of tree v1  

## Update to 1.1.0: the paths it changes shown, tree v2 approved with it, v1 kept as previous

✅ `20:11:51` The update waited for approval, showing tree v1 → v2 (5 files)  
✅ `20:11:51` …by path: added, removed, changed  
✅ `20:11:51` …and the page it adds among those to look at closely  
✅ `20:11:51` The update succeeded ()  
✅ `20:11:51` current → tree v2, previous → tree v1  
✅ `20:11:51` GET /: index.html of tree v2  
✅ `20:11:51` A script of tree v2: 200  
✅ `20:11:52` A script only tree v1 has is still served — from the previous tree  
✅ `20:11:52` A page only tree v1 has is not served from the previous tree…  
✅ `20:11:52` …the path gets the current shell  
✅ `20:11:52` Served; the approved tree is v2  

## Update to 1.2.0 rolled back: its tree never served

✅ `20:12:09` 1.2.0 waited for approval with tree v3  
✅ `20:12:09` The update was rolled back (agent install:post-tunnel refused: e2e: release 1.2.0 refuses install:post-tunnel)  
✅ `20:12:09` The plugin is 1.1.0 again  
✅ `20:12:10` current still tree v2, previous v1; tree v3 never entered the store  
✅ `20:12:10` GET /: still tree v2  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `39` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `39` |

ℹ️ `20:12:10` Cleaning up test resources...  
