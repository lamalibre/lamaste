# Lamaste E2E: 62 — A trusted publisher scope: an app plugin of a second scope (Three-VM)

> Started at `2026-12-18 23:18:36 UTC`


## Pre-flight

✅ `23:18:36` Onboarding is complete  
✅ `23:18:36` Agent test-agent is enrolled on the host  
✅ `23:18:37` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:18:37` The agent VM's lamaste-agent has the apphost command  
✅ `23:18:37` The built-in trusted scope is @lamalibre  
✅ `23:18:37` @example is not trusted on this relay  

## Published to the development Feria

✅ `23:18:37` The development Feria hosts @example (@lamalibre, @example)  
✅ `23:18:37` Fixture built: @example/e2e-scoped-server and its bundled agent half @example/e2e-scoped-agent 1.0.0  
✅ `23:18:38` npm publish @example/e2e-scoped-server@1.0.0 to the development Feria  
✅ `23:18:38` npm publish @example/e2e-scoped-agent@1.0.0 to the development Feria  
✅ `23:18:38` A package of a scope the development Feria does not host is not accepted  
✅ `23:18:39` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with no packages )  
✅ `23:18:39` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:18:41` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:18:41.026Z"})  
✅ `23:18:41` …through its own OIDC client  
✅ `23:18:41` The VMs reach the development Feria at http://192.168.2.1:4873  
✅ `23:18:41` @example/e2e-scoped-server@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `23:18:41` …byte for byte (integrity sha512-tMSnA27CyxzY0…)  
✅ `23:18:42` @example/e2e-scoped-agent@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `23:18:42` …byte for byte (integrity sha512-v4Oj6+6oCIqHq…)  

## Not trusted: the install is refused

✅ `23:18:42` Installing @example/e2e-scoped-server on a relay that does not trust @example is refused (400)  
✅ `23:18:42` …untrusted_scope  
✅ `23:18:42` …and nothing is installed  
✅ `23:18:42` A look-alike of the built-in scope (@lamalibre-evil/e2e-scoped-server) is refused  
✅ `23:18:42` A look-alike of the built-in scope (@LamaLibre/e2e-scoped-server) is refused  

## Trusting the scope: only while the registry hosts it

✅ `23:18:42` Trusting @example while the registry does not host it is refused (409)  
✅ `23:18:42` …registry_lacks_scope  
✅ `23:18:43` lamaste-server trusted-scopes add @example ({"builtIn":"@lamalibre","additional":["@example"],"effective":["@lamalibre","@example"]})  
✅ `23:18:43` GET /api/settings/trusted-scopes lists it  
✅ `23:18:43` Audit: settings.trusted-scope.added  
✅ `23:18:43` The administrators are told  
✅ `23:18:47` The agent's sync recorded the relay's list: @lamalibre,@example  

## Installed from the trusted scope; the agent half pinned

✅ `23:18:51` Installed @example/e2e-scoped-server@1.0.0  
✅ `23:18:51` …the plugin e2e-scoped, named by its route  
✅ `23:18:51` Its agent half is @example/e2e-scoped-agent  
✅ `23:18:51` …pinned at the integrity the registry publishes  
✅ `23:18:51` Approved  

## Hosted through the app host helper (protocol 3)

✅ `23:18:55` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:18:55` Host facts: the helper speaks protocol 3 or later (any trusted scope)  
✅ `23:18:56` Eligibility: test-agent can host it  
✅ `23:18:56` The agent's window is open, under a policy naming @example/e2e-scoped-agent  
✅ `23:19:07` The hosting operation succeeded ()  
✅ `23:19:07` Step: install the agent half  
✅ `23:19:07` The agent half runs on the agent VM  
✅ `23:19:07` …as lamaste-app-e2e-scoped  
✅ `23:19:07` The app host helper records @example/e2e-scoped-agent as the route's owner  
✅ `23:19:07` GET /api/e2e-scoped/ping reaches the installed version through the tunnel  
✅ `23:19:07` The agent pulled @example/e2e-scoped-agent from the relay's registry with its brokered token (@example routed there)  

## In use: the scope stays trusted, the registry stays configured

✅ `23:19:07` Removing @example while its plugin is installed is refused (409)  
✅ `23:19:07` …scope_in_use  
✅ `23:19:07` …naming @example/e2e-scoped-server  
✅ `23:19:07` Clearing the registry credential while @example is trusted is refused (409)  
✅ `23:19:07` …trusted_scopes_need_registry  

## Uninstalled with purge; the scope removed and refused again

✅ `23:19:18` Uninstalled with purge ()  
✅ `23:19:18` e2e-scoped is gone from the relay  
✅ `23:19:18` @example is no longer trusted  
✅ `23:19:18` …@lamalibre alone again  
✅ `23:19:18` Audit: settings.trusted-scope.removed  
✅ `23:19:18` Installing @example/e2e-scoped-server is refused again (untrusted_scope)  
✅ `23:19:22` The agent's sync dropped @example  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `60` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `60` |

ℹ️ `23:19:22` Cleaning up test resources...  
