# Lamaste E2E: 67 — Mail: a delegated invitation mailed, and a new link (Three-VM)

> Started at `2026-12-19 10:05:07 UTC`


## Pre-flight

✅ `10:05:07` Onboarding is complete  
✅ `10:05:07` Agent test-agent is enrolled on the host  
✅ `10:05:08` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:05:08` The agent VM's lamaste-agent has the apphost command  
✅ `10:05:08` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `10:05:08` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `10:05:10` Domain lamaste-second.local added (201)  
✅ `10:05:10` …pending until activated  
✅ `10:05:10` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `10:05:10` …the one required record is auth.lamaste-second.local  
✅ `10:05:11` lamaste-second.local is active  
✅ `10:05:12` B speaks Turkish  
✅ `10:05:18` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `10:05:19` PUT /api/settings/mail: the relay's transport to the sink  

## The inviting plugin on B, hosted, served

✅ `10:05:19` Fixture built: @lamalibre/e2e-pmail-server  
✅ `10:05:28` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pmail-server, @lamalibre/e2e-pmail-agent )  
✅ `10:05:29` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:05:30` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:05:30.245Z"})  
✅ `10:05:30` …through its own OIDC client  
✅ `10:05:34` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:05:39` Installed @lamalibre/e2e-pmail-server@1.0.0  
✅ `10:05:39` …approved  
✅ `10:05:39` …moved to B, before any surface  
✅ `10:05:50` …hosted on test-agent ()  
✅ `10:06:10` …its hosting is up  
✅ `10:06:10` …ready: its agent half's first complete sync ended at the head  
✅ `10:06:13` POST /api/plugins/e2e-pmail/web-surface {accessMode: restricted}  
✅ `10:06:13` …the site e2e59web.lamaste-second.local, restricted, on B  
✅ `10:06:13` …served  

## A coordinator, invitations allowed to e2e-mail.example.com

✅ `10:06:15` User e2e59-coord created, member of lamaste-second.local (external)  
✅ `10:06:15` e2e59-coord entitled as coordinator  
✅ `10:06:16` Granted site ed682b7a-1d03-4ff3-b095-7a8bef0e83e1 to user e2e59-coord  
✅ `10:06:16` The audience holds e2e59-coord as coordinator  
✅ `10:06:16` Invitations enabled for e2e-pmail, to e2e-mail.example.com  
✅ `10:06:18` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter's page: the mail and "new link" words, in Turkish

✅ `10:06:19` auth.lamaste-second.local/invitations/e2e-pmail: lang="tr"  
✅ `10:06:19` …its data block: invitations.reissue Yeni bağlantı  
✅ `10:06:19` …and the mailed / not-mailed words  

## The invitation mailed, in Turkish

✅ `10:06:19` e2e59-coord invites deniz-1797674707@e2e-mail.example.com as viewer: 201  
✅ `10:06:19` …the answer: mail sent, no link (it goes by mail only)  
✅ `10:06:19` …no token anywhere in the answer  
✅ `10:06:19` The sink holds the invitation  
✅ `10:06:19` …From the relay's sender  
✅ `10:06:19` …in Turkish (Davetiniz: E2E App Host (main))  
✅ `10:06:19` …its link on auth.lamaste-second.local  
✅ `10:06:19` The inviter's list: mail sent  
✅ `10:06:19` The administrator's list: mail sent  
✅ `10:06:20` A name that reads as a host name: 400  
✅ `10:06:20` …invalid_request, field displayName  

## A new link: the old one dead, the new one mailed

✅ `10:06:20` POST …/e2e-pmail/21936f40-fa92-4dd2-bafa-a0ecab32805b/reissue: 200  
✅ `10:06:20` …the same invitation, mailed again, no link answered  
✅ `10:06:20` The sink holds the new link  
✅ `10:06:20` …a new token  
✅ `10:06:20` The old link is dead  
✅ `10:06:20` The new one answers  
✅ `10:06:21` The administrator's list: reissued  
✅ `10:06:23` Accepted with the new link  
✅ `10:06:23` An accepted invitation gets no new link: 409  
✅ `10:06:23` …invitation_not_pending  

## No transport: not-configured, the link answered to the inviter

✅ `10:06:33` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `10:06:33` Another invitation: 201  
✅ `10:06:33` …mail not-configured, its link answered  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `10:06:33` Cleaning up test resources...  
