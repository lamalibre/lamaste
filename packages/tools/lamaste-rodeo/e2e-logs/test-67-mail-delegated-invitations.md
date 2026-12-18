# Lamaste E2E: 67 — Mail: a delegated invitation mailed, and a new link (Three-VM)

> Started at `2026-12-18 23:26:59 UTC`


## Pre-flight

✅ `23:27:00` Onboarding is complete  
✅ `23:27:00` Agent test-agent is enrolled on the host  
✅ `23:27:00` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:27:00` The agent VM's lamaste-agent has the apphost command  
✅ `23:27:00` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `23:27:01` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `23:27:02` Domain lamaste-second.local added (201)  
✅ `23:27:02` …pending until activated  
✅ `23:27:02` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `23:27:02` …the one required record is auth.lamaste-second.local  
✅ `23:27:03` lamaste-second.local is active  
✅ `23:27:04` B speaks Turkish  
✅ `23:27:09` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `23:27:10` PUT /api/settings/mail: the relay's transport to the sink  

## The inviting plugin on B, hosted, served

✅ `23:27:11` Fixture built: @lamalibre/e2e-pmail-server  
✅ `23:27:19` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pmail-server, @lamalibre/e2e-pmail-agent )  
✅ `23:27:19` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:27:21` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:27:21.173Z"})  
✅ `23:27:21` …through its own OIDC client  
✅ `23:27:25` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:27:29` Installed @lamalibre/e2e-pmail-server@1.0.0  
✅ `23:27:30` …approved  
✅ `23:27:30` …moved to B, before any surface  
✅ `23:27:40` …hosted on test-agent ()  
✅ `23:27:54` …its hosting is up  
✅ `23:27:54` …ready: its agent half's first complete sync ended at the head  
✅ `23:27:56` POST /api/plugins/e2e-pmail/web-surface {accessMode: restricted}  
✅ `23:27:56` …the site e2e59web.lamaste-second.local, restricted, on B  
✅ `23:27:56` …served  

## A coordinator, invitations allowed to e2e-mail.example.com

✅ `23:27:58` User e2e59-coord created, member of lamaste-second.local (external)  
✅ `23:27:58` e2e59-coord entitled as coordinator  
✅ `23:27:59` Granted site f4ebd79f-401f-4904-b34e-c4ac8730a046 to user e2e59-coord  
✅ `23:27:59` The audience holds e2e59-coord as coordinator  
✅ `23:27:59` Invitations enabled for e2e-pmail, to e2e-mail.example.com  
✅ `23:28:01` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter's page: the mail and "new link" words, in Turkish

✅ `23:28:01` auth.lamaste-second.local/invitations/e2e-pmail: lang="tr"  
✅ `23:28:01` …its data block: invitations.reissue Yeni bağlantı  
✅ `23:28:01` …and the mailed / not-mailed words  

## The invitation mailed, in Turkish

✅ `23:28:01` e2e59-coord invites deniz-1797636419@e2e-mail.example.com as viewer: 201  
✅ `23:28:01` …the answer: mail sent, no link (it goes by mail only)  
✅ `23:28:01` …no token anywhere in the answer  
✅ `23:28:01` The sink holds the invitation  
✅ `23:28:02` …From the relay's sender  
✅ `23:28:02` …in Turkish (Davetiniz: E2E App Host (main))  
✅ `23:28:02` …its link on auth.lamaste-second.local  
✅ `23:28:02` The inviter's list: mail sent  
✅ `23:28:02` The administrator's list: mail sent  
✅ `23:28:02` A name that reads as a host name: 400  
✅ `23:28:02` …invalid_request, field displayName  

## A new link: the old one dead, the new one mailed

✅ `23:28:02` POST …/e2e-pmail/729c5e72-ae89-43f8-9101-4937d7ceb56c/reissue: 200  
✅ `23:28:02` …the same invitation, mailed again, no link answered  
✅ `23:28:02` The sink holds the new link  
✅ `23:28:02` …a new token  
✅ `23:28:02` The old link is dead  
✅ `23:28:03` The new one answers  
✅ `23:28:03` The administrator's list: reissued  
✅ `23:28:05` Accepted with the new link  
✅ `23:28:05` An accepted invitation gets no new link: 409  
✅ `23:28:05` …invitation_not_pending  

## No transport: not-configured, the link answered to the inviter

✅ `23:28:32` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `23:28:32` Another invitation: 201  
✅ `23:28:32` …mail not-configured, its link answered  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `23:28:33` Cleaning up test resources...  
