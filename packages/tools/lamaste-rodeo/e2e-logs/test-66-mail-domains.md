# Lamaste E2E: 66 — Mail across domains: each portal its own reset link (Three-VM)

> Started at `2026-12-18 23:26:19 UTC`


## Pre-flight

✅ `23:26:20` Onboarding is complete  
✅ `23:26:20` Agent test-agent is enrolled on the host  
✅ `23:26:20` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `23:26:21` Domain lamaste-second.local added (201)  
✅ `23:26:21` …pending until activated  
✅ `23:26:21` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `23:26:21` …the one required record is auth.lamaste-second.local  
✅ `23:26:23` lamaste-second.local is active  
✅ `23:26:23` Domain lamaste-third.local added (201)  
✅ `23:26:23` …pending until activated  
✅ `23:26:23` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `23:26:23` …the one required record is auth.lamaste-third.local  
✅ `23:26:25` lamaste-third.local is active  
✅ `23:26:25` B speaks Turkish  
✅ `23:26:31` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `23:26:32` User e2e58-b-1797636379 <e2e58-b-1797636379@e2e-mail.example.com>, member of lamaste-second.local  
✅ `23:26:34` User e2e58-c-1797636379 <e2e58-c-1797636379@e2e-mail.example.com>, member of lamaste-third.local  

## B's own transport, no relay transport

✅ `23:26:35` PUT /api/domains/lamaste-second.local/mail: B's own transport to the sink  
✅ `23:26:35` …a domain row of its own  
✅ `23:26:35` The relay has no transport  
✅ `23:26:35` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `23:26:35` auth.test.lamaste.local/ (cannot send) links no reset page  
✅ `23:26:35` auth.lamaste-third.local/ (cannot send) links none  
✅ `23:26:36` A reset on auth.lamaste-third.local: 404  
✅ `23:26:36` …reset_unavailable  

## A member of B forgets their password: Turkish, From B's sender

✅ `23:26:37` POST auth.lamaste-second.local/api/account/reset/start (by address): 202  
✅ `23:26:37` The mail is in the sink  
✅ `23:26:37` …From B's sender  
✅ `23:26:37` …in Turkish: Şifrenizi sıfırlayın  
✅ `23:26:37` …its link on auth.lamaste-second.local  
✅ `23:26:37` …naming the username  

## The relay's transport added: every portal its own reset link

✅ `23:26:38` PUT /api/settings/mail: the relay's transport  
✅ `23:26:39` auth.test.lamaste.local/ links https://auth.test.lamaste.local/reset  
✅ `23:26:39` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `23:26:39` auth.lamaste-third.local/ links https://auth.lamaste-third.local/reset  
✅ `23:26:39` Authelia's one custom_url is the primary's; the vhosts give each portal its own  

## A member of C: English, From the relay's sender

✅ `23:26:40` POST auth.lamaste-third.local/api/account/reset/start: 202  
✅ `23:26:40` The mail is in the sink  
✅ `23:26:40` …From the relay's sender  
✅ `23:26:40` …in English  
✅ `23:26:40` …its link on auth.lamaste-third.local  

## A reset for a member of B asked on C's portal: no mail

✅ `23:26:42` auth.lamaste-third.local: the same answer  
✅ `23:26:47` …but no mail: e2e58-b-1797636379 is no member of C  

## B's own transport removed: the relay's carries its mail

✅ `23:26:47` DELETE /api/domains/lamaste-second.local/mail  
✅ `23:26:47` auth.lamaste-second.local/ still links its own /reset  
✅ `23:26:47` POST /api/domains/lamaste-second.local/mail/test: sent  
✅ `23:26:48` …mailed  
✅ `23:26:48` …From the relay's sender, still in B's Turkish  

## A second reset while the first link is live: no new mail

✅ `23:26:49` Another reset on auth.lamaste-second.local: the same answer  
✅ `23:26:54` …no new mail: the link mailed minutes ago still works  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `23:26:54` Cleaning up test resources...  
