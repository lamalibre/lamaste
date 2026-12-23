# Lamaste E2E: 05 — Admin Journey (Three-VM)

> Started at `2026-12-19 08:40:05 UTC`


## Pre-flight: verify onboarding is complete


## 1. Panel accessible via IP:9292 (mTLS)

✅ `08:40:05` Panel via IP:9292 returns HTTP 200  
✅ `08:40:05` Panel via IP:9292 contains React mount point  
✅ `08:40:05` Panel via IP:9292 contains title tag  

## 2. Panel accessible via panel.DOMAIN (mTLS)

✅ `08:40:06` Panel via panel.test.lamaste.local returns HTTP 200  
✅ `08:40:06` Panel via panel.test.lamaste.local contains React mount point  
✅ `08:40:06` Panel via panel.test.lamaste.local contains title tag  

## 3. Panel without mTLS cert rejected

✅ `08:40:06` Panel without mTLS cert rejected (HTTP 400)  

## 4. Dashboard API returns data

✅ `08:40:06` GET /api/health returns status: ok  
✅ `08:40:07` GET /api/system/stats has cpu field  
✅ `08:40:07` GET /api/system/stats has memory field  
✅ `08:40:07` GET /api/system/stats has disk field  

## 5. Tunnel management via panel

✅ `08:40:07` GET /api/tunnels returns tunnels array  
ℹ️ `08:40:07` Tunnels before create: 0  
✅ `08:40:08` POST /api/tunnels create returned ok: true  
✅ `08:40:08` Created tunnel has an ID  
✅ `08:40:08` Created tunnel is owned by test-agent  
ℹ️ `08:40:08` Created tunnel ID: 99133b03-42f6-416d-9577-b7dac756b5f6  
✅ `08:40:08` New tunnel appears in tunnel list  
✅ `08:40:09` PATCH /api/tunnels/:id disable returned ok: true  
✅ `08:40:09` Tunnel shows as disabled after PATCH  
✅ `08:40:09` PATCH /api/tunnels/:id re-enable returned ok: true  
✅ `08:40:09` Tunnel shows as enabled after re-enable PATCH  
✅ `08:40:11` DELETE /api/tunnels/:id returned ok: true  
✅ `08:40:11` Tunnel no longer appears after DELETE  

## 6. User management via panel

✅ `08:40:11` GET /api/users returns users array  
✅ `08:40:11` Users list contains at least one user (count: 2)  
✅ `08:40:13` POST /api/users create returned ok: true  
✅ `08:40:13` New user appears in users list  
✅ `08:40:13` PUT /api/users/:username update returned ok: true  
✅ `08:40:14` POST /api/users/:username/reset-totp returns otpauth URI  
✅ `08:40:14` TOTP otpauth URI has correct scheme  
✅ `08:40:14` DELETE /api/users/:username returned ok: true  
✅ `08:40:14` User no longer appears after DELETE  

## 7. Service management via panel

✅ `08:40:14` GET /api/services returns services array  
✅ `08:40:14` Service 'nginx' is listed  
✅ `08:40:14` Service 'chisel' is listed  
✅ `08:40:14` Service 'authelia' is listed  
✅ `08:40:14` Service 'lamalibre-lamaste-serverd' is listed  

## 8. Certificate management

✅ `08:40:15` GET /api/certs returns certificate info  
ℹ️ `08:40:15` Certs response keys: certs  

## 9. Cleanup

ℹ️ `08:40:15` All test sections completed. EXIT trap will handle resource cleanup.  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `37` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `37` |

ℹ️ `08:40:15` Cleaning up test resources...  
