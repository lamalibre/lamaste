# Lamaste E2E: 69 — A provider restored from a backup renews its event stream (Three-VM)

> Started at `2026-12-19 10:07:06 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `10:07:06` Onboarding is complete  
✅ `10:07:07` Agent test-agent is enrolled on the host  
✅ `10:07:07` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `10:07:07` The agent VM's lamaste-agent has the apphost command  
✅ `10:07:08` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `10:07:13` lamaste-agent installed on the visitor VM from the dev Feria (INSTALLED)  
✅ `10:07:13` An enrolment token for peer-agent2  
✅ `10:07:15` lamaste-agent setup on the visitor VM (  for it, the sync timer starts carrying it within 30 seconds.)  
✅ `10:07:15` The second agent peer-agent2 is enrolled and its sync timer is active  
✅ `10:07:20` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `10:07:35` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `10:07:35` The agent VM reaches it at http://10.13.37.1:4874  
✅ `10:07:36` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-19T10:07:36.797Z"})  
✅ `10:07:36` …through its own OIDC client  
✅ `10:07:41` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `10:07:51` e2e-pdir installed and approved (its peers block in the digest)  
✅ `10:07:51` e2e-pcons installed and approved  
✅ `10:08:02` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `10:08:12` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `10:08:13` Both halves are identity-ready (their feeds at the head)  
✅ `10:08:13` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `10:08:13` The shelf grants e2e-pdir:read and its unit.changed events to e2e-pcons  
✅ `10:08:13` The consumer started with an 'initial' gap and holds a cursor  

## Restored without renewing the stream: reissued seq values, no gap

✅ `10:08:13` A backup of the provider's database at head 0  
✅ `10:08:14` The consumer read x-1 and x-2, written after the backup  
✅ `10:08:40` Before the restore: e2e-pcons stopped, the relay sees it down  
✅ `10:08:40` The provider restored from the backup, its stream kept  
✅ `10:08:40` Restored: e2e-pdir up again  
✅ `10:08:40` The restored outbox has the backup's stream id  
✅ `10:08:41` The restored outbox reissues seq 1, which x-1 had  
✅ `10:09:01` After the restore: e2e-pcons back, its channel attached  
✅ `10:09:01` The consumer reads on from its cursor: y-3  
✅ `10:09:02` y-1 and y-2 never reach it — their seq values are behind its cursor  
✅ `10:09:02` …and it is told nothing: the loss renewStream() closes  

## Restored and the stream renewed: the gap stream_changed

✅ `10:09:02` The consumer read z-1 and z-2, written after the second backup  
✅ `10:09:29` Before the second restore: e2e-pcons stopped, the relay sees it down  
✅ `10:09:30` The provider restored, its restore step run as lamaste-app-e2e-pdir under the unit's protections  
✅ `10:09:30` renewPeerOutboxStream answered a new stream ({"renewed":{"streamId":"cc7aba00-44d9-415c-a5b8-f86f9ca4a1f7","head":3,"horizon":3}})  
✅ `10:09:30` …not the backup's  
✅ `10:09:30` Restored and renewed: e2e-pdir up again  
✅ `10:09:30` The running outbox serves the renewed stream  
✅ `10:09:50` After the second restore: e2e-pcons back, its channel attached  
✅ `10:09:50` The consumer's next pull was answered the gap stream_changed (onGap ran)  
✅ `10:09:50` The gap reconciled: a cursor again, no gap pending  
✅ `10:09:51` The consumer's cursor is on the renewed stream  
✅ `10:09:51` None of w-1..w-3 crossed as events — the reconcile covers them  
✅ `10:09:51` It reads on, on the new stream: v-1  

## Restored and renewed, nothing written since: the cursor ahead of the head

✅ `10:09:52` The consumer read u-1 and u-2, written after the third backup  
✅ `10:10:22` Before the third restore: e2e-pcons stopped, the relay sees it down  
✅ `10:10:22` The provider restored and renewed again  
✅ `10:10:22` Restored a third time: e2e-pdir up again  
✅ `10:10:42` After the third restore: e2e-pcons back, its channel attached  
✅ `10:10:43` Its cursor past the restored head: stream_changed again, not a stalled pull  
✅ `10:10:43` The consumer's cursor is on the third stream  
✅ `10:10:43` It reads on: t-1  

## Restored without renewal, a gap after the backup: one stream_changed, no loop

✅ `10:10:44` The consumer read s-1 and s-2, written after the fourth backup  
✅ `10:10:44` The shelf applied again: a new grant  
✅ `10:11:11` A 'granted' gap at the head after the backup: the relay's floor is above it  
✅ `10:11:41` Before the fourth restore: e2e-pcons stopped, the relay sees it down  
✅ `10:11:41` The provider restored, its stream kept  
✅ `10:11:41` Restored a fourth time: e2e-pdir up again  
✅ `10:12:02` After the fourth restore: e2e-pcons back, its channel attached  
✅ `10:12:02` Its cursor past the restored head: stream_changed  
✅ `10:12:22` Twenty seconds on, no further gap: the floor followed the head down  
✅ `10:12:22` It reads on from the restored head: r-1  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `65` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `65` |

ℹ️ `10:12:22` Cleaning up test resources...  
