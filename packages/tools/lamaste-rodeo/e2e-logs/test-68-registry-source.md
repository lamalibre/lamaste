# Lamaste E2E: 68 — Lamaste's packages came from Feria, never npmjs (Three-VM)

> Started at `2026-12-18 23:28:52 UTC`


## The rule, as the host's core resolves it

ℹ️ `23:28:52` root http://192.168.2.1:4873/;lamaste http://192.168.2.1:4873/;unconfigured https://feria.codelama.com.tr/;npmjs refused:lamalibre_registry_refused  
✅ `23:28:52` root: the development Feria npm's configuration names (http://192.168.2.1:4873/)  
✅ `23:28:52` the lamaste account: the same, from npm's global configuration (http://192.168.2.1:4873/)  
✅ `23:28:52` npm with no configuration: the hosted Feria  
✅ `23:28:52` npm naming npmjs for @lamalibre: refused  

## The evidence: npm's caches and logs on every VM

ℹ️ `23:28:55` host: 26 @lamalibre URLs in npm's caches and logs, 2 from the development Feria  
✅ `23:28:55` host: npm's caches hold @lamalibre requests to the development Feria (the evidence is there to read)  
✅ `23:28:55` host: no @lamalibre request to npmjs, its mirrors or the hosted Feria  
ℹ️ `23:28:57` agent: 74 @lamalibre URLs in npm's caches and logs, 4 from the development Feria  
✅ `23:28:57` agent: npm's caches hold @lamalibre requests to the development Feria (the evidence is there to read)  
✅ `23:28:57` agent: no @lamalibre request to npmjs, its mirrors or the hosted Feria  
ℹ️ `23:28:59` visitor: 9 @lamalibre URLs in npm's caches and logs, 6 from the development Feria  
✅ `23:28:59` visitor: no @lamalibre request to npmjs, its mirrors or the hosted Feria  

## The root helper's self-update names the registry

✅ `23:28:59` lamaste-priv self-update: npx --@lamalibre:registry=<registry> create-lamaste@<version>  
✅ `23:28:59` …and refuses a root npmrc naming npmjs  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `11` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `11` |

