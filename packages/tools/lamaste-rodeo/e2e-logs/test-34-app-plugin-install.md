# Lamaste E2E: 34 — App plugin installed onto an agent from the panel (Three-VM)

> Started at `2026-12-24 19:47:27 UTC`


## Pre-flight

✅ `19:47:27` Onboarding is complete  
✅ `19:47:27` Agent test-agent is enrolled on the host  
✅ `19:47:27` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `19:47:27` The agent VM's lamaste-agent has the apphost command  
ℹ️ `19:47:27` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Stand-in Feria and the panel's registry credential

✅ `19:47:28` Fixture built: @lamalibre/e2e-apphost-server and its bundled agent package @lamalibre/e2e-apphost-agent 1.0.0  
✅ `19:47:36` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-server, @lamalibre/e2e-apphost-agent )  
✅ `19:47:37` The agent VM reaches it at http://10.13.37.1:4874  
✅ `19:47:38` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:47:38.100Z"})  
✅ `19:47:38` …through its own OIDC client  
✅ `19:47:38` The stand-in Feria publishes @lamalibre/e2e-apphost-agent@1.0.0 with a sha512 integrity  

## Install: the agent half is pinned and shown for approval

ℹ️ `19:47:38` sqlite3 on the agent VM before: absent  
✅ `19:47:42` Installed @lamalibre/e2e-apphost-server@1.0.0 from the stand-in Feria  
✅ `19:47:42` …an agent-hosted plugin  
✅ `19:47:42` Preview: the agent package Lamaste installs  
✅ `19:47:42` Preview: at the plugin's version  
✅ `19:47:42` Preview: the tarball integrity, pinned from the registry at install  
✅ `19:47:42` Preview: the system package it brings  
✅ `19:47:42` Preview: the service account  
✅ `19:47:42` Preview: the unit  
✅ `19:47:42` Preview: the service entry and its memory limit  
✅ `19:47:42` Its approval is pending  
✅ `19:47:42` GET /plugins/e2e-apphost/hooks shows the same agent half  

## Refused before approval and on an agent that cannot host it

✅ `19:47:42` Hosting an unapproved agent half is refused (409)  
✅ `19:47:42` …hooks_not_approved  
✅ `19:47:42` Approved with the digest the preview showed  
✅ `19:47:43` The relay holds the agent's current host facts  
✅ `19:47:43` Eligibility: test-agent cannot host it yet  
✅ `19:47:43` …the app host helper is not enabled  
✅ `19:47:43` Hosting on it is refused (409)  
✅ `19:47:43` …agent_not_eligible, with the reasons  

## The operator's step: lamaste-agent apphost enable

✅ `19:47:43` The relay signs with key 2d00e016dbb7ceb1263961a6eeabf5dc  
✅ `19:47:44` apphost enable --user root (4,"node":"22.24.0","sudoers":null,"user":"root","relays":[{"label":"e2e-agent","kid":"2d00e016dbb7ceb1263961a6eeabf5dc","agent":"test-agent","panelUrl":"https://10.13.37.1:9292","previousKid":null}]})  
✅ `19:47:44` …installed the helper, protocol 4  
✅ `19:47:44` …and no sudoers rule: the agent runs as root  
✅ `19:47:44` …and pinned the relay's key for e2e-agent, with the name the relay knows it by  
✅ `19:47:44` GET /api/agents/me/relay-keys, from the agent: the key the relay signs with  
✅ `19:47:44` apphost status: e2e-agent has that key pinned  
✅ `19:47:44` …in /etc/lamalibre/apphost/relays/e2e-agent.json, root:root 0644  
✅ `19:47:44` apphost status: the helper is installed  
✅ `19:47:44` …the one this lamaste-agent ships  
✅ `19:47:44` …on /usr/bin/node 22.24.0, what the agent halves run on  
✅ `19:47:44` /usr/local/sbin/lamaste-apphost is root:root 0755  
✅ `19:47:44` No /etc/sudoers.d/lamaste-apphost for a root agent  
✅ `19:48:11` The agent's sync reported the helper to the relay  
✅ `19:48:11` Host facts: Linux, systemd  
✅ `19:48:11` Host facts: helper protocol 4  
✅ `19:48:11` Host facts: the helper's Node.js  
✅ `19:48:11` Host facts: the relay key the helper verifies jobs with  
✅ `19:48:11` Host facts: a Debian-family distribution (ubuntu 24.04)  
✅ `19:48:11` Eligibility: test-agent can host it now  

## Refused by the push-install gates; the window opened

✅ `19:48:11` Push-install off: hosting is refused  
✅ `19:48:11` …push_install_refused (Push install is not enabled globally)  
✅ `19:48:12` Push-install on, the agent's window closed: hosting is refused  
✅ `19:48:12` …push_install_refused (Push install access not enabled for agent "test-agent")  
✅ `19:48:12` The agent's window is open, under a policy naming only @lamalibre/e2e-apphost-agent  

## Hosting: nothing more is done on the agent VM

✅ `19:48:12` Hosting on test-agent started (operation 2544ba30-0c56-4674-a0b9-f63c075503e7)  
✅ `19:50:00` The hosting operation succeeded ()  
✅ `19:50:00` Step: reserve port, secret and capability  
✅ `19:50:00` Step: install the agent half  
✅ `19:50:00` Step: agent install:pre-tunnel  
✅ `19:50:00` Step: grant the tunnel and wait for the agent half  
✅ `19:50:00` Step: agent install:post-tunnel  
✅ `19:50:00` Step: activate  
✅ `19:50:00` The agent half was installed before its first hook ran  
✅ `19:50:01` The hosting is active  
✅ `19:50:01` The relay records agent half 1.0.0 on test-agent  
✅ `19:50:01` Port 21000 assigned from the internal range  
✅ `19:50:01` The push is in the push-install session log  
✅ `19:50:01` Audit: plugin.agent-half.installed, with the pinned integrity  
✅ `19:50:01` The agent's sync ran the app-install job (sync.log)  
✅ `19:50:01` …then the pre-tunnel hook job  
✅ `19:50:01` The installed service answered install:pre-tunnel (its journal)  
✅ `19:50:01` …and install:post-tunnel through the tunnel  

## On the agent VM: account, files, unit, system package

✅ `19:50:01` lamalibre-app-e2e-apphost.service is active and enabled (it starts at boot)  
✅ `19:50:01` It runs as User=lamaste-app-e2e-apphost  
✅ `19:50:01` …and its process is owned by lamaste-app-e2e-apphost  
✅ `19:50:01` The account is not root  
✅ `19:50:01` …a system account without login shell or home  
✅ `19:50:01` /opt/lamalibre/apps/e2e-apphost: root's, 0755  
✅ `19:50:01` current → 1.0.0, the version installed  
✅ `19:50:01` Every file of the code is root's and writable by root only  
✅ `19:50:01` /var/lib/lamalibre/apps/e2e-apphost: 0700, the account's  
✅ `19:50:01` …where the agent half keeps its state  
✅ `19:50:01` /etc/lamalibre/apps/e2e-apphost: 0750 root:lamaste-app-e2e-apphost  
✅ `19:50:01` /etc/lamalibre/apps/e2e-apphost/plugin-config.json: 0600, the account's  
✅ `19:50:01` …for this plugin and its port  
✅ `19:50:01` …holding the secret the agent holds (compared on the VM, never printed)  
✅ `19:50:01` The agent records the agent half it had installed  
✅ `19:50:01` sqlite3 is installed  
✅ `19:50:02` …by apt-get install --no-install-recommends during the hosting (apt history)  

## The unit: as written, and as systemd applies it

✅ `19:50:02` Unit: User=lamaste-app-e2e-apphost  
✅ `19:50:02` Unit: Group=lamaste-app-e2e-apphost  
✅ `19:50:02` Unit: Requires=lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` Unit: After=lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` Unit: Sockets=lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` Unit: ExecStart=/usr/bin/node /opt/lamalibre/apps/e2e-apphost/current/package/dist/agentd.mjs  
✅ `19:50:02` Unit: Environment=LAMASTE_APP_CONFIG=/etc/lamalibre/apps/e2e-apphost/plugin-config.json  
✅ `19:50:02` Unit: Environment=LAMASTE_APP_DATA_DIR=/var/lib/lamalibre/apps/e2e-apphost  
✅ `19:50:02` Unit: WorkingDirectory=/var/lib/lamalibre/apps/e2e-apphost  
✅ `19:50:02` Unit: Restart=always  
✅ `19:50:02` Unit: NoNewPrivileges=yes  
✅ `19:50:02` Unit: ProtectSystem=strict  
✅ `19:50:02` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `19:50:02` Unit: ProtectHome=yes  
✅ `19:50:02` Unit: PrivateTmp=yes  
✅ `19:50:02` Unit: PrivateDevices=yes  
✅ `19:50:02` Unit: ProtectKernelTunables=yes  
✅ `19:50:02` Unit: ProtectKernelModules=yes  
✅ `19:50:02` Unit: ProtectKernelLogs=yes  
✅ `19:50:02` Unit: ProtectControlGroups=yes  
✅ `19:50:02` Unit: ProtectClock=yes  
✅ `19:50:02` Unit: ProtectHostname=yes  
✅ `19:50:02` Unit: RestrictSUIDSGID=yes  
✅ `19:50:02` Unit: RestrictRealtime=yes  
✅ `19:50:02` Unit: RestrictNamespaces=yes  
✅ `19:50:02` Unit: LockPersonality=yes  
✅ `19:50:02` Unit: SystemCallArchitectures=native  
✅ `19:50:02` Unit: CapabilityBoundingSet=  
✅ `19:50:02` Unit: UMask=0077  
✅ `19:50:02` Unit: LimitCORE=0  
✅ `19:50:02` Unit: MemoryMax=256M  
✅ `19:50:02` Unit: WantedBy=multi-user.target  
✅ `19:50:02` The unit names paths, never the secret  
✅ `19:50:02` systemctl show: ProtectSystem=strict  
✅ `19:50:02` systemctl show: ProtectHome=yes  
✅ `19:50:02` systemctl show: NoNewPrivileges=yes  
✅ `19:50:02` systemctl show: PrivateTmp=yes  
✅ `19:50:02` systemctl show: PrivateDevices=yes  
✅ `19:50:02` systemctl show: RestrictSUIDSGID=yes  
✅ `19:50:02` systemctl show: LockPersonality=yes  
✅ `19:50:02` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `19:50:02` systemctl show: MemoryMax=268435456  
✅ `19:50:02` systemctl show: CapabilityBoundingSet=  
✅ `19:50:02` systemctl show: UMask=0077  
✅ `19:50:02` systemctl show: Restart=always  
✅ `19:50:02` systemctl show: LimitCORE=0  
✅ `19:50:02` systemctl show: TriggeredBy=lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` systemctl show: Requires= names lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` systemctl show: After= names lamalibre-app-e2e-apphost.socket  
✅ `19:50:02` No lamalibre-app-e2e-apphost.service.d drop-in directory: the unit is all there is  

## The socket unit: systemd holds the port

✅ `19:50:02` /etc/systemd/system/lamalibre-app-e2e-apphost.socket: root:root 0644  
✅ `19:50:02` …its sections: [Unit], [Socket], [Install]  
✅ `19:50:02` …its directives: Description, ListenStream, Accept, NoDelay, Service, WantedBy — nothing else  
✅ `19:50:02` Socket unit: ListenStream=127.0.0.1:21000  
✅ `19:50:02` Socket unit: Accept=no  
✅ `19:50:02` Socket unit: NoDelay=true  
✅ `19:50:02` Socket unit: Service=lamalibre-app-e2e-apphost.service  
✅ `19:50:02` Socket unit: WantedBy=sockets.target  
✅ `19:50:02` …and no secret in it  
✅ `19:50:02` lamalibre-app-e2e-apphost.socket is active (running: its service has it) and enabled  
✅ `19:50:02` systemctl show: Listen=127.0.0.1:21000 (Stream)  
✅ `19:50:02` systemctl show: Accept=no, NoDelay=yes, Triggers=lamalibre-app-e2e-apphost.service  
✅ `19:50:02` ss: one listening socket on port 21000  
✅ `19:50:02` …on 127.0.0.1:21000  
✅ `19:50:02` …held by systemd (pid 1)…  
✅ `19:50:02` …and by the agent half (MainPID 32661), the same socket  
✅ `19:50:02` The agent half's descriptor 3 is that listening socket (inode 103336)  
✅ `19:50:02` lamaste-agent apphost status: unit active, socket active  

## Through the tunnel: the installed version answers

✅ `19:50:02` GET /api/e2e-apphost/ping reaches the service on the agent VM  
✅ `19:50:02` …the installed version, 1.0.0  
✅ `19:50:02` …running as lamaste-app-e2e-apphost  
✅ `19:50:02` …which sees the admin as its caller  
✅ `19:50:02` …listening on systemd's socket, descriptor 3, with LISTEN_* cleared from its environment  
✅ `19:50:03` The admin page's bundle comes from the agent half  
✅ `19:50:03` Sandbox: the service is lamaste-app-e2e-apphost, not root  
✅ `19:50:03` Sandbox: it writes its data directory  
✅ `19:50:03` Sandbox: no write to etc (EROFS)  
✅ `19:50:03` Sandbox: no write to code (EROFS)  
✅ `19:50:03` Sandbox: no write to appsDir (EROFS)  
✅ `19:50:03` Sandbox: no write to configDir (EROFS)  
✅ `19:50:03` Sandbox: no write to usrLocal (EROFS)  
✅ `19:50:03` Sandbox: no write to root (EACCES)  
✅ `19:50:03` Sandbox: no write to home (EACCES)  
✅ `19:50:03` Sandbox: no write to runLock (EROFS)  
✅ `19:50:03` Sandbox: no write to run (EROFS)  
✅ `19:50:03` Sandbox: no write to varCrash (EROFS)  
✅ `19:50:03` Sandbox: /run/lock, writable by every user, is read-only to it (ReadOnlyPaths=/run)  
✅ `19:50:03` Sandbox: it has a /tmp…  
✅ `19:50:03` …of its own (PrivateTmp): nothing appears in the machine's /tmp  
✅ `19:50:03` Sandbox: it has a /var/tmp…  
✅ `19:50:03` …of its own: nothing appears in the machine's /var/tmp  
✅ `19:50:03` Sandbox: its /dev/shm is an empty one it cannot write (TemporaryFileSystem)… (EACCES)  
✅ `19:50:03` …and nothing appears in the machine's /dev/shm  
✅ `19:50:03` Sandbox: no new privileges, no capabilities  
✅ `19:50:03` Sandbox: the agent's own state (its keys) is out of reach (EACCES)  
✅ `19:50:03` Sandbox: /etc/shadow is out of reach (EACCES)  
✅ `19:50:03` Sandbox: it sends UDP (dgram binds a port of its own): holding its TCP port took nothing else from it  

## Feria's record: the panel installed as itself, the agent pulled the package itself

✅ `19:50:03` The packument of @lamalibre/e2e-apphost-server was read  
✅ `19:50:03` …by the panel's own identity, ci:auth.test.lamaste.local/lamaste-server  
✅ `19:50:03` …which also pulled @lamalibre/e2e-apphost-server-1.0.0.tgz, and nobody else did  
✅ `19:50:03` No package was served to a request the stand-in Feria could not attribute  
✅ `19:50:03` The packument of @lamalibre/e2e-apphost-agent was read by the panel as itself: the pin came from the panel's own credential  
✅ `19:50:03` …and by nobody but the panel, the hosting agent and this spec's own read  
✅ `19:50:03` agent:test-agent downloaded @lamalibre/e2e-apphost-agent-1.0.0.tgz  
✅ `19:50:03` …and nobody else did: the relay pinned it from the packument alone  
✅ `19:50:03` Its token: an agent token, read scope  
✅ `19:50:03` …brokered by the panel's OIDC identity  

## Uninstall with purge leaves nothing

✅ `19:50:14` The uninstall operation succeeded ()  
✅ `19:50:14` Step: agent uninstall:pre-teardown  
✅ `19:50:14` Step: remove the tunnel  
✅ `19:50:14` Step: agent uninstall:post-teardown  
✅ `19:50:14` Step: remove the agent half  
✅ `19:50:14` Step: revoke the secret and the capability  
✅ `19:50:14` Step: remove the package  
✅ `19:50:14` The agent half went before the secret it runs with  
✅ `19:50:14` The plugin is gone from the relay  
✅ `19:50:14` Uninstalled: no hosting record (no secret)  
✅ `19:50:14` Uninstalled: no internal tunnel  
✅ `19:50:14` Uninstalled: no plugin:e2e-apphost:host on the agent's certificate  
✅ `19:50:14` Audit: plugin.agent-half.removed, purge  
✅ `19:50:14` No unit on the agent VM  
✅ `19:50:14` No socket unit  
✅ `19:50:14` No drop-in directory  
✅ `19:50:14` Nothing listens on port 21000 any more: the socket let go of it  
✅ `19:50:14` No code, config or data directory  
✅ `19:50:14` No lamaste-app-e2e-apphost account or group  
✅ `19:50:14` The agent's record no longer lists it  
✅ `19:50:15` The agent's own copy of the plugin config is gone  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `217` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `217` |

ℹ️ `19:50:15` Cleaning up test resources...  
