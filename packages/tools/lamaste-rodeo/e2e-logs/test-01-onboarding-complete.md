# Lamaste E2E: 01 — Onboarding Complete Verification (Three-VM)

> Started at `2026-12-24 19:24:40 UTC`


## Onboarding status

✅ `19:24:40` Onboarding status is COMPLETED  
✅ `19:24:40` Domain is set in onboarding status: test.lamaste.local  

## Core services running

✅ `19:24:40` Service nginx is active  
✅ `19:24:40` Service chisel is active  
✅ `19:24:40` Service authelia is active  
✅ `19:24:41` Service lamalibre-lamaste-serverd is active  

## Self-signed certificates exist

✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/ca.crt  
✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/ca.key  
✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/client.crt  
✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/client.key  
✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/self-signed.pem  
✅ `19:24:41` Certificate exists: /etc/lamalibre/lamaste/pki/self-signed-key.pem  

## Panel accessible via domain (mTLS)

✅ `19:24:41` Panel accessible via https://panel.test.lamaste.local (HTTP 200)  

## DNS resolution

✅ `19:24:57` DNS resolves test.lamaste.local to 10.13.37.1 (from host VM)  

## Agent VM connectivity

✅ `19:24:57` Agent VM can reach host VM at 10.13.37.1:9292 (HTTP 400)  

## Visitor VM connectivity

✅ `19:24:57` Visitor VM can reach host VM at 10.13.37.1:9292 (HTTP 400)  
✅ `19:24:57` Visitor VM can reach Authelia at auth.test.lamaste.local (HTTP 200)  

## Chisel server hardening

✅ `19:24:58` Server chisel (/usr/local/bin/chisel) is the pinned release 1.12.0  
✅ `19:24:58` Chisel authfile is 0640 lamaste:lamaste-chisel  
✅ `19:24:58` chisel.service runs as User=nobody  
✅ `19:24:58` chisel.service runs as Group=lamaste-chisel  
✅ `19:24:58` The lamaste user is a member of lamaste-chisel  
✅ `19:24:58` lamalibre-lamaste-serverd has SupplementaryGroups=lamaste-chisel  
✅ `19:24:58` No chisel fail-closed marker (startup reconciliation succeeded)  
✅ `19:24:58` chisel.service is enabled  

## Sudoers: certbot and certificate reads via root-owned wrappers

✅ `19:24:58` sudoers allows the lamaste-certbot wrapper  
✅ `19:24:58` sudoers allows the lamaste-cert-info wrapper  
✅ `19:24:58` sudoers has no direct certbot rule  
✅ `19:24:58` sudoers has no rule reaching into /etc/letsencrypt  
✅ `19:24:58` /usr/local/sbin/lamaste-certbot is root-owned 0755  
✅ `19:24:59` /usr/local/sbin/lamaste-cert-info is root-owned 0755  
✅ `19:24:59` lamaste cannot run /usr/bin/certbot through sudo  
✅ `19:24:59` lamaste-certbot rejects extra arguments (exit 2)  
✅ `19:24:59` lamaste-cert-info rejects a traversing lineage name (exit 2)  
✅ `19:24:59` lamaste-cert-info reads the tunnel certificate's expiry  

## Privilege boundary: the panel user cannot become root

✅ `19:24:59` sudoers has no wildcard rule  
✅ `19:24:59` sudoers allows the lamaste-priv helper  
✅ `19:24:59` /usr/local/sbin/lamaste-priv is root-owned 0755  
✅ `19:24:59` Retired wrappers lamaste-sign-csr / lamaste-pki-rename are gone  
✅ `19:24:59` Everything under /opt/lamalibre/lamaste is root-owned  
✅ `19:25:00` lamaste cannot write into the install directory  
✅ `19:25:00` /var/www/lamaste is lamaste:www-data 2750  
✅ `19:25:00` /etc/authelia is lamaste:lamaste-authelia 2770  
✅ `19:25:00` Authelia runs as lamaste-authelia, not root  
✅ `19:25:00` The running Authelia process belongs to lamaste-authelia  
✅ `19:25:00` chisel-server.key is lamaste:lamaste-chisel 0640  
✅ `19:25:00` chisel and Authelia units are root-owned  
✅ `19:25:00` lamaste-priv refuses a vhost with access_log (exit 2)  
✅ `19:25:00` …for that file: only the relay's own log in its own format  
✅ `19:25:00` The refused vhost was not written  
✅ `19:25:01` The former mv wildcard rule is gone  

## Port 80 redirects every host to HTTPS

✅ `19:25:01` http://10.13.37.1/a?b=1 with Host foo.example answers 301  
✅ `19:25:01` 301 Location is https://foo.example/a?b=1  
✅ `19:25:01` http://panel.test.lamaste.local/x answers 301 to HTTPS  
✅ `19:25:01` nginx site lamalibre-lamaste-http-redirect is enabled  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `55` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `55` |

