# Lamaste E2E: 62 — A trusted publisher scope: an app plugin of a second scope (Three-VM)

> Started at `2026-12-24 20:46:17 UTC`


## Pre-flight

✅ `20:46:17` Onboarding is complete  
✅ `20:46:17` Agent test-agent is enrolled on the host  
✅ `20:46:17` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:46:17` The agent VM's lamaste-agent has the apphost command  
✅ `20:46:18` The built-in trusted scope is @lamalibre  
✅ `20:46:18` @example is not trusted on this relay  

## Published to the development Feria

✅ `20:46:18` The development Feria hosts @example (@lamalibre, @example)  
✅ `20:46:18` Fixture built: @example/e2e-scoped-server and its bundled agent half @example/e2e-scoped-agent 1.0.0  
✅ `20:46:18` npm publish @example/e2e-scoped-server@1.0.0 to the development Feria  
✅ `20:46:19` npm publish @example/e2e-scoped-agent@1.0.0 to the development Feria  
✅ `20:46:19` A package of a scope the development Feria does not host is not accepted  
✅ `20:46:20` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with no packages )  
✅ `20:46:20` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:46:21` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:46:21.771Z"})  
✅ `20:46:21` …through its own OIDC client  
✅ `20:46:21` The VMs reach the development Feria at http://192.168.2.1:4873  
✅ `20:46:22` @example/e2e-scoped-server@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `20:46:22` …byte for byte (integrity sha512-tMSnA27CyxzY0…)  
✅ `20:46:22` @example/e2e-scoped-agent@1.0.0 fetched from the development Feria and served by the stand-in  
✅ `20:46:22` …byte for byte (integrity sha512-X2FrAih3/VGJA…)  

## Not trusted: the install is refused

✅ `20:46:22` Installing @example/e2e-scoped-server on a relay that does not trust @example is refused (400)  
✅ `20:46:22` …untrusted_scope  
✅ `20:46:23` …and nothing is installed  
✅ `20:46:23` A look-alike of the built-in scope (@lamalibre-evil/e2e-scoped-server) is refused  
✅ `20:46:23` A look-alike of the built-in scope (@LamaLibre/e2e-scoped-server) is refused  

## Trusting the scope: only while the registry hosts it

✅ `20:46:23` Trusting @example while the registry does not host it is refused (409)  
✅ `20:46:23` …registry_lacks_scope  
✅ `20:46:23` lamaste-server trusted-scopes add @example ({"builtIn":"@lamalibre","additional":["@example"],"effective":["@lamalibre","@example"]})  
✅ `20:46:24` GET /api/settings/trusted-scopes lists it  
✅ `20:46:24` Audit: settings.trusted-scope.added  
✅ `20:46:24` The administrators are told  
✅ `20:46:27` The agent's sync recorded the relay's list: @lamalibre,@example  

## Installed from the trusted scope; the agent half pinned

✅ `20:46:32` Installed @example/e2e-scoped-server@1.0.0  
✅ `20:46:32` …the plugin e2e-scoped, named by its route  
✅ `20:46:32` Its agent half is @example/e2e-scoped-agent  
✅ `20:46:32` …pinned at the integrity the registry publishes  
✅ `20:46:32` Approved  

## Hosted through the app host helper (protocol 3)

✅ `20:46:36` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:46:36` Host facts: the helper speaks protocol 3 or later (any trusted scope)  
✅ `20:46:36` Eligibility: test-agent can host it  
✅ `20:46:37` The agent's window is open, under a policy naming @example/e2e-scoped-agent  
✅ `20:46:47` The hosting operation succeeded ()  
✅ `20:46:47` Step: install the agent half  
✅ `20:46:48` The agent half runs on the agent VM  
✅ `20:46:48` …as lamaste-app-e2e-scoped  
✅ `20:46:48` The app host helper records @example/e2e-scoped-agent as the route's owner  
✅ `20:46:48` GET /api/e2e-scoped/ping reaches the installed version through the tunnel  
✅ `20:46:48` The agent pulled @example/e2e-scoped-agent from the relay's registry with its brokered token (@example routed there)  

## In use: the scope stays trusted, the registry stays configured

✅ `20:46:48` Removing @example while its plugin is installed is refused (409)  
✅ `20:46:48` …scope_in_use  
✅ `20:46:48` …naming @example/e2e-scoped-server  
✅ `20:46:48` Clearing the registry credential while @example is trusted is refused (409)  
✅ `20:46:48` …trusted_scopes_need_registry  

## Uninstalled with purge; the scope removed and refused again

✅ `20:46:59` Uninstalled with purge ()  
✅ `20:46:59` e2e-scoped is gone from the relay  
✅ `20:46:59` @example is no longer trusted  
✅ `20:46:59` …@lamalibre alone again  
✅ `20:46:59` Audit: settings.trusted-scope.removed  
✅ `20:47:00` Installing @example/e2e-scoped-server is refused again (untrusted_scope)  
✅ `20:47:03` The agent's sync dropped @example  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `60` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `60` |

ℹ️ `20:47:03` Cleaning up test resources...  
