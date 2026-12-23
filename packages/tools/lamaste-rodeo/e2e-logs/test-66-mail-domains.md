# Lamaste E2E: 66 — Mail across domains: each portal its own reset link (Three-VM)

> Started at `2026-12-19 10:04:24 UTC`


## Pre-flight

✅ `10:04:25` Onboarding is complete  
✅ `10:04:25` Agent test-agent is enrolled on the host  
✅ `10:04:25` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `10:04:27` Domain lamaste-second.local added (201)  
✅ `10:04:27` …pending until activated  
✅ `10:04:27` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `10:04:27` …the one required record is auth.lamaste-second.local  
✅ `10:04:28` lamaste-second.local is active  
✅ `10:04:29` Domain lamaste-third.local added (201)  
✅ `10:04:29` …pending until activated  
✅ `10:04:29` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `10:04:29` …the one required record is auth.lamaste-third.local  
✅ `10:04:30` lamaste-third.local is active  
✅ `10:04:31` B speaks Turkish  
✅ `10:04:37` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `10:04:38` User e2e58-b-1797674664 <e2e58-b-1797674664@e2e-mail.example.com>, member of lamaste-second.local  
✅ `10:04:40` User e2e58-c-1797674664 <e2e58-c-1797674664@e2e-mail.example.com>, member of lamaste-third.local  

## B's own transport, no relay transport

✅ `10:04:41` PUT /api/domains/lamaste-second.local/mail: B's own transport to the sink  
✅ `10:04:41` …a domain row of its own  
✅ `10:04:42` The relay has no transport  
✅ `10:04:42` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `10:04:42` auth.test.lamaste.local/ (cannot send) links no reset page  
✅ `10:04:42` auth.lamaste-third.local/ (cannot send) links none  
✅ `10:04:42` A reset on auth.lamaste-third.local: 404  
✅ `10:04:42` …reset_unavailable  

## A member of B forgets their password: Turkish, From B's sender

✅ `10:04:44` POST auth.lamaste-second.local/api/account/reset/start (by address): 202  
✅ `10:04:44` The mail is in the sink  
✅ `10:04:44` …From B's sender  
✅ `10:04:44` …in Turkish: Şifrenizi sıfırlayın  
✅ `10:04:44` …its link on auth.lamaste-second.local  
✅ `10:04:44` …naming the username  

## The relay's transport added: every portal its own reset link

✅ `10:04:45` PUT /api/settings/mail: the relay's transport  
✅ `10:04:46` auth.test.lamaste.local/ links https://auth.test.lamaste.local/reset  
✅ `10:04:46` auth.lamaste-second.local/ links https://auth.lamaste-second.local/reset  
✅ `10:04:46` auth.lamaste-third.local/ links https://auth.lamaste-third.local/reset  
✅ `10:04:46` Authelia's one custom_url is the primary's; the vhosts give each portal its own  

## A member of C: English, From the relay's sender

✅ `10:04:47` POST auth.lamaste-third.local/api/account/reset/start: 202  
✅ `10:04:48` The mail is in the sink  
✅ `10:04:48` …From the relay's sender  
✅ `10:04:48` …in English  
✅ `10:04:48` …its link on auth.lamaste-third.local  

## A reset for a member of B asked on C's portal: no mail

✅ `10:04:49` auth.lamaste-third.local: the same answer  
✅ `10:04:54` …but no mail: e2e58-b-1797674664 is no member of C  

## B's own transport removed: the relay's carries its mail

✅ `10:04:54` DELETE /api/domains/lamaste-second.local/mail  
✅ `10:04:54` auth.lamaste-second.local/ still links its own /reset  
✅ `10:04:55` POST /api/domains/lamaste-second.local/mail/test: sent  
✅ `10:04:55` …mailed  
✅ `10:04:55` …From the relay's sender, still in B's Turkish  

## A second reset while the first link is live: no new mail

✅ `10:04:56` Another reset on auth.lamaste-second.local: the same answer  
✅ `10:05:01` …no new mail: the link mailed minutes ago still works  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `50` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `50` |

ℹ️ `10:05:01` Cleaning up test resources...  
