# Lamaste E2E: 37 — App plugin settings and secrets (Three-VM)

> Started at `2026-12-18 22:27:04 UTC`


## Pre-flight

✅ `22:27:05` Onboarding is complete  
✅ `22:27:05` Agent test-agent is enrolled on the host  
✅ `22:27:05` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:27:05` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:27:05` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Fixtures, the stand-in Feria and the test secrets

✅ `22:27:06` Fixtures built: @lamalibre/e2e-apphost-cfg-server 1.0.0, 2.0.0 and 3.0.0 (settings v1, v2, v3) with their agent packages  
✅ `22:27:27` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-cfg-server, @lamalibre/e2e-apphost-cfg-agent )  
✅ `22:27:27` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:27:28` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:27:28.425Z"})  
✅ `22:27:28` …through its own OIDC client  
✅ `22:27:28` Test secret A: 48 hex characters, made on the host VM in a 0600 file  
✅ `22:27:28` Test secret B, for the CLI  
✅ `22:27:29` Their digests are known; the secrets never leave the host VM  
✅ `22:27:29` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  

## Install and host 1.0.0

✅ `22:27:34` Installed @lamalibre/e2e-apphost-cfg-server@1.0.0 and approved its agent half  
✅ `22:27:44` Hosted on test-agent ()  
✅ `22:28:04` The relay's health of the hosting is up  

## Before anything is configured

✅ `22:28:04` GET /api/plugins/e2e-apphost-cfg/settings answers  
✅ `22:28:04` It lists the manifest's fields  
✅ `22:28:04` …with their types  
✅ `22:28:04` …read live from the agent half  
✅ `22:28:04` …which the relay synced at 2026-12-18T22:28:04.680Z  
✅ `22:28:04` Not configured: apiKey is missing  
✅ `22:28:04` apiKey: { set: false }  
✅ `22:28:04` The other fields show their defaults (region has none)  
✅ `22:28:04` Revision 0  
✅ `22:28:04` The hosting: test-agent, up  
✅ `22:28:04` GET /api/plugins: e2e-apphost-cfg needs configuration (apiKey)  
✅ `22:28:04` GET /api/plugins/e2e-apphost-cfg says the same  
✅ `22:28:05` The agent half: schema 1, revision 0, not configured  
✅ `22:28:05` …and it holds no secret  
✅ `22:28:05` No settings.json or secrets.json yet: hosting takes no settings  

## Values that do not suit their fields are refused

✅ `22:28:05` Four values that do not suit their fields: 400  
✅ `22:28:05` A setting the schema does not know is counted under _: 1 unknown setting  
✅ `22:28:05` …never named: the errors are keyed by the schema's fields and _ alone  
✅ `22:28:05` apiKey in values: Is a secret; send it in secrets  
✅ `22:28:05` retries 987654321: Must be at most 10  
✅ `22:28:05` region: Must be one of the options  
✅ `22:28:05` The answer never repeats e2e-colour-6b1d  
✅ `22:28:05` The answer never repeats e2e-unknown-7f3a  
✅ `22:28:05` The answer never repeats e2e-misplaced-9b2e  
✅ `22:28:05` The answer never repeats 987654321  
✅ `22:28:05` The answer never repeats e2e-region-3f8a  
✅ `22:28:05` A schedule against its pattern passes the panel, which never runs a manifest's pattern, and is refused by the agent half (422)  
✅ `22:28:05` schedule: Does not match the required format  
✅ `22:28:05` …without repeating the value  
✅ `22:28:05` The agent half was asked once — for the pattern  
✅ `22:28:05` …and never for the values the panel refused  
✅ `22:28:06` Nothing changed in the agent half  

## A secret set through the API reaches the agent half alone

✅ `22:28:06` PUT /api/plugins/e2e-apphost-cfg/settings with secret A, from a 0600 file on the host VM: 200  
✅ `22:28:06` Revision 1, configured, nothing missing  
✅ `22:28:06` The answer says when apiKey was set, and nothing else about it  
✅ `22:28:06` GET: apiKey { set: true, setAt: 2026-12-18T22:28:06.462Z }  
✅ `22:28:06` GET: live, configured, region eu  
✅ `22:28:06` The agent half holds secret A: the SHA-256 of what it holds is secret A's  
✅ `22:28:06` …at revision 1, configured, region eu, retries still the default  
✅ `22:28:06` It saw the change (onChange), logged without a value  
✅ `22:28:07` GET /api/plugins: configured  
✅ `22:28:07` Audit: plugin.settings.updated with key names only (secretsSet apiKey, changed region)  

## A stale revision is refused; /admin/settings is not forwarded

✅ `22:28:07` An update edited at revision 0, now 1: 409  
✅ `22:28:07` …revision_mismatch, with the current revision  
✅ `22:28:08` GET /api/e2e-apphost-cfg/settings through the forwarder: 404  
✅ `22:28:08` GET /api/e2e-apphost-cfg/settings/reload through the forwarder: 404  
✅ `22:28:08` GET /api/e2e-apphost-cfg/Settings through the forwarder: 404  
✅ `22:28:08` GET /api/e2e-apphost-cfg/%73ettings through the forwarder: 404  
✅ `22:28:08` PUT /api/e2e-apphost-cfg/settings: 404 — no admin writes around the panel's checks  
✅ `22:28:08` POST /api/e2e-apphost-cfg/settings/reload: 404  
✅ `22:28:08` The agent half saw none of them  
✅ `22:28:09` …and nothing changed  

## lamaste-server plugins configure --secrets-stdin, its arguments sampled

✅ `22:28:10` plugins configure e2e-apphost-cfg --secrets-stdin --set retries=7 --set region=us, secret B on stdin (s
  verbose   boolean  false                         Verbose logging · default false

  Configured
  Read from the agent half
  Hosted on agent test-agent, up since 2026-12-18T22:28:01.790Z (8s ago))  
✅ `22:28:10` Its output holds no secret  
✅ `22:28:10` apiKey was set again (2026-12-18T22:28:09.942Z)  
✅ `22:28:10` …in one update with retries 7 and region us (revision 2)  
✅ `22:28:10` The agent half holds secret B  
✅ `22:28:11` plugins configure e2e-apphost-cfg --clear region (s
  verbose   boolean  false                         Verbose logging · default false

  Configured
  Read from the agent half
  Hosted on agent test-agent, up since 2026-12-18T22:28:01.790Z (9s ago))  
✅ `22:28:11` region is unset again, it has no default (revision 3)  
✅ `22:28:12` --set apiKey=… is refused: a secret is never taken from the command line  
✅ `22:28:12` …the refusal points to --secrets-stdin  
✅ `22:28:12` …without repeating the value  
✅ `22:28:13` …and nothing changed  
✅ `22:28:14` plugins settings e2e-apphost-cfg --json  
✅ `22:28:14` …shows apiKey set  
✅ `22:28:14` …and no secret  
✅ `22:28:14` Every process's arguments were sampled throughout (47 samples)…  
✅ `22:28:14` …while lamaste-server configured the plugin (18 lines)  
✅ `22:28:14` No process had a test secret in its arguments — the CLI's curl included  
✅ `22:28:14` …or in its environment  
✅ `22:28:14` Audit: the CLI's update is recorded like the API's  

## On the agent VM: settings.json and secrets.json

✅ `22:28:14` settings.json: 0600, the account's  
✅ `22:28:14` secrets.json: 0600, the account's  
✅ `22:28:14` secrets.json holds apiKey…  
✅ `22:28:14` …whose value is secret B (by digest)  
✅ `22:28:14` settings.json: revision 3, the values set — retries; region was cleared — and no apiKey  
✅ `22:28:14` …retries recorded with its type: integer 7  
✅ `22:28:14` The secret is in no other file of the data directory, settings.json included  
✅ `22:28:14` …nor in the agent half's config or code  
✅ `22:28:14` …nor in the agent's own state and logs: it never went through the agent's sync  
✅ `22:28:14` …nor in the agent VM's journal  

## Update to 2.0.0: the schema change previewed, a retyped value dropped

✅ `22:28:14` 2.0.0 waits for approval: its agent half changed  
✅ `22:28:14` Preview: retries is retyped, integer to string — its value will be dropped  
✅ `22:28:15` Preview: endpoint becomes required  
✅ `22:28:15` Preview: endpoint added (a string), nothing removed  
✅ `22:28:15` Preview: no secret becomes a plain field  
✅ `22:28:15` GET /api/plugins/e2e-apphost-cfg/hooks shows the same preview  
✅ `22:28:22` The update succeeded ()  
✅ `22:28:22` The hosting is up on 2.0.0  
✅ `22:28:22` GET: the fields of 2.0.0  
✅ `22:28:22` It needs configuration again: endpoint is missing  
✅ `22:28:22` retries is the string "3", 2.0.0's default: the stored 7 was dropped, not converted  
✅ `22:28:22` The secret stays set, as it was  
✅ `22:28:22` GET /api/plugins: needs configuration (endpoint)  
✅ `22:28:23` The agent half: schema 2, revision 3 — the update changed no value an admin set  
✅ `22:28:23` It dropped the retyped value from its store  
✅ `22:28:23` …and kept secret B  
✅ `22:28:23` settings.json on the agent VM: schema 2, no retries  
✅ `22:28:23` endpoint filled in  
✅ `22:28:23` …configured again (revision 4)  

## Unhosting keeps the settings; hosting again brings them back

✅ `22:28:33` Unhosted, the data kept ()  
✅ `22:28:33` settings.json and secrets.json stay in the kept data directory  
✅ `22:28:33` …secret B with them  
✅ `22:28:34` Not hosted: a change is refused (503)  
✅ `22:28:34` …hosting_offline  
✅ `22:28:44` Hosted again ()  
✅ `22:29:04` The hosting is up again  
✅ `22:29:04` Read live: revision 4, configured — the settings came back  
✅ `22:29:04` …the same values, the same secret  
✅ `22:29:04` The agent half holds secret B again  

## The test secrets are nowhere on the relay

✅ `22:29:05` No file under /etc/lamalibre, /var/lib/lamalibre, /opt/lamalibre, /var/log, /tmp or /run holds one  
✅ `22:29:05` …a search that finds what is there (31 files under /etc/lamalibre name the plugin)  
✅ `22:29:05` state.db, dumped, holds none  
✅ `22:29:05` …a dump of 835 lines, plugin_settings in it  
✅ `22:29:05` The host's journal since the spec started holds none (1560 lines)  
✅ `22:29:05` No API answer the spec read holds one (35 answers: settings, plugins, hosting, hooks, operations, audit log, agents, notifications)  
✅ `22:29:05` The relay's cache (plugin_settings): revision 4, configured  
✅ `22:29:05` …which keeps when apiKey was set, a timestamp  
✅ `22:29:05` …and no apiKey among its values  

## Update to 3.0.0: a secret turned plain waits for the admin, auto-approve or not

✅ `22:29:05` Auto-approve is on for e2e-apphost-cfg  
✅ `22:29:06` 3.0.0 is staged and waits for approval, auto-approve on  
✅ `22:29:06` Preview: apiKey turns from a secret into a plain field (secretToPlain)  
✅ `22:29:06` …retyped secret to string  
✅ `22:29:06` It waits for approval because a secret turns plain (approvalRequired: settings.secret-to-plain)  
✅ `22:29:06` Auto-approve withheld: it turns secret settings into plain ones (apiKey) — what is typed into them next is kept on the relay and shown in clear  
✅ `22:29:06` Audit: hooks.auto-approve.withheld, settings.secret-to-plain  
✅ `22:29:06` GET /api/plugins/e2e-apphost-cfg/hooks shows it pending  
✅ `22:29:06` Until it is approved, 2.0.0 stays…  
✅ `22:29:06` …and the agent half holds secret B, schema 2  
✅ `22:29:14` Approved by the admin, the update to 3.0.0 succeeded ()  
✅ `22:29:14` The hosting is up on 3.0.0  
✅ `22:29:14` The agent half, schema 3, dropped the secret: no apiKey secret, no apiKey value — never moved into its settings  
✅ `22:29:14` On the agent VM: settings.json (schema 3) has no apiKey, secrets.json no longer holds it  
✅ `22:29:14` GET settings: apiKey is a plain string field…  
✅ `22:29:14` …without a value  
✅ `22:29:14` …and the plugin needs configuration: apiKey is missing  
✅ `22:29:14` GET /api/plugins: needs configuration (apiKey)  
✅ `22:29:14` The relay's cache: schema 3, no secret, no apiKey value  
✅ `22:29:15` Secret B (and A) is on no relay file, in no state.db row, journal line or answer after the update  

## Uninstalling with purge removes the settings on both sides

✅ `22:29:25` Uninstalled with purge ()  
✅ `22:29:26` GET settings: 404, the plugin is gone  
✅ `22:29:26` No plugin_settings row left on the relay  
✅ `22:29:26` No data directory on the agent VM: settings.json and secrets.json are gone  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `159` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `159` |

ℹ️ `22:29:26` Cleaning up test resources...  
