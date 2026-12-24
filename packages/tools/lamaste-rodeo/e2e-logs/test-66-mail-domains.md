# Lamaste E2E: 66 — Mail across domains: each portal its own reset link (Three-VM)

> Started at `2026-12-24 20:54:34 UTC`


## Pre-flight

✅ `20:54:34` Onboarding is complete  
✅ `20:54:35` Agent test-agent is enrolled on the host  
✅ `20:54:35` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:54:36` Domain lamaste-second.local added (201)  
✅ `20:54:36` …pending until activated  
✅ `20:54:37` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:54:37` …the one required record is auth.lamaste-second.local  
✅ `20:54:38` lamaste-second.local is active  
✅ `20:54:39` Domain lamaste-third.local added (201)  
✅ `20:54:39` …pending until activated  
✅ `20:54:39` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `20:54:39` …the one required record is auth.lamaste-third.local  
✅ `20:54:40` lamaste-third.local is active  
✅ `20:54:41` B speaks Turkish  
✅ `20:54:48` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `20:54:49` User e2e58-b-1798145674 <e2e58-b-1798145674@e2e-mail.example.com>, member of lamaste-second.local  
✅ `20:54:51` User e2e58-c-1798145674 <e2e58-c-1798145674@e2e-mail.example.com>, member of lamaste-third.local  

## B's own transport, no relay transport

✅ `20:54:52` PUT /api/domains/lamaste-second.local/mail: B's own transport to the sink  
✅ `20:54:52` …a domain row of its own  
✅ `20:54:53` The relay has no transport  
✅ `20:54:53` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `20:54:53` auth.test.lamaste.local/ (cannot send) links no reset page  
✅ `20:54:53` auth.lamaste-third.local/ (cannot send) links none  
✅ `20:54:53` A reset on auth.lamaste-third.local: 404  
✅ `20:54:53` …reset_unavailable  

## A member of B forgets their password: Turkish, From B's sender

✅ `20:54:55` POST auth.lamaste-second.local/api/account/reset/start (by address): 202  
✅ `20:54:55` The mail is in the sink  
✅ `20:54:55` …From B's sender  
✅ `20:54:55` …in Turkish: Şifrenizi sıfırlayın  
✅ `20:54:55` …its link on auth.lamaste-second.local  
✅ `20:54:55` …naming the username  

## The relay's transport added: every portal its own reset link

✅ `20:54:56` PUT /api/settings/mail: the relay's transport  
✅ `20:54:57` auth.test.lamaste.local/ links https://auth.test.lamaste.local/reset  
✅ `20:54:57` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `20:54:57` auth.lamaste-third.local/ links https://auth.lamaste-third.local/reset  
✅ `20:54:57` Authelia's one custom_url is the primary's; the vhosts give each portal its own  

## A member of C: English, From the relay's sender

✅ `20:54:58` POST auth.lamaste-third.local/api/account/reset/start: 202  
✅ `20:54:58` The mail is in the sink  
✅ `20:54:58` …From the relay's sender  
✅ `20:54:58` …in English  
✅ `20:54:58` …its link on auth.lamaste-third.local  

## A reset for a member of B asked on C's portal: no mail

✅ `20:55:00` auth.lamaste-third.local: the same answer  
✅ `20:55:05` …but no mail: e2e58-b-1798145674 is no member of C  

## B's own transport removed: the relay's carries its mail

✅ `20:55:05` DELETE /api/domains/lamaste-second.local/mail  
✅ `20:55:05` auth.lamaste-second.local/ still links its own /reset  
✅ `20:55:06` POST /api/domains/lamaste-second.local/mail/test: sent  
✅ `20:55:06` …mailed  
✅ `20:55:06` …From the relay's sender, still in B's Turkish  

## A second reset while the first link is live: no new mail

✅ `20:55:07` Another reset on auth.lamaste-second.local: the same answer  
✅ `20:55:12` …no new mail: the link mailed minutes ago still works  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `20:55:12` Cleaning up test resources...  
