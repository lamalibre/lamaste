# Lamaste E2E: 34 — App plugin installed onto an agent from the panel (Three-VM)

> Started at `2026-12-19 08:56:24 UTC`


## Pre-flight

✅ `08:56:24` Onboarding is complete  
✅ `08:56:24` Agent test-agent is enrolled on the host  
✅ `08:56:25` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `08:56:25` The agent VM's lamaste-agent has the apphost command  
ℹ️ `08:56:25` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Stand-in Feria and the panel's registry credential

✅ `08:56:26` Fixture built: @lamalibre/e2e-apphost-server and its bundled agent package @lamalibre/e2e-apphost-agent 1.0.0  
✅ `08:56:35` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-server, @lamalibre/e2e-apphost-agent )  
✅ `08:56:35` The agent VM reaches it at http://10.13.37.1:4874  
✅ `08:56:36` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T08:56:36.451Z"})  
✅ `08:56:36` …through its own OIDC client  
✅ `08:56:36` The stand-in Feria publishes @lamalibre/e2e-apphost-agent@1.0.0 with a sha512 integrity  

## Install: the agent half is pinned and shown for approval

ℹ️ `08:56:36` sqlite3 on the agent VM before: absent  
✅ `08:56:41` Installed @lamalibre/e2e-apphost-server@1.0.0 from the stand-in Feria  
✅ `08:56:41` …an agent-hosted plugin  
✅ `08:56:41` Preview: the agent package Lamaste installs  
✅ `08:56:41` Preview: at the plugin's version  
✅ `08:56:41` Preview: the tarball integrity, pinned from the registry at install  
✅ `08:56:41` Preview: the system package it brings  
✅ `08:56:41` Preview: the service account  
✅ `08:56:41` Preview: the unit  
✅ `08:56:41` Preview: the service entry and its memory limit  
✅ `08:56:41` Its approval is pending  
✅ `08:56:41` GET /plugins/e2e-apphost/hooks shows the same agent half  

## Refused before approval and on an agent that cannot host it

✅ `08:56:41` Hosting an unapproved agent half is refused (409)  
✅ `08:56:41` …hooks_not_approved  
✅ `08:56:41` Approved with the digest the preview showed  
✅ `08:56:41` The relay holds the agent's current host facts  
✅ `08:56:41` Eligibility: test-agent cannot host it yet  
✅ `08:56:41` …the app host helper is not enabled  
✅ `08:56:42` Hosting on it is refused (409)  
✅ `08:56:42` …agent_not_eligible, with the reasons  

## The operator's step: lamaste-agent apphost enable

✅ `08:56:42` The relay signs with key ea7a254291b85f7658b49a556494e3cc  
✅ `08:56:42` apphost enable --user root (4,"node":"22.24.0","sudoers":null,"user":"root","relays":[{"label":"e2e-agent","kid":"ea7a254291b85f7658b49a556494e3cc","agent":"test-agent","panelUrl":"https://10.13.37.1:9292","previousKid":null}]})  
✅ `08:56:42` …installed the helper, protocol 4  
✅ `08:56:43` …and no sudoers rule: the agent runs as root  
✅ `08:56:43` …and pinned the relay's key for e2e-agent, with the name the relay knows it by  
✅ `08:56:43` GET /api/agents/me/relay-keys, from the agent: the key the relay signs with  
✅ `08:56:43` apphost status: e2e-agent has that key pinned  
✅ `08:56:43` …in /etc/lamalibre/apphost/relays/e2e-agent.json, root:root 0644  
✅ `08:56:43` apphost status: the helper is installed  
✅ `08:56:43` …the one this lamaste-agent ships  
✅ `08:56:43` …on /usr/bin/node 22.24.0, what the agent halves run on  
✅ `08:56:44` /usr/local/sbin/lamaste-apphost is root:root 0755  
✅ `08:56:44` No /etc/sudoers.d/lamaste-apphost for a root agent  
✅ `08:57:07` The agent's sync reported the helper to the relay  
✅ `08:57:07` Host facts: Linux, systemd  
✅ `08:57:07` Host facts: helper protocol 4  
✅ `08:57:07` Host facts: the helper's Node.js  
✅ `08:57:07` Host facts: the relay key the helper verifies jobs with  
✅ `08:57:07` Host facts: a Debian-family distribution (ubuntu 24.04)  
✅ `08:57:07` Eligibility: test-agent can host it now  

## Refused by the push-install gates; the window opened

✅ `08:57:07` Push-install off: hosting is refused  
✅ `08:57:07` …push_install_refused (Push install is not enabled globally)  
✅ `08:57:08` Push-install on, the agent's window closed: hosting is refused  
✅ `08:57:08` …push_install_refused (Push install access not enabled for agent "test-agent")  
✅ `08:57:08` The agent's window is open, under a policy naming only @lamalibre/e2e-apphost-agent  

## Hosting: nothing more is done on the agent VM

✅ `08:57:09` Hosting on test-agent started (operation c80b03d4-893b-4303-9962-3b72493ddd1e)  
✅ `08:59:01` The hosting operation succeeded ()  
✅ `08:59:01` Step: reserve port, secret and capability  
✅ `08:59:01` Step: install the agent half  
✅ `08:59:01` Step: agent install:pre-tunnel  
✅ `08:59:01` Step: grant the tunnel and wait for the agent half  
✅ `08:59:01` Step: agent install:post-tunnel  
✅ `08:59:01` Step: activate  
✅ `08:59:01` The agent half was installed before its first hook ran  
✅ `08:59:02` The hosting is active  
✅ `08:59:02` The relay records agent half 1.0.0 on test-agent  
✅ `08:59:02` Port 21000 assigned from the internal range  
✅ `08:59:02` The push is in the push-install session log  
✅ `08:59:02` Audit: plugin.agent-half.installed, with the pinned integrity  
✅ `08:59:02` The agent's sync ran the app-install job (sync.log)  
✅ `08:59:02` …then the pre-tunnel hook job  
✅ `08:59:02` The installed service answered install:pre-tunnel (its journal)  
✅ `08:59:02` …and install:post-tunnel through the tunnel  

## On the agent VM: account, files, unit, system package

✅ `08:59:02` lamalibre-app-e2e-apphost.service is active and enabled (it starts at boot)  
✅ `08:59:02` It runs as User=lamaste-app-e2e-apphost  
✅ `08:59:02` …and its process is owned by lamaste-app-e2e-apphost  
✅ `08:59:02` The account is not root  
✅ `08:59:02` …a system account without login shell or home  
✅ `08:59:02` /opt/lamalibre/apps/e2e-apphost: root's, 0755  
✅ `08:59:02` current → 1.0.0, the version installed  
✅ `08:59:02` Every file of the code is root's and writable by root only  
✅ `08:59:03` /var/lib/lamalibre/apps/e2e-apphost: 0700, the account's  
✅ `08:59:03` …where the agent half keeps its state  
✅ `08:59:03` /etc/lamalibre/apps/e2e-apphost: 0750 root:lamaste-app-e2e-apphost  
✅ `08:59:03` /etc/lamalibre/apps/e2e-apphost/plugin-config.json: 0600, the account's  
✅ `08:59:03` …for this plugin and its port  
✅ `08:59:03` …holding the secret the agent holds (compared on the VM, never printed)  
✅ `08:59:03` The agent records the agent half it had installed  
✅ `08:59:03` sqlite3 is installed  
✅ `08:59:03` …by apt-get install --no-install-recommends during the hosting (apt history)  

## The unit: as written, and as systemd applies it

✅ `08:59:03` Unit: User=lamaste-app-e2e-apphost  
✅ `08:59:03` Unit: Group=lamaste-app-e2e-apphost  
✅ `08:59:03` Unit: Requires=lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` Unit: After=lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` Unit: Sockets=lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` Unit: ExecStart=/usr/bin/node /opt/lamalibre/apps/e2e-apphost/current/package/dist/agentd.mjs  
✅ `08:59:03` Unit: Environment=LAMASTE_APP_CONFIG=/etc/lamalibre/apps/e2e-apphost/plugin-config.json  
✅ `08:59:03` Unit: Environment=LAMASTE_APP_DATA_DIR=/var/lib/lamalibre/apps/e2e-apphost  
✅ `08:59:03` Unit: WorkingDirectory=/var/lib/lamalibre/apps/e2e-apphost  
✅ `08:59:03` Unit: Restart=always  
✅ `08:59:03` Unit: NoNewPrivileges=yes  
✅ `08:59:03` Unit: ProtectSystem=strict  
✅ `08:59:03` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `08:59:03` Unit: ProtectHome=yes  
✅ `08:59:03` Unit: PrivateTmp=yes  
✅ `08:59:03` Unit: PrivateDevices=yes  
✅ `08:59:03` Unit: ProtectKernelTunables=yes  
✅ `08:59:03` Unit: ProtectKernelModules=yes  
✅ `08:59:03` Unit: ProtectKernelLogs=yes  
✅ `08:59:03` Unit: ProtectControlGroups=yes  
✅ `08:59:03` Unit: ProtectClock=yes  
✅ `08:59:03` Unit: ProtectHostname=yes  
✅ `08:59:03` Unit: RestrictSUIDSGID=yes  
✅ `08:59:03` Unit: RestrictRealtime=yes  
✅ `08:59:03` Unit: RestrictNamespaces=yes  
✅ `08:59:03` Unit: LockPersonality=yes  
✅ `08:59:03` Unit: SystemCallArchitectures=native  
✅ `08:59:03` Unit: CapabilityBoundingSet=  
✅ `08:59:03` Unit: UMask=0077  
✅ `08:59:03` Unit: LimitCORE=0  
✅ `08:59:03` Unit: MemoryMax=256M  
✅ `08:59:03` Unit: WantedBy=multi-user.target  
✅ `08:59:03` The unit names paths, never the secret  
✅ `08:59:03` systemctl show: ProtectSystem=strict  
✅ `08:59:03` systemctl show: ProtectHome=yes  
✅ `08:59:03` systemctl show: NoNewPrivileges=yes  
✅ `08:59:03` systemctl show: PrivateTmp=yes  
✅ `08:59:03` systemctl show: PrivateDevices=yes  
✅ `08:59:03` systemctl show: RestrictSUIDSGID=yes  
✅ `08:59:03` systemctl show: LockPersonality=yes  
✅ `08:59:03` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `08:59:03` systemctl show: MemoryMax=268435456  
✅ `08:59:03` systemctl show: CapabilityBoundingSet=  
✅ `08:59:03` systemctl show: UMask=0077  
✅ `08:59:03` systemctl show: Restart=always  
✅ `08:59:03` systemctl show: LimitCORE=0  
✅ `08:59:03` systemctl show: TriggeredBy=lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` systemctl show: Requires= names lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` systemctl show: After= names lamalibre-app-e2e-apphost.socket  
✅ `08:59:03` No lamalibre-app-e2e-apphost.service.d drop-in directory: the unit is all there is  

## The socket unit: systemd holds the port

✅ `08:59:03` /etc/systemd/system/lamalibre-app-e2e-apphost.socket: root:root 0644  
✅ `08:59:03` …its sections: [Unit], [Socket], [Install]  
✅ `08:59:03` …its directives: Description, ListenStream, Accept, NoDelay, Service, WantedBy — nothing else  
✅ `08:59:03` Socket unit: ListenStream=127.0.0.1:21000  
✅ `08:59:03` Socket unit: Accept=no  
✅ `08:59:03` Socket unit: NoDelay=true  
✅ `08:59:03` Socket unit: Service=lamalibre-app-e2e-apphost.service  
✅ `08:59:03` Socket unit: WantedBy=sockets.target  
✅ `08:59:03` …and no secret in it  
✅ `08:59:03` lamalibre-app-e2e-apphost.socket is active (running: its service has it) and enabled  
✅ `08:59:03` systemctl show: Listen=127.0.0.1:21000 (Stream)  
✅ `08:59:03` systemctl show: Accept=no, NoDelay=yes, Triggers=lamalibre-app-e2e-apphost.service  
✅ `08:59:03` ss: one listening socket on port 21000  
✅ `08:59:03` …on 127.0.0.1:21000  
✅ `08:59:03` …held by systemd (pid 1)…  
✅ `08:59:03` …and by the agent half (MainPID 32946), the same socket  
✅ `08:59:03` The agent half's descriptor 3 is that listening socket (inode 104819)  
✅ `08:59:04` lamaste-agent apphost status: unit active, socket active  

## Through the tunnel: the installed version answers

✅ `08:59:04` GET /api/e2e-apphost/ping reaches the service on the agent VM  
✅ `08:59:04` …the installed version, 1.0.0  
✅ `08:59:04` …running as lamaste-app-e2e-apphost  
✅ `08:59:04` …which sees the admin as its caller  
✅ `08:59:04` …listening on systemd's socket, descriptor 3, with LISTEN_* cleared from its environment  
✅ `08:59:04` The admin page's bundle comes from the agent half  
✅ `08:59:04` Sandbox: the service is lamaste-app-e2e-apphost, not root  
✅ `08:59:04` Sandbox: it writes its data directory  
✅ `08:59:04` Sandbox: no write to etc (EROFS)  
✅ `08:59:04` Sandbox: no write to code (EROFS)  
✅ `08:59:04` Sandbox: no write to appsDir (EROFS)  
✅ `08:59:04` Sandbox: no write to configDir (EROFS)  
✅ `08:59:04` Sandbox: no write to usrLocal (EROFS)  
✅ `08:59:04` Sandbox: no write to root (EACCES)  
✅ `08:59:04` Sandbox: no write to home (EACCES)  
✅ `08:59:04` Sandbox: no write to runLock (EROFS)  
✅ `08:59:04` Sandbox: no write to run (EROFS)  
✅ `08:59:04` Sandbox: no write to varCrash (EROFS)  
✅ `08:59:04` Sandbox: /run/lock, writable by every user, is read-only to it (ReadOnlyPaths=/run)  
✅ `08:59:04` Sandbox: it has a /tmp…  
✅ `08:59:04` …of its own (PrivateTmp): nothing appears in the machine's /tmp  
✅ `08:59:04` Sandbox: it has a /var/tmp…  
✅ `08:59:04` …of its own: nothing appears in the machine's /var/tmp  
✅ `08:59:04` Sandbox: its /dev/shm is an empty one it cannot write (TemporaryFileSystem)… (EACCES)  
✅ `08:59:04` …and nothing appears in the machine's /dev/shm  
✅ `08:59:04` Sandbox: no new privileges, no capabilities  
✅ `08:59:04` Sandbox: the agent's own state (its keys) is out of reach (EACCES)  
✅ `08:59:04` Sandbox: /etc/shadow is out of reach (EACCES)  
✅ `08:59:04` Sandbox: it sends UDP (dgram binds a port of its own): holding its TCP port took nothing else from it  

## Feria's record: the panel installed as itself, the agent pulled the package itself

✅ `08:59:05` The packument of @lamalibre/e2e-apphost-server was read  
✅ `08:59:05` …by the panel's own identity, ci:auth.test.lamaste.local/lamaste-server  
✅ `08:59:05` …which also pulled @lamalibre/e2e-apphost-server-1.0.0.tgz, and nobody else did  
✅ `08:59:05` No package was served to a request the stand-in Feria could not attribute  
✅ `08:59:05` The packument of @lamalibre/e2e-apphost-agent was read by the panel as itself: the pin came from the panel's own credential  
✅ `08:59:05` …and by nobody but the panel, the hosting agent and this spec's own read  
✅ `08:59:05` agent:test-agent downloaded @lamalibre/e2e-apphost-agent-1.0.0.tgz  
✅ `08:59:05` …and nobody else did: the relay pinned it from the packument alone  
✅ `08:59:05` Its token: an agent token, read scope  
✅ `08:59:05` …brokered by the panel's OIDC identity  

## Uninstall with purge leaves nothing

✅ `08:59:16` The uninstall operation succeeded ()  
✅ `08:59:16` Step: agent uninstall:pre-teardown  
✅ `08:59:16` Step: remove the tunnel  
✅ `08:59:16` Step: agent uninstall:post-teardown  
✅ `08:59:16` Step: remove the agent half  
✅ `08:59:16` Step: revoke the secret and the capability  
✅ `08:59:16` Step: remove the package  
✅ `08:59:16` The agent half went before the secret it runs with  
✅ `08:59:16` The plugin is gone from the relay  
✅ `08:59:16` Uninstalled: no hosting record (no secret)  
✅ `08:59:16` Uninstalled: no internal tunnel  
✅ `08:59:16` Uninstalled: no plugin:e2e-apphost:host on the agent's certificate  
✅ `08:59:16` Audit: plugin.agent-half.removed, purge  
✅ `08:59:16` No unit on the agent VM  
✅ `08:59:16` No socket unit  
✅ `08:59:16` No drop-in directory  
✅ `08:59:16` Nothing listens on port 21000 any more: the socket let go of it  
✅ `08:59:16` No code, config or data directory  
✅ `08:59:16` No lamaste-app-e2e-apphost account or group  
✅ `08:59:16` The agent's record no longer lists it  
✅ `08:59:17` The agent's own copy of the plugin config is gone  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `217` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `217` |

ℹ️ `08:59:17` Cleaning up test resources...  
