# Lamaste E2E: 34 — App plugin installed onto an agent from the panel (Three-VM)

> Started at `2026-12-18 22:20:20 UTC`


## Pre-flight

✅ `22:20:20` Onboarding is complete  
✅ `22:20:20` Agent test-agent is enrolled on the host  
✅ `22:20:21` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `22:20:21` The agent VM's lamaste-agent has the apphost command  
ℹ️ `22:20:21` Hosting agent: test-agent (local name e2e-agent), relay domain test.lamaste.local  

## Stand-in Feria and the panel's registry credential

✅ `22:20:21` Fixture built: @lamalibre/e2e-apphost-server and its bundled agent package @lamalibre/e2e-apphost-agent 1.0.0  
✅ `22:20:30` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-apphost-server, @lamalibre/e2e-apphost-agent )  
✅ `22:20:30` The agent VM reaches it at http://10.13.37.1:4874  
✅ `22:20:31` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:20:31.861Z"})  
✅ `22:20:31` …through its own OIDC client  
✅ `22:20:31` The stand-in Feria publishes @lamalibre/e2e-apphost-agent@1.0.0 with a sha512 integrity  

## Install: the agent half is pinned and shown for approval

ℹ️ `22:20:32` sqlite3 on the agent VM before: absent  
✅ `22:20:36` Installed @lamalibre/e2e-apphost-server@1.0.0 from the stand-in Feria  
✅ `22:20:36` …an agent-hosted plugin  
✅ `22:20:36` Preview: the agent package Lamaste installs  
✅ `22:20:36` Preview: at the plugin's version  
✅ `22:20:36` Preview: the tarball integrity, pinned from the registry at install  
✅ `22:20:36` Preview: the system package it brings  
✅ `22:20:36` Preview: the service account  
✅ `22:20:36` Preview: the unit  
✅ `22:20:36` Preview: the service entry and its memory limit  
✅ `22:20:36` Its approval is pending  
✅ `22:20:36` GET /plugins/e2e-apphost/hooks shows the same agent half  

## Refused before approval and on an agent that cannot host it

✅ `22:20:36` Hosting an unapproved agent half is refused (409)  
✅ `22:20:36` …hooks_not_approved  
✅ `22:20:37` Approved with the digest the preview showed  
✅ `22:20:37` The relay holds the agent's current host facts  
✅ `22:20:37` Eligibility: test-agent cannot host it yet  
✅ `22:20:37` …the app host helper is not enabled  
✅ `22:20:37` Hosting on it is refused (409)  
✅ `22:20:37` …agent_not_eligible, with the reasons  

## The operator's step: lamaste-agent apphost enable

✅ `22:20:37` The relay signs with key 16814a983f039f8ece75c8a799395621  
✅ `22:20:38` apphost enable --user root (4,"node":"22.24.0","sudoers":null,"user":"root","relays":[{"label":"e2e-agent","kid":"16814a983f039f8ece75c8a799395621","agent":"test-agent","panelUrl":"https://10.13.37.1:9292","previousKid":null}]})  
✅ `22:20:38` …installed the helper, protocol 4  
✅ `22:20:38` …and no sudoers rule: the agent runs as root  
✅ `22:20:38` …and pinned the relay's key for e2e-agent, with the name the relay knows it by  
✅ `22:20:38` GET /api/agents/me/relay-keys, from the agent: the key the relay signs with  
✅ `22:20:38` apphost status: e2e-agent has that key pinned  
✅ `22:20:38` …in /etc/lamalibre/apphost/relays/e2e-agent.json, root:root 0644  
✅ `22:20:38` apphost status: the helper is installed  
✅ `22:20:38` …the one this lamaste-agent ships  
✅ `22:20:38` …on /usr/bin/node 22.24.0, what the agent halves run on  
✅ `22:20:38` /usr/local/sbin/lamaste-apphost is root:root 0755  
✅ `22:20:38` No /etc/sudoers.d/lamaste-apphost for a root agent  
✅ `22:21:04` The agent's sync reported the helper to the relay  
✅ `22:21:04` Host facts: Linux, systemd  
✅ `22:21:04` Host facts: helper protocol 4  
✅ `22:21:04` Host facts: the helper's Node.js  
✅ `22:21:04` Host facts: the relay key the helper verifies jobs with  
✅ `22:21:05` Host facts: a Debian-family distribution (ubuntu 24.04)  
✅ `22:21:05` Eligibility: test-agent can host it now  

## Refused by the push-install gates; the window opened

✅ `22:21:05` Push-install off: hosting is refused  
✅ `22:21:05` …push_install_refused (Push install is not enabled globally)  
✅ `22:21:05` Push-install on, the agent's window closed: hosting is refused  
✅ `22:21:05` …push_install_refused (Push install access not enabled for agent "test-agent")  
✅ `22:21:06` The agent's window is open, under a policy naming only @lamalibre/e2e-apphost-agent  

## Hosting: nothing more is done on the agent VM

✅ `22:21:06` Hosting on test-agent started (operation e13a8430-9a51-4df5-88e6-1b83d2c50dfe)  
✅ `22:22:58` The hosting operation succeeded ()  
✅ `22:22:58` Step: reserve port, secret and capability  
✅ `22:22:58` Step: install the agent half  
✅ `22:22:58` Step: agent install:pre-tunnel  
✅ `22:22:58` Step: grant the tunnel and wait for the agent half  
✅ `22:22:58` Step: agent install:post-tunnel  
✅ `22:22:58` Step: activate  
✅ `22:22:58` The agent half was installed before its first hook ran  
✅ `22:22:58` The hosting is active  
✅ `22:22:58` The relay records agent half 1.0.0 on test-agent  
✅ `22:22:58` Port 21000 assigned from the internal range  
✅ `22:22:58` The push is in the push-install session log  
✅ `22:22:58` Audit: plugin.agent-half.installed, with the pinned integrity  
✅ `22:22:59` The agent's sync ran the app-install job (sync.log)  
✅ `22:22:59` …then the pre-tunnel hook job  
✅ `22:22:59` The installed service answered install:pre-tunnel (its journal)  
✅ `22:22:59` …and install:post-tunnel through the tunnel  

## On the agent VM: account, files, unit, system package

✅ `22:22:59` lamalibre-app-e2e-apphost.service is active and enabled (it starts at boot)  
✅ `22:22:59` It runs as User=lamaste-app-e2e-apphost  
✅ `22:22:59` …and its process is owned by lamaste-app-e2e-apphost  
✅ `22:22:59` The account is not root  
✅ `22:22:59` …a system account without login shell or home  
✅ `22:22:59` /opt/lamalibre/apps/e2e-apphost: root's, 0755  
✅ `22:22:59` current → 1.0.0, the version installed  
✅ `22:22:59` Every file of the code is root's and writable by root only  
✅ `22:22:59` /var/lib/lamalibre/apps/e2e-apphost: 0700, the account's  
✅ `22:22:59` …where the agent half keeps its state  
✅ `22:22:59` /etc/lamalibre/apps/e2e-apphost: 0750 root:lamaste-app-e2e-apphost  
✅ `22:22:59` /etc/lamalibre/apps/e2e-apphost/plugin-config.json: 0600, the account's  
✅ `22:22:59` …for this plugin and its port  
✅ `22:22:59` …holding the secret the agent holds (compared on the VM, never printed)  
✅ `22:22:59` The agent records the agent half it had installed  
✅ `22:22:59` sqlite3 is installed  
✅ `22:22:59` …by apt-get install --no-install-recommends during the hosting (apt history)  

## The unit: as written, and as systemd applies it

✅ `22:22:59` Unit: User=lamaste-app-e2e-apphost  
✅ `22:22:59` Unit: Group=lamaste-app-e2e-apphost  
✅ `22:22:59` Unit: Requires=lamalibre-app-e2e-apphost.socket  
✅ `22:22:59` Unit: After=lamalibre-app-e2e-apphost.socket  
✅ `22:22:59` Unit: Sockets=lamalibre-app-e2e-apphost.socket  
✅ `22:22:59` Unit: ExecStart=/usr/bin/node /opt/lamalibre/apps/e2e-apphost/current/package/dist/agentd.mjs  
✅ `22:22:59` Unit: Environment=LAMASTE_APP_CONFIG=/etc/lamalibre/apps/e2e-apphost/plugin-config.json  
✅ `22:22:59` Unit: Environment=LAMASTE_APP_DATA_DIR=/var/lib/lamalibre/apps/e2e-apphost  
✅ `22:22:59` Unit: WorkingDirectory=/var/lib/lamalibre/apps/e2e-apphost  
✅ `22:22:59` Unit: Restart=always  
✅ `22:22:59` Unit: NoNewPrivileges=yes  
✅ `22:22:59` Unit: ProtectSystem=strict  
✅ `22:22:59` Unit: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `22:22:59` Unit: ProtectHome=yes  
✅ `22:22:59` Unit: PrivateTmp=yes  
✅ `22:22:59` Unit: PrivateDevices=yes  
✅ `22:22:59` Unit: ProtectKernelTunables=yes  
✅ `22:22:59` Unit: ProtectKernelModules=yes  
✅ `22:22:59` Unit: ProtectKernelLogs=yes  
✅ `22:22:59` Unit: ProtectControlGroups=yes  
✅ `22:22:59` Unit: ProtectClock=yes  
✅ `22:22:59` Unit: ProtectHostname=yes  
✅ `22:22:59` Unit: RestrictSUIDSGID=yes  
✅ `22:22:59` Unit: RestrictRealtime=yes  
✅ `22:22:59` Unit: RestrictNamespaces=yes  
✅ `22:22:59` Unit: LockPersonality=yes  
✅ `22:22:59` Unit: SystemCallArchitectures=native  
✅ `22:22:59` Unit: CapabilityBoundingSet=  
✅ `22:22:59` Unit: UMask=0077  
✅ `22:22:59` Unit: LimitCORE=0  
✅ `22:22:59` Unit: MemoryMax=256M  
✅ `22:22:59` Unit: WantedBy=multi-user.target  
✅ `22:22:59` The unit names paths, never the secret  
✅ `22:22:59` systemctl show: ProtectSystem=strict  
✅ `22:22:59` systemctl show: ProtectHome=yes  
✅ `22:22:59` systemctl show: NoNewPrivileges=yes  
✅ `22:22:59` systemctl show: PrivateTmp=yes  
✅ `22:23:00` systemctl show: PrivateDevices=yes  
✅ `22:23:00` systemctl show: RestrictSUIDSGID=yes  
✅ `22:23:00` systemctl show: LockPersonality=yes  
✅ `22:23:00` systemctl show: ReadWritePaths=/var/lib/lamalibre/apps/e2e-apphost  
✅ `22:23:00` systemctl show: MemoryMax=268435456  
✅ `22:23:00` systemctl show: CapabilityBoundingSet=  
✅ `22:23:00` systemctl show: UMask=0077  
✅ `22:23:00` systemctl show: Restart=always  
✅ `22:23:00` systemctl show: LimitCORE=0  
✅ `22:23:00` systemctl show: TriggeredBy=lamalibre-app-e2e-apphost.socket  
✅ `22:23:00` systemctl show: Requires= names lamalibre-app-e2e-apphost.socket  
✅ `22:23:00` systemctl show: After= names lamalibre-app-e2e-apphost.socket  
✅ `22:23:00` No lamalibre-app-e2e-apphost.service.d drop-in directory: the unit is all there is  

## The socket unit: systemd holds the port

✅ `22:23:00` /etc/systemd/system/lamalibre-app-e2e-apphost.socket: root:root 0644  
✅ `22:23:00` …its sections: [Unit], [Socket], [Install]  
✅ `22:23:00` …its directives: Description, ListenStream, Accept, NoDelay, Service, WantedBy — nothing else  
✅ `22:23:00` Socket unit: ListenStream=127.0.0.1:21000  
✅ `22:23:00` Socket unit: Accept=no  
✅ `22:23:00` Socket unit: NoDelay=true  
✅ `22:23:00` Socket unit: Service=lamalibre-app-e2e-apphost.service  
✅ `22:23:00` Socket unit: WantedBy=sockets.target  
✅ `22:23:00` …and no secret in it  
✅ `22:23:00` lamalibre-app-e2e-apphost.socket is active (running: its service has it) and enabled  
✅ `22:23:00` systemctl show: Listen=127.0.0.1:21000 (Stream)  
✅ `22:23:00` systemctl show: Accept=no, NoDelay=yes, Triggers=lamalibre-app-e2e-apphost.service  
✅ `22:23:00` ss: one listening socket on port 21000  
✅ `22:23:00` …on 127.0.0.1:21000  
✅ `22:23:00` …held by systemd (pid 1)…  
✅ `22:23:00` …and by the agent half (MainPID 32704), the same socket  
✅ `22:23:00` The agent half's descriptor 3 is that listening socket (inode 104426)  
✅ `22:23:00` lamaste-agent apphost status: unit active, socket active  

## Through the tunnel: the installed version answers

✅ `22:23:00` GET /api/e2e-apphost/ping reaches the service on the agent VM  
✅ `22:23:00` …the installed version, 1.0.0  
✅ `22:23:00` …running as lamaste-app-e2e-apphost  
✅ `22:23:00` …which sees the admin as its caller  
✅ `22:23:00` …listening on systemd's socket, descriptor 3, with LISTEN_* cleared from its environment  
✅ `22:23:00` The admin page's bundle comes from the agent half  
✅ `22:23:01` Sandbox: the service is lamaste-app-e2e-apphost, not root  
✅ `22:23:01` Sandbox: it writes its data directory  
✅ `22:23:01` Sandbox: no write to etc (EROFS)  
✅ `22:23:01` Sandbox: no write to code (EROFS)  
✅ `22:23:01` Sandbox: no write to appsDir (EROFS)  
✅ `22:23:01` Sandbox: no write to configDir (EROFS)  
✅ `22:23:01` Sandbox: no write to usrLocal (EROFS)  
✅ `22:23:01` Sandbox: no write to root (EACCES)  
✅ `22:23:01` Sandbox: no write to home (EACCES)  
✅ `22:23:01` Sandbox: no write to runLock (EROFS)  
✅ `22:23:01` Sandbox: no write to run (EROFS)  
✅ `22:23:01` Sandbox: no write to varCrash (EROFS)  
✅ `22:23:01` Sandbox: /run/lock, writable by every user, is read-only to it (ReadOnlyPaths=/run)  
✅ `22:23:01` Sandbox: it has a /tmp…  
✅ `22:23:01` …of its own (PrivateTmp): nothing appears in the machine's /tmp  
✅ `22:23:01` Sandbox: it has a /var/tmp…  
✅ `22:23:01` …of its own: nothing appears in the machine's /var/tmp  
✅ `22:23:01` Sandbox: its /dev/shm is an empty one it cannot write (TemporaryFileSystem)… (EACCES)  
✅ `22:23:01` …and nothing appears in the machine's /dev/shm  
✅ `22:23:01` Sandbox: no new privileges, no capabilities  
✅ `22:23:01` Sandbox: the agent's own state (its keys) is out of reach (EACCES)  
✅ `22:23:01` Sandbox: /etc/shadow is out of reach (EACCES)  
✅ `22:23:01` Sandbox: it sends UDP (dgram binds a port of its own): holding its TCP port took nothing else from it  

## Feria's record: the panel installed as itself, the agent pulled the package itself

✅ `22:23:01` The packument of @lamalibre/e2e-apphost-server was read  
✅ `22:23:01` …by the panel's own identity, ci:auth.test.lamaste.local/lamaste-server  
✅ `22:23:01` …which also pulled @lamalibre/e2e-apphost-server-1.0.0.tgz, and nobody else did  
✅ `22:23:01` No package was served to a request the stand-in Feria could not attribute  
✅ `22:23:01` The packument of @lamalibre/e2e-apphost-agent was read by the panel as itself: the pin came from the panel's own credential  
✅ `22:23:01` …and by nobody but the panel, the hosting agent and this spec's own read  
✅ `22:23:01` agent:test-agent downloaded @lamalibre/e2e-apphost-agent-1.0.0.tgz  
✅ `22:23:01` …and nobody else did: the relay pinned it from the packument alone  
✅ `22:23:01` Its token: an agent token, read scope  
✅ `22:23:01` …brokered by the panel's OIDC identity  

## Uninstall with purge leaves nothing

✅ `22:23:11` The uninstall operation succeeded ()  
✅ `22:23:11` Step: agent uninstall:pre-teardown  
✅ `22:23:11` Step: remove the tunnel  
✅ `22:23:11` Step: agent uninstall:post-teardown  
✅ `22:23:11` Step: remove the agent half  
✅ `22:23:11` Step: revoke the secret and the capability  
✅ `22:23:11` Step: remove the package  
✅ `22:23:11` The agent half went before the secret it runs with  
✅ `22:23:12` The plugin is gone from the relay  
✅ `22:23:12` Uninstalled: no hosting record (no secret)  
✅ `22:23:12` Uninstalled: no internal tunnel  
✅ `22:23:12` Uninstalled: no plugin:e2e-apphost:host on the agent's certificate  
✅ `22:23:12` Audit: plugin.agent-half.removed, purge  
✅ `22:23:12` No unit on the agent VM  
✅ `22:23:12` No socket unit  
✅ `22:23:12` No drop-in directory  
✅ `22:23:12` Nothing listens on port 21000 any more: the socket let go of it  
✅ `22:23:12` No code, config or data directory  
✅ `22:23:12` No lamaste-app-e2e-apphost account or group  
✅ `22:23:12` The agent's record no longer lists it  
✅ `22:23:12` The agent's own copy of the plugin config is gone  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `217` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `217` |

ℹ️ `22:23:12` Cleaning up test resources...  
