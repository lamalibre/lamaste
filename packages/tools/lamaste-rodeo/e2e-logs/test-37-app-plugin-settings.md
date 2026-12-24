# Lamaste E2E: 37 — App plugin settings and secrets (Three-VM)

> Started at `2026-12-24 19:53:58 UTC`


## Pre-flight

✅ `19:53:58` Onboarding is complete  
✅ `19:53:58` Agent test-agent is enrolled on the host  
✅ `19:53:58` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:53:59` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:53:59` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Fixtures, the stand-in Feria and the test secrets

✅ `19:53:59` Fixtures built: @lamalibre/e2e-apphost-cfg-server 1.0.0, 2.0.0 and 3.0.0 (settings v1, v2, v3) with their agent packages  
✅ `19:54:21` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-cfg-server, @lamalibre/e2e-apphost-cfg-agent )  
✅ `19:54:22` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:54:23` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:54:23.379Z"})  
✅ `19:54:23` …through its own OIDC client  
✅ `19:54:23` Test secret A: 48 hex characters, made on the host VM in a 0600 file  
✅ `19:54:23` Test secret B, for the CLI  
✅ `19:54:23` Their digests are known; the secrets never leave the host VM  
✅ `19:54:24` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  

## Install and host 1.0.0

✅ `19:54:29` Installed @lamalibre/e2e-apphost-cfg-server@1.0.0 and approved its agent half  
✅ `19:54:39` Hosted on test-agent ()  
✅ `19:54:53` The relay's health of the hosting is up  

## Before anything is configured

✅ `19:54:53` GET /api/plugins/e2e-apphost-cfg/settings answers  
✅ `19:54:53` It lists the manifest's fields  
✅ `19:54:53` …with their types  
✅ `19:54:53` …read live from the agent half  
✅ `19:54:53` …which the relay synced at 2026-12-24T19:54:53.290Z  
✅ `19:54:53` Not configured: apiKey is missing  
✅ `19:54:53` apiKey: { set: false }  
✅ `19:54:53` The other fields show their defaults (region has none)  
✅ `19:54:53` Revision 0  
✅ `19:54:53` The hosting: test-agent, up  
✅ `19:54:53` GET /api/plugins: e2e-apphost-cfg needs configuration (apiKey)  
✅ `19:54:53` GET /api/plugins/e2e-apphost-cfg says the same  
✅ `19:54:53` The agent half: schema 1, revision 0, not configured  
✅ `19:54:53` …and it holds no secret  
✅ `19:54:53` No settings.json or secrets.json yet: hosting takes no settings  

## Values that do not suit their fields are refused

✅ `19:54:54` Four values that do not suit their fields: 400  
✅ `19:54:54` A setting the schema does not know is counted under _: 1 unknown setting  
✅ `19:54:54` …never named: the errors are keyed by the schema's fields and _ alone  
✅ `19:54:54` apiKey in values: Is a secret; send it in secrets  
✅ `19:54:54` retries 987654321: Must be at most 10  
✅ `19:54:54` region: Must be one of the options  
✅ `19:54:54` The answer never repeats e2e-colour-6b1d  
✅ `19:54:54` The answer never repeats e2e-unknown-7f3a  
✅ `19:54:54` The answer never repeats e2e-misplaced-9b2e  
✅ `19:54:54` The answer never repeats 987654321  
✅ `19:54:54` The answer never repeats e2e-region-3f8a  
✅ `19:54:54` A schedule against its pattern passes the panel, which never runs a manifest's pattern, and is refused by the agent half (422)  
✅ `19:54:54` schedule: Does not match the required format  
✅ `19:54:54` …without repeating the value  
✅ `19:54:54` The agent half was asked once — for the pattern  
✅ `19:54:54` …and never for the values the panel refused  
✅ `19:54:54` Nothing changed in the agent half  

## A secret set through the API reaches the agent half alone

✅ `19:54:55` PUT /api/plugins/e2e-apphost-cfg/settings with secret A, from a 0600 file on the host VM: 200  
✅ `19:54:55` Revision 1, configured, nothing missing  
✅ `19:54:55` The answer says when apiKey was set, and nothing else about it  
✅ `19:54:55` GET: apiKey { set: true, setAt: 2026-12-24T19:54:54.958Z }  
✅ `19:54:55` GET: live, configured, region eu  
✅ `19:54:55` The agent half holds secret A: the SHA-256 of what it holds is secret A's  
✅ `19:54:55` …at revision 1, configured, region eu, retries still the default  
✅ `19:54:55` It saw the change (onChange), logged without a value  
✅ `19:54:55` GET /api/plugins: configured  
✅ `19:54:55` Audit: plugin.settings.updated with key names only (secretsSet apiKey, changed region)  

## A stale revision is refused; /admin/settings is not forwarded

✅ `19:54:55` An update edited at revision 0, now 1: 409  
✅ `19:54:55` …revision_mismatch, with the current revision  
✅ `19:54:56` GET /api/e2e-apphost-cfg/settings through the forwarder: 404  
✅ `19:54:56` GET /api/e2e-apphost-cfg/settings/reload through the forwarder: 404  
✅ `19:54:56` GET /api/e2e-apphost-cfg/Settings through the forwarder: 404  
✅ `19:54:56` GET /api/e2e-apphost-cfg/%73ettings through the forwarder: 404  
✅ `19:54:56` PUT /api/e2e-apphost-cfg/settings: 404 — no admin writes around the panel's checks  
✅ `19:54:57` POST /api/e2e-apphost-cfg/settings/reload: 404  
✅ `19:54:57` The agent half saw none of them  
✅ `19:54:57` …and nothing changed  

## lamaste-server plugins configure --secrets-stdin, its arguments sampled

✅ `19:54:58` plugins configure e2e-apphost-cfg --secrets-stdin --set retries=7 --set region=us, secret B on stdin (s
  verbose   boolean  false                         Verbose logging · default false

  Configured
  Read from the agent half
  Hosted on agent test-agent, up since 2026-12-24T19:54:51.444Z (6s ago))  
✅ `19:54:58` Its output holds no secret  
✅ `19:54:58` apiKey was set again (2026-12-24T19:54:58.131Z)  
✅ `19:54:58` …in one update with retries 7 and region us (revision 2)  
✅ `19:54:58` The agent half holds secret B  
✅ `19:55:00` plugins configure e2e-apphost-cfg --clear region (s
  verbose   boolean  false                         Verbose logging · default false

  Configured
  Read from the agent half
  Hosted on agent test-agent, up since 2026-12-24T19:54:51.444Z (8s ago))  
✅ `19:55:00` region is unset again, it has no default (revision 3)  
✅ `19:55:01` --set apiKey=… is refused: a secret is never taken from the command line  
✅ `19:55:01` …the refusal points to --secrets-stdin  
✅ `19:55:01` …without repeating the value  
✅ `19:55:01` …and nothing changed  
✅ `19:55:02` plugins settings e2e-apphost-cfg --json  
✅ `19:55:02` …shows apiKey set  
✅ `19:55:02` …and no secret  
✅ `19:55:03` Every process's arguments were sampled throughout (40 samples)…  
✅ `19:55:03` …while lamaste-server configured the plugin (15 lines)  
✅ `19:55:03` No process had a test secret in its arguments — the CLI's curl included  
✅ `19:55:03` …or in its environment  
✅ `19:55:03` Audit: the CLI's update is recorded like the API's  

## On the agent VM: settings.json and secrets.json

✅ `19:55:03` settings.json: 0600, the account's  
✅ `19:55:03` secrets.json: 0600, the account's  
✅ `19:55:03` secrets.json holds apiKey…  
✅ `19:55:03` …whose value is secret B (by digest)  
✅ `19:55:03` settings.json: revision 3, the values set — retries; region was cleared — and no apiKey  
✅ `19:55:03` …retries recorded with its type: integer 7  
✅ `19:55:03` The secret is in no other file of the data directory, settings.json included  
✅ `19:55:03` …nor in the agent half's config or code  
✅ `19:55:03` …nor in the agent's own state and logs: it never went through the agent's sync  
✅ `19:55:03` …nor in the agent VM's journal  

## Update to 2.0.0: the schema change previewed, a retyped value dropped

✅ `19:55:03` 2.0.0 waits for approval: its agent half changed  
✅ `19:55:03` Preview: retries is retyped, integer to string — its value will be dropped  
✅ `19:55:03` Preview: endpoint becomes required  
✅ `19:55:03` Preview: endpoint added (a string), nothing removed  
✅ `19:55:03` Preview: no secret becomes a plain field  
✅ `19:55:04` GET /api/plugins/e2e-apphost-cfg/hooks shows the same preview  
✅ `19:55:11` The update succeeded ()  
✅ `19:55:11` The hosting is up on 2.0.0  
✅ `19:55:11` GET: the fields of 2.0.0  
✅ `19:55:11` It needs configuration again: endpoint is missing  
✅ `19:55:11` retries is the string "3", 2.0.0's default: the stored 7 was dropped, not converted  
✅ `19:55:11` The secret stays set, as it was  
✅ `19:55:11` GET /api/plugins: needs configuration (endpoint)  
✅ `19:55:12` The agent half: schema 2, revision 3 — the update changed no value an admin set  
✅ `19:55:12` It dropped the retyped value from its store  
✅ `19:55:12` …and kept secret B  
✅ `19:55:12` settings.json on the agent VM: schema 2, no retries  
✅ `19:55:12` endpoint filled in  
✅ `19:55:12` …configured again (revision 4)  

## Unhosting keeps the settings; hosting again brings them back

✅ `19:55:22` Unhosted, the data kept ()  
✅ `19:55:23` settings.json and secrets.json stay in the kept data directory  
✅ `19:55:23` …secret B with them  
✅ `19:55:23` Not hosted: a change is refused (503)  
✅ `19:55:23` …hosting_offline  
✅ `19:55:34` Hosted again ()  
✅ `19:55:53` The hosting is up again  
✅ `19:55:53` Read live: revision 4, configured — the settings came back  
✅ `19:55:53` …the same values, the same secret  
✅ `19:55:53` The agent half holds secret B again  

## The test secrets are nowhere on the relay

✅ `19:55:54` No file under /etc/lamalibre, /var/lib/lamalibre, /opt/lamalibre, /var/log, /tmp or /run holds one  
✅ `19:55:54` …a search that finds what is there (31 files under /etc/lamalibre name the plugin)  
✅ `19:55:54` state.db, dumped, holds none  
✅ `19:55:54` …a dump of 835 lines, plugin_settings in it  
✅ `19:55:54` The host's journal since the spec started holds none (1550 lines)  
✅ `19:55:54` No API answer the spec read holds one (35 answers: settings, plugins, hosting, hooks, operations, audit log, agents, notifications)  
✅ `19:55:54` The relay's cache (plugin_settings): revision 4, configured  
✅ `19:55:54` …which keeps when apiKey was set, a timestamp  
✅ `19:55:54` …and no apiKey among its values  

## Update to 3.0.0: a secret turned plain waits for the admin, auto-approve or not

✅ `19:55:54` Auto-approve is on for e2e-apphost-cfg  
✅ `19:55:55` 3.0.0 is staged and waits for approval, auto-approve on  
✅ `19:55:55` Preview: apiKey turns from a secret into a plain field (secretToPlain)  
✅ `19:55:55` …retyped secret to string  
✅ `19:55:55` It waits for approval because a secret turns plain (approvalRequired: settings.secret-to-plain)  
✅ `19:55:55` Auto-approve withheld: it turns secret settings into plain ones (apiKey) — what is typed into them next is kept on the relay and shown in clear  
✅ `19:55:55` Audit: hooks.auto-approve.withheld, settings.secret-to-plain  
✅ `19:55:55` GET /api/plugins/e2e-apphost-cfg/hooks shows it pending  
✅ `19:55:55` Until it is approved, 2.0.0 stays…  
✅ `19:55:55` …and the agent half holds secret B, schema 2  
✅ `19:56:03` Approved by the admin, the update to 3.0.0 succeeded ()  
✅ `19:56:03` The hosting is up on 3.0.0  
✅ `19:56:03` The agent half, schema 3, dropped the secret: no apiKey secret, no apiKey value — never moved into its settings  
✅ `19:56:03` On the agent VM: settings.json (schema 3) has no apiKey, secrets.json no longer holds it  
✅ `19:56:03` GET settings: apiKey is a plain string field…  
✅ `19:56:03` …without a value  
✅ `19:56:03` …and the plugin needs configuration: apiKey is missing  
✅ `19:56:04` GET /api/plugins: needs configuration (apiKey)  
✅ `19:56:04` The relay's cache: schema 3, no secret, no apiKey value  
✅ `19:56:04` Secret B (and A) is on no relay file, in no state.db row, journal line or answer after the update  

## Uninstalling with purge removes the settings on both sides

✅ `19:56:15` Uninstalled with purge ()  
✅ `19:56:16` GET settings: 404, the plugin is gone  
✅ `19:56:16` No plugin_settings row left on the relay  
✅ `19:56:16` No data directory on the agent VM: settings.json and secrets.json are gone  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `159` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `159` |

ℹ️ `19:56:16` Cleaning up test resources...  
