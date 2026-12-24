# Lamaste E2E: 23 — Tickets Lifecycle (Three-VM)

> Started at `2026-12-24 19:38:02 UTC`


## 1. Register ticket scope

✅ `19:38:04` POST /api/tickets/scopes response has ok: true  
✅ `19:38:05` Scope create response lists the registered sub-scope name  

## 2. List ticket scopes

✅ `19:38:05` GET /api/tickets/scopes response contains registered scope name  

## 3. Create source and target agent certs with sub-scope capability

✅ `19:38:14` Source agent cert creation returns ok: true  
✅ `19:38:17` Target agent cert creation returns ok: true  
✅ `19:38:17` Extracted PEM cert/key pairs for source and target agents  

## 4. Register instance via source agent cert

✅ `19:38:17` POST /api/tickets/instances returns 201 for new instance  
✅ `19:38:17` Instance registration returned a non-empty instanceId  
✅ `19:38:17` Instance registration returned a non-empty instanceScope  
✅ `19:38:17` Instance scope embeds the registered sub-scope prefix  

## 5. Re-registering same instance returns 200 (idempotent)

✅ `19:38:18` Re-registering same (scope, agent) returns 200 (idempotent path)  

## 6. Instance heartbeat

✅ `19:38:18` POST /api/tickets/instances/:id/heartbeat returns 200  
✅ `19:38:18` Heartbeat on non-existent instance returns 404  

## 7. Admin lists assignments (filtered by our agent)

✅ `19:38:18` GET /api/tickets/assignments filtered by our target label is initially empty  

## 8. Assignment validation — malformed instanceScope is rejected

✅ `19:38:18` POST /api/tickets/assignments with malformed instanceScope returns 400  
✅ `19:38:19` DELETE /api/tickets/assignments/:agent/:scope for non-existent row returns 404  

## 9. Ticket request without assignment returns 404

✅ `19:38:19` POST /api/tickets without a matching assignment returns 404  

## 10. Admin lists tickets and sessions; agent reads own inbox

✅ `19:38:19` GET /api/tickets (admin) returns a tickets field  
✅ `19:38:19` GET /api/tickets/sessions (admin) returns a sessions field  
✅ `19:38:19` Target agent inbox is empty when no assignment exists  

## 11. Ticket validate/revoke negative paths

✅ `19:38:19` POST /api/tickets/validate on unknown ticket returns 401 (generic denial)  
✅ `19:38:20` POST /api/tickets/sessions on unknown ticket returns 400  
✅ `19:38:20` POST /api/tickets/sessions/:id/heartbeat on unknown session returns 404  
✅ `19:38:20` PATCH /api/tickets/sessions/:id on unknown session returns 404  
✅ `19:38:20` DELETE /api/tickets/:id on unknown ticket returns 404  

## 12. A plugin-agent certificate cannot create tunnels

✅ `19:38:20` Source agent obtained a delegated enrollment token  
✅ `19:38:21` Plugin-agent enrolled with the delegated token  
✅ `19:38:21` Plugin-agent certificate carries CN=plugin-agent:rodeo-tickets-source:rodeo-tickets-pa  
✅ `19:38:21` POST /api/tunnels with a plugin-agent certificate returns 403  
✅ `19:38:21` No tunnel was created for the plugin-agent  

## 13. Lifecycle coverage complete

ℹ️ `19:38:21` Tickets lifecycle coverage complete; cleanup handled by EXIT trap  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `30` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `30` |

ℹ️ `19:38:21` Cleaning up test resources...  
