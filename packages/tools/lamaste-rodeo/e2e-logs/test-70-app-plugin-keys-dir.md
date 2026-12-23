# Lamaste E2E: 70 — App plugin agent half: a key directory apart from its data (Three-VM)

> Started at `2026-12-19 10:13:49 UTC`


## Pre-flight

✅ `10:13:49` Onboarding is complete  
✅ `10:13:50` Agent test-agent is enrolled on the host  
✅ `10:13:50` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:13:50` The agent VM's lamaste-agent has the apphost command  
ℹ️ `10:13:50` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## 1.0.0 asks for no key directory

✅ `10:13:51` Fixtures built: @lamalibre/e2e-apphost-keys-server 1.0.0 (no key directory) and 1.1.0 (agent.service.keysDir)  
✅ `10:14:06` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-keys-server, @lamalibre/e2e-apphost-keys-agent )  
✅ `10:14:06` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:14:07` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:14:07.792Z"})  
✅ `10:14:07` …through its own OIDC client  
✅ `10:14:08` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:14:13` Installed @lamalibre/e2e-apphost-keys-server@1.0.0 and approved its agent half  
✅ `10:14:14` The approval preview names no key directory  
✅ `10:14:24` Hosted on test-agent ()  
✅ `10:14:24` The agent half is given no LAMASTE_APP_KEYS_DIR  
✅ `10:14:25` No /var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `10:14:25` Its unit names no key directory  
✅ `10:14:25` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys alone  
✅ `10:14:25` Sandbox: no key directory to write  
✅ `10:14:25` Sandbox: the key tree is out of its reach (ENOENT)  

## 1.1.0 asks for a key directory

✅ `10:14:25` Auto-approve is on for e2e-apphost-keys  
✅ `10:14:25` The update waits for an administrator despite auto-approve  
✅ `10:14:25` …withheld: it asks for a key directory  
✅ `10:14:25` The pending update shows the key directory it asks for  
✅ `10:14:26` Audit: hooks.auto-approve.withheld, code agent-half.keys-dir  
✅ `10:14:26` Until it is approved, 1.0.0 stays  
✅ `10:14:34` The update succeeded ()  
✅ `10:14:34` The approved agent half has a key directory  
✅ `10:14:34` /var/lib/lamalibre/app-keys is root's, 0755  
✅ `10:14:34` /var/lib/lamalibre/app-keys/e2e-apphost-keys: 0700, the agent half's account's  
✅ `10:14:34` Unit: Environment=LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `10:14:34` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost-keys  
✅ `10:14:34` Unit: ReadWritePaths=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `10:14:34` systemctl show: ReadWritePaths= both directories  
✅ `10:14:34` 1.1.0 answers through the tunnel  
✅ `10:14:34` …with the data 1.0.0 kept  
✅ `10:14:34` …given LAMASTE_APP_KEYS_DIR=/var/lib/lamalibre/app-keys/e2e-apphost-keys  
✅ `10:14:34` …where it keeps its key  
✅ `10:14:34` The key file is 0600, the account's  
✅ `10:14:34` No key file anywhere under /var/lib/lamalibre/apps: a backup of it holds no key  
✅ `10:14:34` Sandbox: it writes its key directory  
✅ `10:14:34` Sandbox: …and its data directory  
✅ `10:14:34` Sandbox: the rest of the key tree stays out of its reach (EROFS)  

## Unhosting keeps the key directory

✅ `10:14:45` The unhosting succeeded ()  
✅ `10:14:45` Unhosted: no unit  
✅ `10:14:45` Unhosted: the key directory stays, still the account's  
✅ `10:14:45` …with the key in it  
✅ `10:14:45` …and the data directory beside it  
✅ `10:14:46` The relay's retained-data record names the key directory a purge deletes  
✅ `10:14:57` Hosted again ()  
✅ `10:14:57` Hosted again, the agent half finds the same key  

## Uninstalling with purge deletes the key directory

✅ `10:15:08` Uninstalled with purge ()  
✅ `10:15:08` Purged: no key directory  
✅ `10:15:08` …deleted through the key tree's root-only trash  
✅ `10:15:08` …which holds nothing afterwards  
✅ `10:15:08` Purged: no data directory  
✅ `10:15:08` Purged: no lamaste-app-e2e-apphost-keys account or group  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `56` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `56` |

ℹ️ `10:15:08` Cleaning up test resources...  
