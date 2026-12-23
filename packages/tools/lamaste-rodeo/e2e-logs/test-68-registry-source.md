# Lamaste E2E: 68 — Lamaste's packages came from Feria, never npmjs (Three-VM)

> Started at `2026-12-19 10:06:54 UTC`


## The rule, as the host's core resolves it

ℹ️ `10:06:55` root http://192.168.2.1:4873/;lamaste http://192.168.2.1:4873/;unconfigured https://feria.codelama.com.tr/;npmjs refused:lamalibre_registry_refused  
✅ `10:06:55` root: the development Feria npm's configuration names (http://192.168.2.1:4873/)  
✅ `10:06:55` the lamaste account: the same, from npm's global configuration (http://192.168.2.1:4873/)  
✅ `10:06:55` npm with no configuration: the hosted Feria  
✅ `10:06:55` npm naming npmjs for @lamalibre: refused  

## The evidence: npm's caches and logs on every VM

ℹ️ `10:06:58` host: 107 @lamalibre URLs in npm's caches and logs, 12 from the development Feria  
✅ `10:06:58` host: npm's caches hold @lamalibre requests to the development Feria (the evidence is there to read)  
✅ `10:06:58` host: no @lamalibre request to npmjs, its mirrors or the hosted Feria  
ℹ️ `10:07:03` agent: 82 @lamalibre URLs in npm's caches and logs, 12 from the development Feria  
✅ `10:07:03` agent: npm's caches hold @lamalibre requests to the development Feria (the evidence is there to read)  
✅ `10:07:03` agent: no @lamalibre request to npmjs, its mirrors or the hosted Feria  
ℹ️ `10:07:06` visitor: 18 @lamalibre URLs in npm's caches and logs, 15 from the development Feria  
✅ `10:07:06` visitor: no @lamalibre request to npmjs, its mirrors or the hosted Feria  

## The root helper's self-update names the registry

✅ `10:07:06` lamaste-priv self-update: npx --@lamalibre:registry=<registry> create-lamaste@<version>  
✅ `10:07:06` …and refuses a root npmrc naming npmjs  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `11` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `11` |

