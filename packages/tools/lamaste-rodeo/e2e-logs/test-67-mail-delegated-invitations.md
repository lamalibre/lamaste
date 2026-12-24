# Lamaste E2E: 67 — Mail: a delegated invitation mailed, and a new link (Three-VM)

> Started at `2026-12-24 20:55:17 UTC`


## Pre-flight

✅ `20:55:17` Onboarding is complete  
✅ `20:55:18` Agent test-agent is enrolled on the host  
✅ `20:55:18` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:55:18` The agent VM's lamaste-agent has the apphost command  
✅ `20:55:18` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  
✅ `20:55:19` The agent VM's Node.js has node:sqlite, which the agent half's projection needs  
✅ `20:55:20` Domain lamaste-second.local added (201)  
✅ `20:55:20` …pending until activated  
✅ `20:55:20` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `20:55:20` …the one required record is auth.lamaste-second.local  
✅ `20:55:21` lamaste-second.local is active  
✅ `20:55:22` B speaks Turkish  
✅ `20:55:28` The SMTP sink answers on the host VM's 127.0.0.1:2467  
✅ `20:55:29` PUT /api/settings/mail: the relay's transport to the sink  

## The inviting plugin on B, hosted, served

✅ `20:55:29` Fixture built: @lamalibre/e2e-pmail-server  
✅ `20:55:38` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pmail-server, @lamalibre/e2e-pmail-agent )  
✅ `20:55:38` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:55:39` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:55:39.560Z"})  
✅ `20:55:39` …through its own OIDC client  
✅ `20:55:43` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:55:48` Installed @lamalibre/e2e-pmail-server@1.0.0  
✅ `20:55:48` …approved  
✅ `20:55:48` …moved to B, before any surface  
✅ `20:55:59` …hosted on test-agent ()  
✅ `20:56:12` …its hosting is up  
✅ `20:56:12` …ready: its agent half's first complete sync ended at the head  
✅ `20:56:15` POST /api/plugins/e2e-pmail/web-surface {accessMode: restricted}  
✅ `20:56:15` …the site e2e59web.lamaste-second.local, restricted, on B  
✅ `20:56:15` …served  

## A coordinator, invitations allowed to e2e-mail.example.com

✅ `20:56:17` User e2e59-coord created, member of lamaste-second.local (external)  
✅ `20:56:17` e2e59-coord entitled as coordinator  
✅ `20:56:17` Granted site 634d007e-02fb-4af4-a4f2-812bf067e3fe to user e2e59-coord  
✅ `20:56:17` The audience holds e2e59-coord as coordinator  
✅ `20:56:17` Invitations enabled for e2e-pmail, to e2e-mail.example.com  
✅ `20:56:19` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  

## The inviter's page: the mail and "new link" words, in Turkish

✅ `20:56:20` auth.lamaste-second.local/invitations/e2e-pmail: lang="tr"  
✅ `20:56:20` …its data block: invitations.reissue Yeni bağlantı  
✅ `20:56:20` …and the mailed / not-mailed words  

## The invitation mailed, in Turkish

✅ `20:56:20` e2e59-coord invites deniz-1798145717@e2e-mail.example.com as viewer: 201  
✅ `20:56:20` …the answer: mail sent, no link (it goes by mail only)  
✅ `20:56:20` …no token anywhere in the answer  
✅ `20:56:20` The sink holds the invitation  
✅ `20:56:20` …From the relay's sender  
✅ `20:56:20` …in Turkish (Davetiniz: E2E App Host (main))  
✅ `20:56:20` …its link on auth.lamaste-second.local  
✅ `20:56:21` The inviter's list: mail sent  
✅ `20:56:21` The administrator's list: mail sent  
✅ `20:56:21` A name that reads as a host name: 400  
✅ `20:56:21` …invalid_request, field displayName  

## A new link: the old one dead, the new one mailed

✅ `20:56:21` POST …/e2e-pmail/34e75ecb-8bfe-4451-a98f-cafe088ad4b7/reissue: 200  
✅ `20:56:21` …the same invitation, mailed again, no link answered  
✅ `20:56:21` The sink holds the new link  
✅ `20:56:21` …a new token  
✅ `20:56:21` The old link is dead  
✅ `20:56:22` The new one answers  
✅ `20:56:22` The administrator's list: reissued  
✅ `20:56:24` Accepted with the new link  
✅ `20:56:24` An accepted invitation gets no new link: 409  
✅ `20:56:24` …invitation_not_pending  

## No transport: not-configured, the link answered to the inviter

✅ `20:56:33` e2e59-coord signed in at auth.lamaste-second.local (password, TOTP)  
✅ `20:56:33` Another invitation: 201  
✅ `20:56:33` …mail not-configured, its link answered  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `62` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `62` |

ℹ️ `20:56:34` Cleaning up test resources...  
