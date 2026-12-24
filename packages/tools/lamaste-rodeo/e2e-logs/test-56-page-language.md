# Lamaste E2E: 56 — A domain's page language: Turkish where set, English elsewhere (Three-VM)

> Started at `2026-12-24 20:29:29 UTC`


## Pre-flight

✅ `20:29:29` Onboarding is complete  
✅ `20:29:29` Agent test-agent is enrolled on the host  
✅ `20:29:29` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:29:29` The agent VM's lamaste-agent has the apphost command  
✅ `20:29:29` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:29:30` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  

## B and C active; B branded; A, the primary, left alone

✅ `20:29:31` Domain lamaste-second.local added (201)  
✅ `20:29:31` …pending until activated  
✅ `20:29:31` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:29:31` …the one required record is auth.lamaste-second.local  
✅ `20:29:32` lamaste-second.local is active  
✅ `20:29:33` Domain lamaste-third.local added (201)  
✅ `20:29:33` …pending until activated  
✅ `20:29:33` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `20:29:33` …the one required record is auth.lamaste-third.local  
✅ `20:29:34` lamaste-third.local is active  
✅ `20:29:35` No domain has a language yet  
✅ `20:29:35` B branded E2E Marka 56, no warning  
✅ `20:29:36` …rendered  

## B speaks Turkish, C English

✅ `20:29:37` PUT /api/domains/lamaste-second.local/language {language: tr}: 200  
✅ `20:29:37` …changed, tr, no warning  
✅ `20:29:37` PUT /api/domains/lamaste-third.local/language {language: en}: changed, no warning  
✅ `20:29:37` The same language again: unchanged  
✅ `20:29:38` GET /api/domains: A none, B tr, C en  
✅ `20:29:38` B's rendering (brand and language) and C's (language alone) are current  
✅ `20:29:38` …C's rendering: revision 0 (no brand), language en  
✅ `20:29:38` The running Authelia is the pinned release ({"running":"4.39.28","pinned":"4.39.28"})  
✅ `20:29:38` Setting a language restarted no Authelia  

## The sign-in page: lang follows the domain, the menu hidden

✅ `20:29:38` auth.lamaste-second.local/: <html lang="tr" data-authelia-lang="…">  
✅ `20:29:38` …its noscript sentence in Turkish (ASCII character references)  
✅ `20:29:38` …links /brand.css  
✅ `20:29:39` auth.lamaste-second.local/brand.css hides the language menu (#language-button)  
✅ `20:29:39` …and keeps the brand's accent  
✅ `20:29:39` auth.lamaste-third.local/: <html lang="en" data-authelia-lang="…">  
✅ `20:29:39` …no Turkish noscript sentence  
✅ `20:29:39` auth.lamaste-third.local/brand.css hides the menu too (a language, no brand)  
✅ `20:29:39` auth.test.lamaste.local/: Authelia's own <html lang>  
✅ `20:29:39` …not rewritten (no language)  

## Every locale path answers the domain's language

✅ `20:29:39` auth.lamaste-second.local/locales/en/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `20:29:39` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `20:29:39` auth.lamaste-second.local/locales/de-AT/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `20:29:40` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `20:29:40` auth.lamaste-second.local/locales/tr/portal.json: "Loading" is Lamaste's supplement, Yükleniyor  
✅ `20:29:40` …"Powered by" corrected and brand-spliced: Altyapı: E2E Marka 56  
✅ `20:29:40` …settings.json the same file for de-AT and tr  
✅ `20:29:40` …and not C's  
✅ `20:29:40` …consent.json answered for ar as well  
✅ `20:29:40` auth.lamaste-third.local/locales/tr/portal.json: English (Loading)  
✅ `20:29:41` auth.lamaste-third.local/locales/de-AT/portal.json: English (Loading)  
✅ `20:29:41` …Authelia's English, no brand to splice  
✅ `20:29:41` auth.test.lamaste.local/locales/tr/portal.json: Authelia's own (its Turkish lacks "Loading")  
✅ `20:29:41` …and its de-AT is not its English  

## The invitation page and the inviter's page: Turkish on B, English on C and A

✅ `20:29:41` auth.<B|C|A>/invite: 200  
✅ `20:29:41` B: lang="tr"  
✅ `20:29:41` …titled E2E Marka 56 — Daveti kabul edin  
✅ `20:29:41` …its data block: tr, invite.title Daveti kabul edin  
✅ `20:29:41` …invite.invalidLink in Turkish  
✅ `20:29:42` C: lang="en"  
✅ `20:29:42` …the stock English title  
✅ `20:29:42` …its data block: en  
✅ `20:29:42` A (no language): lang="en"  
✅ `20:29:42` …its data block: en  
✅ `20:29:42` B with Accept-Language: en-US: still Turkish (the domain decides)  
✅ `20:29:42` A with Accept-Language: tr-TR: still English  
✅ `20:29:42` B's and C's invitation page: byte for byte the same script  
✅ `20:29:42` …and A's  
✅ `20:29:42` …one Content-Security-Policy on B and C  
✅ `20:29:42` …and A  
✅ `20:29:42` The inviter's page on B: lang="tr"  
✅ `20:29:42` …titled E2E Marka 56 — Kişi davet edin  
✅ `20:29:42` …its data block: tr  
✅ `20:29:42` …on C: Lamaste — Invite People  
✅ `20:29:42` …one Content-Security-Policy on B and C  

## The plugin installed on B; its site before approval: the "not available" page in Turkish

✅ `20:29:42` Fixture built: @lamalibre/e2e-plang-server  
✅ `20:29:51` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-plang-server, @lamalibre/e2e-plang-agent )  
✅ `20:29:51` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:29:52` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:29:52.597Z"})  
✅ `20:29:52` …through its own OIDC client  
✅ `20:29:53` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:29:57` Installed @lamalibre/e2e-plang-server@1.0.0, not approved  
✅ `20:29:58` …moved to B  
✅ `20:30:00` Its web surface created, restricted  
✅ `20:30:00` …not served: not approved  
✅ `20:30:00` https://e2e56web.lamaste-second.local/: 503 until it is served  
✅ `20:30:00` …Lamaste's page, lang="tr" (P8)  
✅ `20:30:00` …Uygulama şu anda kullanılamıyor  
✅ `20:30:00` …Lütfen birkaç dakika sonra yeniden deneyin.  
✅ `20:30:00` …in B's brand  
✅ `20:30:00` …not nginx's stock page  
✅ `20:30:00` …its CSP names its style by hash  
✅ `20:30:00` …never cached  

## Approved, hosted, served

✅ `20:30:00` e2e-plang approved  
✅ `20:30:11` …hosted on test-agent ()  
✅ `20:30:24` …its hosting is up  
✅ `20:30:24` …ready: its agent half's first complete sync ended at the head  
✅ `20:30:24` …its web surface served  

## A coordinator (external of B), a member of B and C, a member of A alone; tunnels on B and C

✅ `20:30:26` User e2e56-coord created, member of lamaste-second.local (external)  
✅ `20:30:27` User e2e56-member created, member of lamaste-second.local and lamaste-third.local  
✅ `20:30:29` User e2e56-outsider created, member of test.lamaste.local  
✅ `20:30:31` Tunnel e2e56bauth.lamaste-second.local (authenticated), carried by test-agent  
✅ `20:30:33` Tunnel e2e56bres.lamaste-second.local (restricted), carried by test-agent  
✅ `20:30:36` Tunnel e2e56cres.lamaste-third.local (restricted), carried by test-agent  
✅ `20:30:38` Tunnel e2e56cauth.lamaste-third.local (authenticated), carried by test-agent  
✅ `20:30:38` e2e56-coord entitled as coordinator  
✅ `20:30:39` Granted site 4e6e8871-279e-4b73-8185-f91e602f7406 to user e2e56-coord  
✅ `20:30:39` The audience holds e2e56-coord as coordinator  
✅ `20:30:39` Invitations enabled for e2e-plang  
✅ `20:30:41` e2e56-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The refusals the pages map: each with its code

✅ `20:30:41` A token nobody holds: 404  
✅ `20:30:41` …invitation_not_found  
✅ `20:30:41` e2e56-coord invites ayse@example.test as viewer: 201  
✅ `20:30:41` …a link on the sign-in host, the token in its fragment  
✅ `20:30:41` …and revokes it  
✅ `20:30:42` Its token: 410  
✅ `20:30:42` …invitation_closed  
✅ `20:30:42` The inviter revokes an invitation that does not exist: 404  
✅ `20:30:42` …not_found (the inviter's page's key)  
✅ `20:30:42` e2e56-coord invites deniz@example.test as viewer: 201  
✅ `20:30:42` …a link on the sign-in host, the token in its fragment  
✅ `20:30:44` Accepted  
✅ `20:30:44` Its token once used: 410  
✅ `20:30:44` …invitation_used  
✅ `20:30:44` …the API answers codes, never the page's words  

## The access-request page: Turkish on B, English on C (P6)

✅ `20:30:46` e2e56-invitee-1798144169 signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:30:46` e2e56-invitee-1798144169 (external, not granted) on B's authenticated tunnel: 403  
✅ `20:30:46` …the access-request page in Turkish (lang="tr")  
✅ `20:30:46` …Erişim izni gerekiyor  
✅ `20:30:46` …Giriş yapılan hesap: e2e56-invitee-1798144169  
✅ `20:30:46` …its e-mail template's Subject is Konu:  
✅ `20:30:46` …the subject in Turkish  
✅ `20:30:46` …the message templates in Turkish  
✅ `20:30:46` …no English heading  
✅ `20:30:48` e2e56-member signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:30:48` e2e56-member (member of B, no grant) on B's restricted tunnel: 403  
✅ `20:30:48` …in Turkish  
✅ `20:31:03` e2e56-member signed in at auth.lamaste-third.local (password, TOTP)  
✅ `20:31:03` e2e56-member (member of C, no grant) on C's restricted tunnel: 403  
✅ `20:31:03` …the access-request page  
✅ `20:31:03` …not the domain refusal  
✅ `20:31:03` …never a redirect to a sign-in page  
✅ `20:31:03` …in English (lang="en")  
✅ `20:31:03` …Subject:  

## The domain refusal: Turkish on B, English on C (P7)

✅ `20:31:04` e2e56-outsider signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:31:05` e2e56-outsider (member of A alone) on B's tunnel: 403  
✅ `20:31:05` …the domain refusal in Turkish (lang="tr")  
✅ `20:31:05` …lamaste-second.local üyesi değilsiniz  
✅ `20:31:05` …titled İzin verilmiyor — lamaste-second.local  
✅ `20:31:05` …the sign-out link in Turkish, on B's sign-in host  
✅ `20:31:05` …no English  
✅ `20:31:32` e2e56-outsider signed in at auth.lamaste-third.local (password, TOTP)  
✅ `20:31:33` e2e56-outsider on C's tunnel: 403  
✅ `20:31:33` …the domain refusal page  
✅ `20:31:33` …naming lamaste-third.local  
✅ `20:31:33` …never a redirect to a sign-in page (no login loop)  
✅ `20:31:33` …in English (lang="en")  

## Gatekeeper's "not allowed" page follows the domain the path names (P9)

✅ `20:31:33` A shell check of e2e56web.lamaste-second.local without its original request: 403  
✅ `20:31:33` …Gatekeeper's page in Turkish (lang="tr")  
✅ `20:31:33` …İzin verilmiyor  
✅ `20:31:33` …for a host on C: in English  
✅ `20:31:33` …Not Allowed  

## B and C back to unset

✅ `20:31:34` PUT /api/domains/lamaste-second.local/language {language: null}: cleared, no warning  
✅ `20:31:34` auth.lamaste-second.local/: lang no longer rewritten  
✅ `20:31:34` …its de-AT locale is no longer the forced Turkish  
✅ `20:31:34` …its menu shown again (brand.css without the rule)  
✅ `20:31:34` …its invitation page in English  
✅ `20:31:34` …with its brand  
✅ `20:31:35` lamaste-third.local cleared  
✅ `20:31:35` …its language-only rendering is gone  
✅ `20:31:35` auth.lamaste-third.local/brand.css: the stock stylesheet (4.13)  
✅ `20:31:35` …without the language rule  
✅ `20:31:35` The audit: domain.language.updated for lamaste-second.local, null → tr, then tr → null  
✅ `20:31:35` …for lamaste-third.local, null → en, then en → null  
✅ `20:31:35` Clearing the languages restarted no Authelia  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `173` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `173` |

ℹ️ `20:31:35` Cleaning up test resources...  
