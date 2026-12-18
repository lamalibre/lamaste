# Lamaste E2E: 10 — Agent Plugin Install through the Registry Broker

> Started at `2026-12-18 22:05:38 UTC`


## Pre-flight: check onboarding is complete

✅ `22:05:38` Onboarding is complete  
ℹ️ `22:05:38` Agent VM local registry name: e2e-agent; label enrolled on the host: test-agent  
✅ `22:05:38` Agent test-agent is enrolled on the host  

## Stand-in registry on the host VM

✅ `22:05:39` Fixture plugin shipped to the host VM  
✅ `22:05:43` Stand-in registry is up on the host VM  
✅ `22:05:43` Agent VM reaches the registry at http://10.13.37.1:4874  

## registry-credential set --oidc on the host

✅ `22:05:45` Credential configured through the OIDC chain ({"configured":true,"provider":"feria","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T22:05:45.085Z"})  
✅ `22:05:45` Auth kind is oidc  
✅ `22:05:45` The registry identified the panel as ci:auth.test.lamaste.local/lamaste-server  

## Agent plugin install through the broker

✅ `22:06:11` lamaste-agentd is installed on the agent VM  
✅ `22:06:13` Agent panel is running on the agent VM  
✅ `22:06:14` Agent installed @lamalibre/e2e-oidc-server from the registry  
✅ `22:06:14` Agent plugin registry lists the plugin  

## Registry saw the brokered token

✅ `22:06:14` The registry holds one token for agent:test-agent  
✅ `22:06:14` Token kind is agent  
✅ `22:06:14` Token scope is read only  
✅ `22:06:14` Brokered by the panel's OIDC identity  
✅ `22:06:14` The packument was fetched  
✅ `22:06:14` The tarball was fetched  
✅ `22:06:15` Every package request carried a token owned by agent:test-agent  
✅ `22:06:15` Every package request used a Bearer registry token  

## Agent left clean

✅ `22:06:15` The agent user's ~/.npmrc is unchanged  
✅ `22:06:15` No registry token landed in ~/.npmrc  
✅ `22:06:15` No .npmrc-install-* file remains in the agent's data directory  

## Panel audit log

✅ `22:06:15` The panel logged the brokering for test-agent  
✅ `22:06:15` The audit line carries the registry's tokenId 556b9f21-ec03-420c-a312-eaef2c589cee  

## Uninstall on the agent

✅ `22:06:15` Plugin disable answered before the panel restarted  
✅ `22:06:16` Agent panel is back after the plugin disable  
✅ `22:06:17` Agent plugin uninstalled  
✅ `22:06:17` Agent plugin registry no longer lists the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `29` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `29` |

