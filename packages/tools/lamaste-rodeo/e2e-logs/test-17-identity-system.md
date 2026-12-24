# Lamaste E2E: 17 — Identity System (Three-VM)

> Started at `2026-12-24 19:36:24 UTC`


## Pre-flight: verify onboarding is complete


## 1. Identity API — list users (admin cert)

✅ `19:36:25` GET /api/identity/users returns users array  
✅ `19:36:25` Identity users list contains at least one user (count: 2)  
ℹ️ `19:36:25` First user in list: admin  

## 2. Identity API — single user lookup (admin cert)

✅ `19:36:25` GET /api/identity/users/:username returns correct user  
✅ `19:36:25` Single user has displayname field  
✅ `19:36:25` Single user has groups field  
✅ `19:36:25` GET /api/identity/users/:username returns 404 for non-existent user  

## 3. Identity API — list groups (admin cert)

✅ `19:36:25` GET /api/identity/groups returns groups array  
✅ `19:36:25` Identity groups list contains at least one group (count: 1)  

## 4. Identity API — /self returns 400 on mTLS vhost

✅ `19:36:25` GET /api/identity/self returns 400 on mTLS vhost (no Remote-* headers)  

## 5. nginx header stripping — forged Remote-User rejected

✅ `19:36:25` Forged Remote-User header stripped by nginx (still returns 400)  
✅ `19:36:25` Response confirms identity headers not present despite forged header  

## 6. Capability gating — agent without identity:query gets 403

✅ `19:36:27` Agent cert creation returned ok: true  
✅ `19:36:27` Agent cert has a p12 password  
ℹ️ `19:36:27` Created agent cert: identity-agent (capabilities: [tunnels:read])  
✅ `19:36:27` Extracted PEM cert and key from .p12  
✅ `19:36:27` Agent without identity:query rejected with 403 on /identity/users  
✅ `19:36:27` Agent without identity:query rejected with 403 on /identity/groups  

## 7. Capability gating — grant identity:query, verify access

✅ `19:36:27` Capability update to add identity:query returned ok: true  
ℹ️ `19:36:27` Updated agent capabilities: [tunnels:read, identity:query]  
✅ `19:36:27` Agent with identity:query can access /identity/users  
✅ `19:36:27` Agent with identity:query can access /identity/groups  
✅ `19:36:27` Agent sees the same number of users as admin (count: 2)  

## 8. Password hash exclusion verification

✅ `19:36:28` No user in /identity/users response contains a password field  
✅ `19:36:28` No password hash patterns found in raw /identity/users response  
✅ `19:36:28` Single user endpoint does not contain password field  

## 9. Cleanup

ℹ️ `19:36:28` All test sections completed. EXIT trap will handle resource cleanup.  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `23` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `23` |

ℹ️ `19:36:28` Cleaning up test resources...  
