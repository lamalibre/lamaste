# Lamaste E2E: 56 — A domain's page language: Turkish where set, English elsewhere (Three-VM)

> Started at `2026-12-18 23:01:13 UTC`


## Pre-flight

✅ `23:01:13` Onboarding is complete  
✅ `23:01:13` Agent test-agent is enrolled on the host  
✅ `23:01:13` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:01:13` The agent VM's lamaste-agent has the apphost command  
✅ `23:01:13` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `23:01:14` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## B and C active; B branded; A, the primary, left alone

✅ `23:01:15` Domain lamaste-second.local added (201)  
✅ `23:01:15` …pending until activated  
✅ `23:01:15` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `23:01:15` …the one required record is auth.lamaste-second.local  
✅ `23:01:16` lamaste-second.local is active  
✅ `23:01:17` Domain lamaste-third.local added (201)  
✅ `23:01:17` …pending until activated  
✅ `23:01:17` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `23:01:17` …the one required record is auth.lamaste-third.local  
✅ `23:01:18` lamaste-third.local is active  
✅ `23:01:18` No domain has a language yet  
✅ `23:01:19` B branded E2E Marka 56, no warning  
✅ `23:01:19` …rendered  

## B speaks Turkish, C English

✅ `23:01:20` PUT /api/domains/lamaste-second.local/language {language: tr}: 200  
✅ `23:01:20` …changed, tr, no warning  
✅ `23:01:21` PUT /api/domains/lamaste-third.local/language {language: en}: changed, no warning  
✅ `23:01:21` The same language again: unchanged  
✅ `23:01:21` GET /api/domains: A none, B tr, C en  
✅ `23:01:21` B's rendering (brand and language) and C's (language alone) are current  
✅ `23:01:21` …C's rendering: revision 0 (no brand), language en  
✅ `23:01:22` The running Authelia is the pinned release ({"running":"4.39.28","pinned":"4.39.28"})  
✅ `23:01:22` Setting a language restarted no Authelia  

## The sign-in page: lang follows the domain, the menu hidden

✅ `23:01:22` auth.lamaste-second.local/: <html lang="tr" data-authelia-lang="…">  
✅ `23:01:22` …its noscript sentence in Turkish (ASCII character references)  
✅ `23:01:22` …links /brand.css  
✅ `23:01:22` auth.lamaste-second.local/brand.css hides the language menu (#language-button)  
✅ `23:01:22` …and keeps the brand's accent  
✅ `23:01:22` auth.lamaste-third.local/: <html lang="en" data-authelia-lang="…">  
✅ `23:01:22` …no Turkish noscript sentence  
✅ `23:01:22` auth.lamaste-third.local/brand.css hides the menu too (a language, no brand)  
✅ `23:01:23` auth.test.lamaste.local/: Authelia's own <html lang>  
✅ `23:01:23` …not rewritten (no language)  

## Every locale path answers the domain's language

✅ `23:01:23` auth.lamaste-second.local/locales/en/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `23:01:23` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `23:01:23` auth.lamaste-second.local/locales/de-AT/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `23:01:23` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `23:01:23` auth.lamaste-second.local/locales/tr/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `23:01:23` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `23:01:23` …settings.json the same file for de-AT and tr  
✅ `23:01:24` …and not C's  
✅ `23:01:24` …consent.json answered for ar as well  
✅ `23:01:24` auth.lamaste-third.local/locales/tr/portal.json: English (Loading)  
✅ `23:01:24` auth.lamaste-third.local/locales/de-AT/portal.json: English (Loading)  
✅ `23:01:24` …Authelia's English, no brand to splice  
✅ `23:01:24` auth.test.lamaste.local/locales/tr/portal.json: Authelia's own (its Turkish lacks "Loading")  
✅ `23:01:24` …and its de-AT is not its English  

## The invitation page and the inviter's page: Turkish on B, English on C and A

✅ `23:01:25` auth.<B|C|A>/invite: 200  
✅ `23:01:25` B: lang="tr"  
✅ `23:01:25` …titled E2E Marka 56 — Daveti kabul edin  
✅ `23:01:25` …its data block: tr, invite.title Daveti kabul edin  
✅ `23:01:25` …invite.invalidLink in Turkish  
✅ `23:01:25` C: lang="en"  
✅ `23:01:25` …the stock English title  
✅ `23:01:25` …its data block: en  
✅ `23:01:25` A (no language): lang="en"  
✅ `23:01:25` …its data block: en  
✅ `23:01:25` B with Accept-Language: en-US: still Turkish (the domain decides)  
✅ `23:01:25` A with Accept-Language: tr-TR: still English  
✅ `23:01:25` B's and C's invitation page: byte for byte the same script  
✅ `23:01:25` …and A's  
✅ `23:01:25` …one Content-Security-Policy on B and C  
✅ `23:01:25` …and A  
✅ `23:01:26` The inviter's page on B: lang="tr"  
✅ `23:01:26` …titled E2E Marka 56 — Kişi davet edin  
✅ `23:01:26` …its data block: tr  
✅ `23:01:26` …on C: Lamaste — Invite People  
✅ `23:01:26` …one Content-Security-Policy on B and C  

## The plugin installed on B; its site before approval: the "not available" page in Turkish

✅ `23:01:26` Fixture built: @lamalibre/e2e-plang-server  
✅ `23:01:34` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-plang-server, @lamalibre/e2e-plang-agent )  
✅ `23:01:34` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:01:36` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:01:36.134Z"})  
✅ `23:01:36` …through its own OIDC client  
✅ `23:01:36` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:01:41` Installed @lamalibre/e2e-plang-server@1.0.0, not approved  
✅ `23:01:41` …moved to B  
✅ `23:01:43` Its web surface created, restricted  
✅ `23:01:43` …not served: not approved  
✅ `23:01:44` https://e2e56web.lamaste-second.local/: 503 until it is served  
✅ `23:01:44` …Lamaste's page, lang="tr" (P8)  
✅ `23:01:44` …Uygulama şu anda kullanılamıyor  
✅ `23:01:44` …Lütfen birkaç dakika sonra yeniden deneyin.  
✅ `23:01:44` …in B's brand  
✅ `23:01:44` …not nginx's stock page  
✅ `23:01:44` …its CSP names its style by hash  
✅ `23:01:44` …never cached  

## Approved, hosted, served

✅ `23:01:44` e2e-plang approved  
✅ `23:01:54` …hosted on test-agent ()  
✅ `23:02:14` …its hosting is up  
✅ `23:02:14` …ready: its agent half's first complete sync ended at the head  
✅ `23:02:14` …its web surface served  

## A coordinator (external of B), a member of B and C, a member of A alone; tunnels on B and C

✅ `23:02:16` User e2e56-coord created, member of lamaste-second.local (external)  
✅ `23:02:17` User e2e56-member created, member of lamaste-second.local and lamaste-third.local  
✅ `23:02:18` User e2e56-outsider created, member of test.lamaste.local  
✅ `23:02:21` Tunnel e2e56bauth.lamaste-second.local (authenticated), carried by test-agent  
✅ `23:02:23` Tunnel e2e56bres.lamaste-second.local (restricted), carried by test-agent  
✅ `23:02:25` Tunnel e2e56cres.lamaste-third.local (restricted), carried by test-agent  
✅ `23:02:28` Tunnel e2e56cauth.lamaste-third.local (authenticated), carried by test-agent  
✅ `23:02:28` e2e56-coord entitled as coordinator  
✅ `23:02:29` Granted site f29a5b7c-8843-4db0-98a5-cc040e7a3117 to user e2e56-coord  
✅ `23:02:29` The audience holds e2e56-coord as coordinator  
✅ `23:02:29` Invitations enabled for e2e-plang  
✅ `23:02:31` e2e56-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The refusals the pages map: each with its code

✅ `23:02:31` A token nobody holds: 404  
✅ `23:02:31` …invitation_not_found  
✅ `23:02:31` e2e56-coord invites ayse@example.test as viewer: 201  
✅ `23:02:31` …a link on the sign-in host, the token in its fragment  
✅ `23:02:31` …and revokes it  
✅ `23:02:32` Its token: 410  
✅ `23:02:32` …invitation_closed  
✅ `23:02:32` The inviter revokes an invitation that does not exist: 404  
✅ `23:02:32` …not_found (the inviter's page's key)  
✅ `23:02:32` e2e56-coord invites deniz@example.test as viewer: 201  
✅ `23:02:32` …a link on the sign-in host, the token in its fragment  
✅ `23:02:34` Accepted  
✅ `23:02:34` Its token once used: 410  
✅ `23:02:34` …invitation_used  
✅ `23:02:34` …the API answers codes, never the page's words  

## The access-request page: Turkish on B, English on C (P6)

✅ `23:02:36` e2e56-invitee-1797634873 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:02:36` e2e56-invitee-1797634873 (external, not granted) on B's authenticated tunnel: 403  
✅ `23:02:36` …the access-request page in Turkish (lang="tr")  
✅ `23:02:36` …Erişim izni gerekiyor  
✅ `23:02:36` …Giriş yapılan hesap: e2e56-invitee-1797634873  
✅ `23:02:36` …its e-mail template's Subject is Konu:  
✅ `23:02:36` …the subject in Turkish  
✅ `23:02:36` …the message templates in Turkish  
✅ `23:02:36` …no English heading  
✅ `23:02:37` e2e56-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:02:38` e2e56-member (member of B, no grant) on B's restricted tunnel: 403  
✅ `23:02:38` …in Turkish  
✅ `23:03:02` e2e56-member signed in at auth.lamaste-third.local (password, TOTP)  
✅ `23:03:02` e2e56-member (member of C, no grant) on C's restricted tunnel: 403  
✅ `23:03:02` …the access-request page  
✅ `23:03:02` …not the domain refusal  
✅ `23:03:02` …never a redirect to a sign-in page  
✅ `23:03:03` …in English (lang="en")  
✅ `23:03:03` …Subject:  

## The domain refusal: Turkish on B, English on C (P7)

✅ `23:03:04` e2e56-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:03:04` e2e56-outsider (member of A alone) on B's tunnel: 403  
✅ `23:03:04` …the domain refusal in Turkish (lang="tr")  
✅ `23:03:04` …lamaste-second.local üyesi değilsiniz  
✅ `23:03:04` …titled İzin verilmiyor — lamaste-second.local  
✅ `23:03:04` …the sign-out link in Turkish, on B's sign-in host  
✅ `23:03:04` …no English  
✅ `23:03:32` e2e56-outsider signed in at auth.lamaste-third.local (password, TOTP)  
✅ `23:03:32` e2e56-outsider on C's tunnel: 403  
✅ `23:03:32` …the domain refusal page  
✅ `23:03:32` …naming lamaste-third.local  
✅ `23:03:32` …never a redirect to a sign-in page (no login loop)  
✅ `23:03:32` …in English (lang="en")  

## Gatekeeper's "not allowed" page follows the domain the path names (P9)

✅ `23:03:32` A shell check of e2e56web.lamaste-second.local without its original request: 403  
✅ `23:03:32` …Gatekeeper's page in Turkish (lang="tr")  
✅ `23:03:32` …İzin verilmiyor  
✅ `23:03:33` …for a host on C: in English  
✅ `23:03:33` …Not Allowed  

## B and C back to unset

✅ `23:03:34` PUT /api/domains/lamaste-second.local/language {language: null}: cleared, no warning  
✅ `23:03:34` auth.lamaste-second.local/: lang no longer rewritten  
✅ `23:03:34` …its de-AT locale is no longer the forced Turkish  
✅ `23:03:34` …its menu shown again (brand.css without the rule)  
✅ `23:03:34` …its invitation page in English  
✅ `23:03:34` …with its brand  
✅ `23:03:34` lamaste-third.local cleared  
✅ `23:03:34` …its language-only rendering is gone  
✅ `23:03:35` auth.lamaste-third.local/brand.css: the stock stylesheet (4.13)  
✅ `23:03:35` …without the language rule  
✅ `23:03:35` The audit: domain.language.updated for lamaste-second.local, null → tr, then tr → null  
✅ `23:03:35` …for lamaste-third.local, null → en, then en → null  
✅ `23:03:35` Clearing the languages restarted no Authelia  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `173` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `173` |

ℹ️ `23:03:35` Cleaning up test resources...  
