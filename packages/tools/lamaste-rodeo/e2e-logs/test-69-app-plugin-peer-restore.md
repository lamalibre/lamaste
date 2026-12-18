# Lamaste E2E: 69 — A provider restored from a backup renews its event stream (Three-VM)

> Started at `2026-12-18 23:29:00 UTC`


## Pre-flight, both plugins hosted, the shelf applied

✅ `23:29:00` Onboarding is complete  
✅ `23:29:00` Agent test-agent is enrolled on the host  
✅ `23:29:00` Sync timer lamalibre-lamaste-sync-e2e-agent.timer is active on the agent VM  
✅ `23:29:00` The agent VM's lamaste-agent has the apphost command  
✅ `23:29:01` Fixtures built: @lamalibre/e2e-pdir-server (provides e2e-pdir:read, e2e-pdir:write) and @lamalibre/e2e-pcons-server (consumes both)  
✅ `23:29:05` lamaste-agent installed on the visitor VM from the dev Feria (INSTALLED)  
✅ `23:29:05` An enrolment token for peer-agent2  
✅ `23:29:06` lamaste-agent setup on the visitor VM (  for it, the sync timer starts carrying it within 30 seconds.)  
✅ `23:29:07` The second agent peer-agent2 is enrolled and its sync timer is active  
✅ `23:29:11` The second agent's app host helper is enabled and the relay knows it from its host facts  
✅ `23:29:25` Stand-in Feria is up on the host VM (stub-registry listening on 0.0.0.0:4874 as http://10.13.37.1:4874 with @lamalibre/e2e-pdir-server, @lamalibre/e2e-pdir-agent, @lamalibre/e2e-pcons-server, @lamalibre/e2e-pcons-agent )  
✅ `23:29:26` The agent VM reaches it at http://10.13.37.1:4874  
✅ `23:29:27` The panel holds the stand-in Feria's credential (a","registryUrl":"http://10.13.37.1:4874","scope":"@lamalibre","auth":"oidc","clientId":"lamaste-server","owner":"ci:auth.test.lamaste.local/lamaste-server","configuredAt":"2026-12-18T23:29:27.175Z"})  
✅ `23:29:27` …through its own OIDC client  
✅ `23:29:31` The app host helper is enabled, the relay's key pinned, and the relay knows both from the agent's host facts  
✅ `23:29:40` e2e-pdir installed and approved (its peers block in the digest)  
✅ `23:29:40` e2e-pcons installed and approved  
✅ `23:29:51` e2e-pdir hosted on test-agent (agent VM) ()  
✅ `23:30:02` e2e-pcons hosted on peer-agent2 (visitor VM) ()  
✅ `23:30:02` Both halves are identity-ready (their feeds at the head)  
✅ `23:30:02` The relay attached its peer channel to e2e-pcons's half on the visitor VM  
✅ `23:30:02` The shelf grants e2e-pdir:read and its unit.changed events to e2e-pcons  
✅ `23:30:05` The consumer started with an 'initial' gap and holds a cursor  

## Restored without renewing the stream: reissued seq values, no gap

✅ `23:30:06` A backup of the provider's database at head 0  
✅ `23:30:06` The consumer read x-1 and x-2, written after the backup  
✅ `23:30:32` Before the restore: e2e-pcons stopped, the relay sees it down  
✅ `23:30:32` The provider restored from the backup, its stream kept  
✅ `23:30:32` Restored: e2e-pdir up again  
✅ `23:30:33` The restored outbox has the backup's stream id  
✅ `23:30:33` The restored outbox reissues seq 1, which x-1 had  
✅ `23:30:53` After the restore: e2e-pcons back, its channel attached  
✅ `23:30:53` The consumer reads on from its cursor: y-3  
✅ `23:30:53` y-1 and y-2 never reach it — their seq values are behind its cursor  
✅ `23:30:53` …and it is told nothing: the loss renewStream() closes  

## Restored and the stream renewed: the gap stream_changed

✅ `23:30:54` The consumer read z-1 and z-2, written after the second backup  
✅ `23:31:23` Before the second restore: e2e-pcons stopped, the relay sees it down  
✅ `23:31:24` The provider restored, its restore step run as lamaste-app-e2e-pdir under the unit's protections  
✅ `23:31:24` renewPeerOutboxStream answered a new stream ({"renewed":{"streamId":"a7132504-ead7-469e-bf5c-ec5fb3f30ecc","head":3,"horizon":3}})  
✅ `23:31:24` …not the backup's  
✅ `23:31:24` Restored and renewed: e2e-pdir up again  
✅ `23:31:24` The running outbox serves the renewed stream  
✅ `23:31:44` After the second restore: e2e-pcons back, its channel attached  
✅ `23:31:44` The consumer's next pull was answered the gap stream_changed (onGap ran)  
✅ `23:31:45` The gap reconciled: a cursor again, no gap pending  
✅ `23:31:45` The consumer's cursor is on the renewed stream  
✅ `23:31:45` None of w-1..w-3 crossed as events — the reconcile covers them  
✅ `23:31:45` It reads on, on the new stream: v-1  

## Restored and renewed, nothing written since: the cursor ahead of the head

✅ `23:31:46` The consumer read u-1 and u-2, written after the third backup  
✅ `23:32:15` Before the third restore: e2e-pcons stopped, the relay sees it down  
✅ `23:32:16` The provider restored and renewed again  
✅ `23:32:16` Restored a third time: e2e-pdir up again  
✅ `23:32:36` After the third restore: e2e-pcons back, its channel attached  
✅ `23:32:36` Its cursor past the restored head: stream_changed again, not a stalled pull  
✅ `23:32:36` The consumer's cursor is on the third stream  
✅ `23:32:36` It reads on: t-1  

## Restored without renewal, a gap after the backup: one stream_changed, no loop

✅ `23:32:37` The consumer read s-1 and s-2, written after the fourth backup  
✅ `23:32:37` The shelf applied again: a new grant  
✅ `23:33:04` A 'granted' gap at the head after the backup: the relay's floor is above it  
✅ `23:33:34` Before the fourth restore: e2e-pcons stopped, the relay sees it down  
✅ `23:33:34` The provider restored, its stream kept  
✅ `23:33:34` Restored a fourth time: e2e-pdir up again  
✅ `23:33:54` After the fourth restore: e2e-pcons back, its channel attached  
✅ `23:33:54` Its cursor past the restored head: stream_changed  
✅ `23:34:15` Twenty seconds on, no further gap: the floor followed the head down  
✅ `23:34:15` It reads on from the restored head: r-1  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `65` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `65` |

ℹ️ `23:34:15` Cleaning up test resources...  
