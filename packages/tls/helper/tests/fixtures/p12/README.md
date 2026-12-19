# PKCS#12 fixtures

Test-only material for lamaste-tls's P12 rule: the helper accepts exactly the union of what every
supported Node accepts (`packages/core/docs/tls-client-helper-design.md`).

- `ca.pem`, `leaf.pem`, `leaf-key.pem`: an EC test CA and a leaf it issued, with the leaf's key.
- `rsa.pem`, `rsa-key.pem`: a self-signed RSA test certificate and its key.
- `001.p12` … `084.p12`: these, exported with each PBE scheme, cipher, MAC digest and password
  form; `manifest.json` records each one's arguments, password and every supported Node's verdict.

None of these keys protects anything. The files here were made with OpenSSL 4.1.0
(`manifest.json`'s `generatedWith`); `generate.sh` needs OpenSSL 3.4 or later to make them again.
`node node-verdicts.cjs record` records the running Node's verdicts, `check` compares them (CI runs
`check` on Node 20, 22, 24 and 26).

What `openssl pkcs12 -export` cannot write (PBES2 with each PRF, bags in another order, several
keys) is built by hand in `test/p12-structure.test.js`.
