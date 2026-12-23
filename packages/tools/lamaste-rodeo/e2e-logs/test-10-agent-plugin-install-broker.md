# Lamaste E2E: 10 — Agent Plugin Install through the Registry Broker

> Started at `2026-12-19 08:41:39 UTC`


## Pre-flight: check onboarding is complete

✅ `08:41:39` Onboarding is complete  
ℹ️ `08:41:39` Agent VM local registry name: e2e-agent; label enrolled on the host: test-agent  
✅ `08:41:39` Agent test-agent is enrolled on the host  

## Stand-in registry on the host VM

✅ `08:41:40` Fixture plugin shipped to the host VM  
✅ `08:41:45` Stand-in registry is up on the host VM  
✅ `08:41:45` Agent VM reaches the registry at http://10.13.37.1:4874  

## registry-credential set --oidc on the host

✅ `08:41:46` Credential configured through the OIDC chain ({"configured":true,"provider":"feria","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T08:41:46.791Z"})  
✅ `08:41:46` Auth kind is oidc  
✅ `08:41:46` The registry identified the panel as ci:auth.test.lamaste.local/lamaste-server  

## Agent plugin install through the broker

✅ `08:42:00` lamaste-agentd is installed on the agent VM  
✅ `08:42:02` Agent panel is running on the agent VM  
✅ `08:42:03` Agent installed @lamalibre/e2e-oidc-server from the registry  
✅ `08:42:03` Agent plugin registry lists the plugin  

## Registry saw the brokered token

✅ `08:42:03` The registry holds one token for agent:test-agent  
✅ `08:42:03` Token kind is agent  
✅ `08:42:03` Token scope is read only  
✅ `08:42:03` Brokered by the panel's OIDC identity  
✅ `08:42:03` The packument was fetched  
✅ `08:42:03` The tarball was fetched  
✅ `08:42:04` Every package request carried a token owned by agent:test-agent  
✅ `08:42:04` Every package request used a Bearer registry token  

## Agent left clean

✅ `08:42:04` The agent user's ~/.npmrc is unchanged  
✅ `08:42:04` No registry token landed in ~/.npmrc  
✅ `08:42:04` No .npmrc-install-* file remains in the agent's data directory  

## Panel audit log

✅ `08:42:04` The panel logged the brokering for test-agent  
✅ `08:42:04` The audit line carries the registry's tokenId 21cfca5f-5627-404b-9398-11ab9a961a5f  

## Uninstall on the agent

✅ `08:42:04` Plugin disable answered before the panel restarted  
✅ `08:42:06` Agent panel is back after the plugin disable  
✅ `08:42:06` Agent plugin uninstalled  
✅ `08:42:06` Agent plugin registry no longer lists the plugin  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `29` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `29` |

