# Lamaste E2E: 69 — A provider restored from a backup renews its event stream (Three-VM)

> Started at `2026-12-24 20:57:03 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `20:57:03` Onboarding is complete  
✅ `20:57:03` Agent test-agent is enrolled on the host  
✅ `20:57:03` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `20:57:04` The agent VM's lamaste-agent has the apphost command  
✅ `20:57:04` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `20:57:09` lamaste-agent installed on the visitor VM from the dev Feria (INSTALLED)  
✅ `20:57:09` An enrolment token for peer-agent2  
✅ `20:57:11` lamaste-agent setup on the visitor VM (  for it, the sync timer starts carrying it within 30 seconds.)  
✅ `20:57:11` The second agent peer-agent2 is enrolled and its sync timer is active  
✅ `20:57:16` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `20:57:30` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `20:57:30` The agent VM reaches it at http://10.13.37.1:4874  
✅ `20:57:31` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-24T20:57:31.737Z"})  
✅ `20:57:31` …through its own OIDC client  
✅ `20:57:36` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `20:57:45` e2e-pdir installed and approved (its peers block in the digest)  
✅ `20:57:45` e2e-pcons installed and approved  
✅ `20:57:55` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `20:58:06` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `20:58:07` Both halves are identity-ready (their feeds at the head)  
✅ `20:58:07` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `20:58:07` The shelf grants e2e-pdir:read and its unit.changed events to e2e-pcons  
✅ `20:58:10` The consumer started with an 'initial' gap and holds a cursor  

## Restored without renewing the stream: reissued seq values, no gap

✅ `20:58:11` A backup of the provider's database at head 0  
✅ `20:58:11` The consumer read x-1 and x-2, written after the backup  
✅ `20:58:34` Before the restore: e2e-pcons stopped, the relay sees it down  
✅ `20:58:34` The provider restored from the backup, its stream kept  
✅ `20:58:34` Restored: e2e-pdir up again  
✅ `20:58:34` The restored outbox has the backup's stream id  
✅ `20:58:34` The restored outbox reissues seq 1, which x-1 had  
✅ `20:58:55` After the restore: e2e-pcons back, its channel attached  
✅ `20:58:55` The consumer reads on from its cursor: y-3  
✅ `20:58:55` y-1 and y-2 never reach it — their seq values are behind its cursor  
✅ `20:58:55` …and it is told nothing: the loss renewStream() closes  

## Restored and the stream renewed: the gap stream_changed

✅ `20:58:56` The consumer read z-1 and z-2, written after the second backup  
✅ `20:59:26` Before the second restore: e2e-pcons stopped, the relay sees it down  
✅ `20:59:26` The provider restored, its restore step run as lamaste-app-e2e-pdir under the unit's protections  
✅ `20:59:26` renewPeerOutboxStream answered a new stream ({"renewed":{"streamId":"70d462f0-5029-47dc-9f3e-9951ccb30589","head":3,"horizon":3}})  
✅ `20:59:26` …not the backup's  
✅ `20:59:26` Restored and renewed: e2e-pdir up again  
✅ `20:59:26` The running outbox serves the renewed stream  
✅ `20:59:43` After the second restore: e2e-pcons back, its channel attached  
✅ `20:59:43` The consumer's next pull was answered the gap stream_changed (onGap ran)  
✅ `20:59:44` The gap reconciled: a cursor again, no gap pending  
✅ `20:59:44` The consumer's cursor is on the renewed stream  
✅ `20:59:44` None of w-1..w-3 crossed as events — the reconcile covers them  
✅ `20:59:44` It reads on, on the new stream: v-1  

## Restored and renewed, nothing written since: the cursor ahead of the head

✅ `20:59:44` The consumer read u-1 and u-2, written after the third backup  
✅ `21:00:14` Before the third restore: e2e-pcons stopped, the relay sees it down  
✅ `21:00:14` The provider restored and renewed again  
✅ `21:00:15` Restored a third time: e2e-pdir up again  
✅ `21:00:35` After the third restore: e2e-pcons back, its channel attached  
✅ `21:00:35` Its cursor past the restored head: stream_changed again, not a stalled pull  
✅ `21:00:35` The consumer's cursor is on the third stream  
✅ `21:00:35` It reads on: t-1  

## Restored without renewal, a gap after the backup: one stream_changed, no loop

✅ `21:00:36` The consumer read s-1 and s-2, written after the fourth backup  
✅ `21:00:36` The shelf applied again: a new grant  
✅ `21:01:02` A 'granted' gap at the head after the backup: the relay's floor is above it  
✅ `21:01:26` Before the fourth restore: e2e-pcons stopped, the relay sees it down  
✅ `21:01:27` The provider restored, its stream kept  
✅ `21:01:27` Restored a fourth time: e2e-pdir up again  
✅ `21:01:44` After the fourth restore: e2e-pcons back, its channel attached  
✅ `21:01:44` Its cursor past the restored head: stream_changed  
✅ `21:02:06` Twenty seconds on, no further gap: the floor followed the head down  
✅ `21:02:06` It reads on from the restored head: r-1  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `65` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `65` |

ℹ️ `21:02:07` Cleaning up test resources...  
