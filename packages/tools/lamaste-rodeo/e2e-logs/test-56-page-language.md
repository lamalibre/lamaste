# Lamaste E2E: 56 — A domain's page language: Turkish where set, English elsewhere (Three-VM)

> Started at `2026-12-19 09:38:28 UTC`


## Pre-flight

✅ `09:38:28` Onboarding is complete  
✅ `09:38:29` Agent test-agent is enrolled on the host  
✅ `09:38:29` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `09:38:29` The agent VM's lamaste-agent has the apphost command  
✅ `09:38:29` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `09:38:29` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## B and C active; B branded; A, the primary, left alone

✅ `09:38:31` Domain lamaste-second.local added (201)  
✅ `09:38:31` …pending until activated  
✅ `09:38:31` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:38:31` …the one required record is auth.lamaste-second.local  
✅ `09:38:32` lamaste-second.local is active  
✅ `09:38:33` Domain lamaste-third.local added (201)  
✅ `09:38:33` …pending until activated  
✅ `09:38:33` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `09:38:33` …the one required record is auth.lamaste-third.local  
✅ `09:38:35` lamaste-third.local is active  
✅ `09:38:35` No domain has a language yet  
✅ `09:38:36` B branded E2E Marka 56, no warning  
✅ `09:38:36` …rendered  

## B speaks Turkish, C English

✅ `09:38:38` PUT /api/domains/lamaste-second.local/language {language: tr}: 200  
✅ `09:38:38` …changed, tr, no warning  
✅ `09:38:39` PUT /api/domains/lamaste-third.local/language {language: en}: changed, no warning  
✅ `09:38:39` The same language again: unchanged  
✅ `09:38:39` GET /api/domains: A none, B tr, C en  
✅ `09:38:40` B's rendering (brand and language) and C's (language alone) are current  
✅ `09:38:40` …C's rendering: revision 0 (no brand), language en  
✅ `09:38:40` The running Authelia is the pinned release ({"running":"4.39.28","pinned":"4.39.28"})  
✅ `09:38:40` Setting a language restarted no Authelia  

## The sign-in page: lang follows the domain, the menu hidden

✅ `09:38:40` auth.lamaste-second.local/: <html lang="tr" data-authelia-lang="…">  
✅ `09:38:40` …its noscript sentence in Turkish (ASCII character references)  
✅ `09:38:40` …links /brand.css  
✅ `09:38:41` auth.lamaste-second.local/brand.css hides the language menu (#language-button)  
✅ `09:38:41` …and keeps the brand's accent  
✅ `09:38:41` auth.lamaste-third.local/: <html lang="en" data-authelia-lang="…">  
✅ `09:38:41` …no Turkish noscript sentence  
✅ `09:38:41` auth.lamaste-third.local/brand.css hides the menu too (a language, no brand)  
✅ `09:38:41` auth.test.lamaste.local/: Authelia's own <html lang>  
✅ `09:38:41` …not rewritten (no language)  

## Every locale path answers the domain's language

✅ `09:38:41` auth.lamaste-second.local/locales/en/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `09:38:41` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `09:38:42` auth.lamaste-second.local/locales/de-AT/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `09:38:42` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `09:38:42` auth.lamaste-second.local/locales/tr/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `09:38:42` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `09:38:42` …settings.json the same file for de-AT and tr  
✅ `09:38:42` …and not C's  
✅ `09:38:43` …consent.json answered for ar as well  
✅ `09:38:43` auth.lamaste-third.local/locales/tr/portal.json: English (Loading)  
✅ `09:38:43` auth.lamaste-third.local/locales/de-AT/portal.json: English (Loading)  
✅ `09:38:43` …Authelia's English, no brand to splice  
✅ `09:38:43` auth.test.lamaste.local/locales/tr/portal.json: Authelia's own (its Turkish lacks "Loading")  
✅ `09:38:43` …and its de-AT is not its English  

## The invitation page and the inviter's page: Turkish on B, English on C and A

✅ `09:38:44` auth.<B|C|A>/invite: 200  
✅ `09:38:44` B: lang="tr"  
✅ `09:38:44` …titled E2E Marka 56 — Daveti kabul edin  
✅ `09:38:44` …its data block: tr, invite.title Daveti kabul edin  
✅ `09:38:44` …invite.invalidLink in Turkish  
✅ `09:38:44` C: lang="en"  
✅ `09:38:44` …the stock English title  
✅ `09:38:44` …its data block: en  
✅ `09:38:44` A (no language): lang="en"  
✅ `09:38:44` …its data block: en  
✅ `09:38:44` B with Accept-Language: en-US: still Turkish (the domain decides)  
✅ `09:38:44` A with Accept-Language: tr-TR: still English  
✅ `09:38:44` B's and C's invitation page: byte for byte the same script  
✅ `09:38:44` …and A's  
✅ `09:38:44` …one Content-Security-Policy on B and C  
✅ `09:38:44` …and A  
✅ `09:38:45` The inviter's page on B: lang="tr"  
✅ `09:38:45` …titled E2E Marka 56 — Kişi davet edin  
✅ `09:38:45` …its data block: tr  
✅ `09:38:45` …on C: Lamaste — Invite People  
✅ `09:38:45` …one Content-Security-Policy on B and C  

## The plugin installed on B; its site before approval: the "not available" page in Turkish

✅ `09:38:45` Fixture built: @lamalibre/e2e-plang-server  
✅ `09:38:54` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-plang-server, @lamalibre/e2e-plang-agent )  
✅ `09:38:54` The agent VM reaches it at http://10.13.37.1:4874  
✅ `09:38:55` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T09:38:55.624Z"})  
✅ `09:38:55` …through its own OIDC client  
✅ `09:38:59` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `09:39:04` Installed @lamalibre/e2e-plang-server@1.0.0, not approved  
✅ `09:39:04` …moved to B  
✅ `09:39:07` Its web surface created, restricted  
✅ `09:39:07` …not served: not approved  
✅ `09:39:07` https://e2e56web.lamaste-second.local/: 503 until it is served  
✅ `09:39:07` …Lamaste's page, lang="tr" (P8)  
✅ `09:39:07` …Uygulama şu anda kullanılamıyor  
✅ `09:39:07` …Lütfen birkaç dakika sonra yeniden deneyin.  
✅ `09:39:07` …in B's brand  
✅ `09:39:07` …not nginx's stock page  
✅ `09:39:07` …its CSP names its style by hash  
✅ `09:39:07` …never cached  

## Approved, hosted, served

✅ `09:39:08` e2e-plang approved  
✅ `09:39:19` …hosted on test-agent ()  
✅ `09:39:32` …its hosting is up  
✅ `09:39:32` …ready: its agent half's first complete sync ended at the head  
✅ `09:39:33` …its web surface served  

## A coordinator (external of B), a member of B and C, a member of A alone; tunnels on B and C

✅ `09:39:34` User e2e56-coord created, member of lamaste-second.local (external)  
✅ `09:39:36` User e2e56-member created, member of lamaste-second.local and lamaste-third.local  
✅ `09:39:37` User e2e56-outsider created, member of test.lamaste.local  
✅ `09:39:41` Tunnel e2e56bauth.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:39:43` Tunnel e2e56bres.lamaste-second.local (restricted), carried by test-agent  
✅ `09:39:46` Tunnel e2e56cres.lamaste-third.local (restricted), carried by test-agent  
✅ `09:39:49` Tunnel e2e56cauth.lamaste-third.local (authenticated), carried by test-agent  
✅ `09:39:49` e2e56-coord entitled as coordinator  
✅ `09:39:50` Granted site 18c5eb07-3493-4285-a368-6a94e39fa544 to user e2e56-coord  
✅ `09:39:50` The audience holds e2e56-coord as coordinator  
✅ `09:39:50` Invitations enabled for e2e-plang  
✅ `09:39:52` e2e56-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The refusals the pages map: each with its code

✅ `09:39:52` A token nobody holds: 404  
✅ `09:39:52` …invitation_not_found  
✅ `09:39:53` e2e56-coord invites ayse@example.test as viewer: 201  
✅ `09:39:53` …a link on the sign-in host, the token in its fragment  
✅ `09:39:53` …and revokes it  
✅ `09:39:53` Its token: 410  
✅ `09:39:53` …invitation_closed  
✅ `09:39:53` The inviter revokes an invitation that does not exist: 404  
✅ `09:39:53` …not_found (the inviter's page's key)  
✅ `09:39:53` e2e56-coord invites deniz@example.test as viewer: 201  
✅ `09:39:53` …a link on the sign-in host, the token in its fragment  
✅ `09:39:55` Accepted  
✅ `09:39:56` Its token once used: 410  
✅ `09:39:56` …invitation_used  
✅ `09:39:56` …the API answers codes, never the page's words  

## The access-request page: Turkish on B, English on C (P6)

✅ `09:39:57` e2e56-invitee-1797673108 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:39:58` e2e56-invitee-1797673108 (external, not granted) on B's authenticated tunnel: 403  
✅ `09:39:58` …the access-request page in Turkish (lang="tr")  
✅ `09:39:58` …Erişim izni gerekiyor  
✅ `09:39:58` …Giriş yapılan hesap: e2e56-invitee-1797673108  
✅ `09:39:58` …its e-mail template's Subject is Konu:  
✅ `09:39:58` …the subject in Turkish  
✅ `09:39:58` …the message templates in Turkish  
✅ `09:39:58` …no English heading  
✅ `09:39:59` e2e56-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:40:00` e2e56-member (member of B, no grant) on B's restricted tunnel: 403  
✅ `09:40:00` …in Turkish  
✅ `09:40:33` e2e56-member signed in at auth.lamaste-third.local (password, TOTP)  
✅ `09:40:33` e2e56-member (member of C, no grant) on C's restricted tunnel: 403  
✅ `09:40:33` …the access-request page  
✅ `09:40:33` …not the domain refusal  
✅ `09:40:33` …never a redirect to a sign-in page  
✅ `09:40:33` …in English (lang="en")  
✅ `09:40:33` …Subject:  

## The domain refusal: Turkish on B, English on C (P7)

✅ `09:40:35` e2e56-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:40:35` e2e56-outsider (member of A alone) on B's tunnel: 403  
✅ `09:40:35` …the domain refusal in Turkish (lang="tr")  
✅ `09:40:35` …lamaste-second.local üyesi değilsiniz  
✅ `09:40:35` …titled İzin verilmiyor — lamaste-second.local  
✅ `09:40:35` …the sign-out link in Turkish, on B's sign-in host  
✅ `09:40:35` …no English  
✅ `09:41:03` e2e56-outsider signed in at auth.lamaste-third.local (password, TOTP)  
✅ `09:41:03` e2e56-outsider on C's tunnel: 403  
✅ `09:41:03` …the domain refusal page  
✅ `09:41:03` …naming lamaste-third.local  
✅ `09:41:03` …never a redirect to a sign-in page (no login loop)  
✅ `09:41:03` …in English (lang="en")  

## Gatekeeper's "not allowed" page follows the domain the path names (P9)

✅ `09:41:03` A shell check of e2e56web.lamaste-second.local without its original request: 403  
✅ `09:41:03` …Gatekeeper's page in Turkish (lang="tr")  
✅ `09:41:03` …İzin verilmiyor  
✅ `09:41:03` …for a host on C: in English  
✅ `09:41:03` …Not Allowed  

## B and C back to unset

✅ `09:41:05` PUT /api/domains/lamaste-second.local/language {language: null}: cleared, no warning  
✅ `09:41:05` auth.lamaste-second.local/: lang no longer rewritten  
✅ `09:41:05` …its de-AT locale is no longer the forced Turkish  
✅ `09:41:06` …its menu shown again (brand.css without the rule)  
✅ `09:41:06` …its invitation page in English  
✅ `09:41:06` …with its brand  
✅ `09:41:06` lamaste-third.local cleared  
✅ `09:41:06` …its language-only rendering is gone  
✅ `09:41:06` auth.lamaste-third.local/brand.css: the stock stylesheet (4.13)  
✅ `09:41:06` …without the language rule  
✅ `09:41:06` The audit: domain.language.updated for lamaste-second.local, null → tr, then tr → null  
✅ `09:41:07` …for lamaste-third.local, null → en, then en → null  
✅ `09:41:07` Clearing the languages restarted no Authelia  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `173` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `173` |

ℹ️ `09:41:07` Cleaning up test resources...  
