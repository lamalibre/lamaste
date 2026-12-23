# Lamaste E2E: 62 — A trusted publisher scope: an app plugin of a second scope (Three-VM)

> Started at `2026-12-19 10:20:49 UTC`


## Pre-flight

✅ `10:20:49` Onboarding is complete  
✅ `10:20:49` Agent test-agent is enrolled on the host  
✅ `10:20:49` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:20:49` The agent VM's lamaste-agent has the apphost command  
✅ `10:20:50` The built-in trusted scope is @lamalibre  
✅ `10:20:50` @example is not trusted on this relay  

## Published to the development Feria

✅ `10:20:50` The development Feria hosts @example (@lamalibre, @example)  
✅ `10:20:50` Fixture built: @example/e2e-scoped-server and its bundled agent half @example/e2e-scoped-agent 1.0.0  
✅ `10:20:50` npm publish @example/e2e-scoped-server@1.0.0 to the development Feria  
✅ `10:20:51` npm publish @example/e2e-scoped-agent@1.0.0 to the development Feria  
✅ `10:20:51` A package of a scope the development Feria does not host is not accepted  
✅ `10:20:53` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with no packages )  
✅ `10:20:53` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:20:54` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:20:54.242Z"})  
✅ `10:20:54` …through its own OIDC client  
✅ `10:20:54` The VMs reach the development Feria at http://192.168.2.1:4873  
✅ `10:20:55` @example/e2e-scoped-server@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `10:20:55` …byte for byte (integrity sha512-tMSnA27CyxzY0…)  
✅ `10:20:55` @example/e2e-scoped-agent@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `10:20:55` …byte for byte (integrity sha512-MDzWaSAvmGNAU…)  

## Not trusted: the install is refused

✅ `10:20:55` Installing @example/e2e-scoped-server on a relay that does not trust @example is refused (400)  
✅ `10:20:55` …untrusted_scope  
✅ `10:20:56` …and nothing is installed  
✅ `10:20:56` A look-alike of the built-in scope (@lamalibre-evil/e2e-scoped-server) is refused  
✅ `10:20:56` A look-alike of the built-in scope (@LamaLibre/e2e-scoped-server) is refused  

## Trusting the scope: only while the registry hosts it

✅ `10:20:56` Trusting @example while the registry does not host it is refused (409)  
✅ `10:20:56` …registry_lacks_scope  
✅ `10:20:57` lamaste-server trusted-scopes add @example ({"builtIn":"@lamalibre","additional":["@example"],"effective":["@lamalibre","@example"]})  
✅ `10:20:57` GET /api/settings/trusted-scopes lists it  
✅ `10:20:57` Audit: settings.trusted-scope.added  
✅ `10:20:57` The administrators are told  
✅ `10:21:01` The agent's sync recorded the relay's list: @lamalibre,@example  

## Installed from the trusted scope; the agent half pinned

✅ `10:21:05` Installed @example/e2e-scoped-server@1.0.0  
✅ `10:21:05` …the plugin e2e-scoped, named by its route  
✅ `10:21:05` Its agent half is @example/e2e-scoped-agent  
✅ `10:21:05` …pinned at the integrity the registry publishes  
✅ `10:21:05` Approved  

## Hosted through the app host helper (protocol 3)

✅ `10:21:10` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:21:10` Host facts: the helper speaks protocol 3 or later (any trusted scope)  
✅ `10:21:10` Eligibility: test-agent can host it  
✅ `10:21:11` The agent's window is open, under a policy naming @example/e2e-scoped-agent  
✅ `10:21:22` The hosting operation succeeded ()  
✅ `10:21:22` Step: install the agent half  
✅ `10:21:22` The agent half runs on the agent VM  
✅ `10:21:22` …as lamaste-app-e2e-scoped  
✅ `10:21:22` The app host helper records @example/e2e-scoped-agent as the route's owner  
✅ `10:21:22` GET /api/e2e-scoped/ping reaches the installed version through the tunnel  
✅ `10:21:22` The agent pulled @example/e2e-scoped-agent from the relay's registry with its brokered token (@example routed there)  

## In use: the scope stays trusted, the registry stays configured

✅ `10:21:22` Removing @example while its plugin is installed is refused (409)  
✅ `10:21:22` …scope_in_use  
✅ `10:21:22` …naming @example/e2e-scoped-server  
✅ `10:21:22` Clearing the registry credential while @example is trusted is refused (409)  
✅ `10:21:22` …trusted_scopes_need_registry  

## Uninstalled with purge; the scope removed and refused again

✅ `10:21:33` Uninstalled with purge ()  
✅ `10:21:33` e2e-scoped is gone from the relay  
✅ `10:21:34` @example is no longer trusted  
✅ `10:21:34` …@lamalibre alone again  
✅ `10:21:34` Audit: settings.trusted-scope.removed  
✅ `10:21:34` Installing @example/e2e-scoped-server is refused again (untrusted_scope)  
✅ `10:21:37` The agent's sync dropped @example  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `60` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `60` |

ℹ️ `10:21:37` Cleaning up test resources...  
