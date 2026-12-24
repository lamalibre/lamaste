# Lamaste E2E: 10 — Agent Plugin Install through the Registry Broker

> Started at `2026-12-24 19:32:39 UTC`


## Pre-flight: check onboarding is complete

✅ `19:32:39` Onboarding is complete  
ℹ️ `19:32:39` Agent VM local registry name: e2e-agent; label enrolled on the host: test-agent  
✅ `19:32:40` Agent test-agent is enrolled on the host  

## Stand-in registry on the host VM

✅ `19:32:40` Fixture plugin shipped to the host VM  
✅ `19:32:44` Stand-in registry is up on the host VM  
✅ `19:32:44` Agent VM reaches the registry at http://10.13.37.1:4874  

## registry-credential set --oidc on the host

✅ `19:32:45` Credential configured through the OIDC chain ({"configured":true,"provider":"feria","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T19:32:45.954Z"})  
✅ `19:32:45` Auth kind is oidc  
✅ `19:32:45` The registry identified the panel as ci:auth.test.lamaste.local/lamaste-server  

## Agent plugin install through the broker

✅ `19:32:54` lamaste-agentd is installed on the agent VM  
✅ `19:32:57` Agent panel is running on the agent VM  
✅ `19:32:57` Agent installed @lamalibre/e2e-oidc-server from the registry  
✅ `19:32:58` Agent plugin registry lists the plugin  

## Registry saw the brokered token

✅ `19:32:58` The registry holds one token for agent:test-agent  
✅ `19:32:58` Token kind is agent  
✅ `19:32:58` Token scope is read only  
✅ `19:32:58` Brokered by the panel's OIDC identity  
✅ `19:32:58` The packument was fetched  
✅ `19:32:58` The tarball was fetched  
✅ `19:32:58` Every package request carried a token owned by agent:test-agent  
✅ `19:32:58` Every package request used a Bearer registry token  

## Agent left clean

✅ `19:32:58` The agent user's ~/.npmrc is unchanged  
✅ `19:32:58` No registry token landed in ~/.npmrc  
✅ `19:32:58` No .npmrc-install-* file remains in the agent's data directory  

## Panel audit log

✅ `19:32:58` The panel logged the brokering for test-agent  
✅ `19:32:58` The audit line carries the registry's tokenId 2f8ba558-c6b6-4c4b-aca0-726e2901bac4  

## Uninstall on the agent

✅ `19:32:58` Plugin disable answered before the panel restarted  
✅ `19:33:00` Agent panel is back after the plugin disable  
✅ `19:33:00` Agent plugin uninstalled  
✅ `19:33:01` Agent plugin registry no longer lists the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `29` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `29` |

