# Lamaste E2E: 70 — App plugin agent half: a key directory apart from its data (Three-VM)

> Started at `2026-12-24 21:03:42 UTC`


## Pre-flight

✅ `21:03:42` Onboarding is complete  
✅ `21:03:42` Agent test-agent is enrolled on the host  
✅ `21:03:43` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `21:03:43` The agent VM's lamaste-agent has the apphost command  
ℹ️ `21:03:43` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## 1.0.0 asks for no key directory

✅ `21:03:44` Fixtures built: @lamalibre/e2e-apphost-keys-server 1.0.0 (no key directory) and 1.1.0 (agent.service.keysDir)  
✅ `21:04:08` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-keys-server, @lamalibre/e2e-apphost-keys-agent )  
✅ `21:04:08` The agent VM reaches it at http://10.13.37.1:4874  
✅ `21:04:09` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T21:04:09.603Z"})  
✅ `21:04:09` …through its own OIDC client  
✅ `21:04:11` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `21:04:16` Installed @lamalibre/e2e-apphost-keys-server@1.0.0 and approved its agent half  
✅ `21:04:16` The approval preview names no key directory  
✅ `21:04:27` Hosted on test-agent ()  
✅ `21:04:27` The agent half is given no LAMASTE_APP_KEYS_DIR  
✅ `21:04:27` No /var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `21:04:27` Its unit names no key directory  
✅ `21:04:27` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys alone  
✅ `21:04:27` Sandbox: no key directory to write  
✅ `21:04:27` Sandbox: the key tree is out of its reach (ENOENT)  

## 1.1.0 asks for a key directory

✅ `21:04:27` Auto-approve is on for e2e-apphost-keys  
✅ `21:04:28` The update waits for an administrator despite auto-approve  
✅ `21:04:28` …withheld: it asks for a key directory  
✅ `21:04:28` The pending update shows the key directory it asks for  
✅ `21:04:28` Audit: hooks.auto-approve.withheld, code agent-half.keys-dir  
✅ `21:04:28` Until it is approved, 1.0.0 stays  
✅ `21:04:36` The update succeeded ()  
✅ `21:04:36` The approved agent half has a key directory  
✅ `21:04:36` /var/lib/lamalibre/app-keys is root's, 0755  
✅ `21:04:36` /var/lib/lamalibre/app-keys/e2e-apphost-keys: 0700, the agent half's account's  
✅ `21:04:36` Unit: Environment=LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `21:04:36` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys  
✅ `21:04:36` Unit: ReadWritePaths=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `21:04:36` systemctl show: ReadWritePaths= both directories  
✅ `21:04:36` 1.1.0 answers through the tunnel  
✅ `21:04:36` …with the data 1.0.0 kept  
✅ `21:04:36` …given LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `21:04:36` …where it keeps its key  
✅ `21:04:37` The key file is 0600, the account's  
✅ `21:04:37` No key file anywhere under /var/lib/lamalibre/apps: a backup of it holds no key  
✅ `21:04:37` Sandbox: it writes its key directory  
✅ `21:04:37` Sandbox: …and its data directory  
✅ `21:04:37` Sandbox: the rest of the key tree stays out of its reach (EROFS)  

## Unhosting keeps the key directory

✅ `21:04:47` The unhosting succeeded ()  
✅ `21:04:47` Unhosted: no unit  
✅ `21:04:47` Unhosted: the key directory stays, still the account's  
✅ `21:04:47` …with the key in it  
✅ `21:04:47` …and the data directory beside it  
✅ `21:04:48` The relay's retained-data record names the key directory a purge deletes  
✅ `21:05:00` Hosted again ()  
✅ `21:05:00` Hosted again, the agent half finds the same key  

## Uninstalling with purge deletes the key directory

✅ `21:05:11` Uninstalled with purge ()  
✅ `21:05:11` Purged: no key directory  
✅ `21:05:11` …deleted through the key tree's root-only trash  
✅ `21:05:11` …which holds nothing afterwards  
✅ `21:05:11` Purged: no data directory  
✅ `21:05:11` Purged: no lamaste-app-e2e-apphost-keys account or group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `21:05:11` Cleaning up test resources...  
