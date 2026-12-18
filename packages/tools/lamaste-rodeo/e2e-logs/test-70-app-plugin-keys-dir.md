# Lamaste E2E: 70 — App plugin agent half: a key directory apart from its data (Three-VM)

> Started at `2026-12-18 23:35:35 UTC`


## Pre-flight

✅ `23:35:35` Onboarding is complete  
✅ `23:35:35` Agent test-agent is enrolled on the host  
✅ `23:35:35` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:35:36` The agent VM's lamaste-agent has the apphost command  
ℹ️ `23:35:36` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## 1.0.0 asks for no key directory

✅ `23:35:36` Fixtures built: @lamalibre/e2e-apphost-keys-server 1.0.0 (no key directory) and 1.1.0 (agent.service.keysDir)  
✅ `23:35:51` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-keys-server, @lamalibre/e2e-apphost-keys-agent )  
✅ `23:35:51` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:35:52` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:35:52.480Z"})  
✅ `23:35:52` …through its own OIDC client  
✅ `23:35:53` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:35:58` Installed @lamalibre/e2e-apphost-keys-server@1.0.0 and approved its agent half  
✅ `23:35:58` The approval preview names no key directory  
✅ `23:36:08` Hosted on test-agent ()  
✅ `23:36:08` The agent half is given no LAMASTE_APP_KEYS_DIR  
✅ `23:36:08` No /var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `23:36:08` Its unit names no key directory  
✅ `23:36:08` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys alone  
✅ `23:36:08` Sandbox: no key directory to write  
✅ `23:36:08` Sandbox: the key tree is out of its reach (ENOENT)  

## 1.1.0 asks for a key directory

✅ `23:36:09` Auto-approve is on for e2e-apphost-keys  
✅ `23:36:09` The update waits for an administrator despite auto-approve  
✅ `23:36:09` …withheld: it asks for a key directory  
✅ `23:36:09` The pending update shows the key directory it asks for  
✅ `23:36:09` Audit: hooks.auto-approve.withheld, code agent-half.keys-dir  
✅ `23:36:09` Until it is approved, 1.0.0 stays  
✅ `23:36:17` The update succeeded ()  
✅ `23:36:17` The approved agent half has a key directory  
✅ `23:36:17` /var/lib/lamalibre/app-keys is root's, 0755  
✅ `23:36:17` /var/lib/lamalibre/app-keys/e2e-apphost-keys: 0700, the agent half's account's  
✅ `23:36:17` Unit: Environment=LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `23:36:17` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys  
✅ `23:36:17` Unit: ReadWritePaths=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `23:36:17` systemctl show: ReadWritePaths= both directories  
✅ `23:36:17` 1.1.0 answers through the tunnel  
✅ `23:36:17` …with the data 1.0.0 kept  
✅ `23:36:17` …given LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `23:36:17` …where it keeps its key  
✅ `23:36:17` The key file is 0600, the account's  
✅ `23:36:17` No key file anywhere under /var/lib/lamalibre/apps: a backup of it holds no key  
✅ `23:36:17` Sandbox: it writes its key directory  
✅ `23:36:17` Sandbox: …and its data directory  
✅ `23:36:17` Sandbox: the rest of the key tree stays out of its reach (EROFS)  

## Unhosting keeps the key directory

✅ `23:36:28` The unhosting succeeded ()  
✅ `23:36:28` Unhosted: no unit  
✅ `23:36:28` Unhosted: the key directory stays, still the account's  
✅ `23:36:28` …with the key in it  
✅ `23:36:28` …and the data directory beside it  
✅ `23:36:28` The relay's retained-data record names the key directory a purge deletes  
✅ `23:36:39` Hosted again ()  
✅ `23:36:39` Hosted again, the agent half finds the same key  

## Uninstalling with purge deletes the key directory

✅ `23:36:49` Uninstalled with purge ()  
✅ `23:36:50` Purged: no key directory  
✅ `23:36:50` …deleted through the key tree's root-only trash  
✅ `23:36:50` …which holds nothing afterwards  
✅ `23:36:50` Purged: no data directory  
✅ `23:36:50` Purged: no lamaste-app-e2e-apphost-keys account or group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `23:36:50` Cleaning up test resources...  
