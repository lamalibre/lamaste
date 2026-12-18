# Lamaste E2E: 05 — Admin Journey (Three-VM)

> Started at `2026-12-18 22:04:05 UTC`


## Pre-flight: verify onboarding is complete


## 1. Panel accessible via IP:9292 (mTLS)

✅ `22:04:05` Panel via IP:9292 returns HTTP 200  
✅ `22:04:05` Panel via IP:9292 contains React mount point  
✅ `22:04:05` Panel via IP:9292 contains title tag  

## 2. Panel accessible via panel.DOMAIN (mTLS)

✅ `22:04:06` Panel via panel.test.lamaste.local returns HTTP 200  
✅ `22:04:06` Panel via panel.test.lamaste.local contains React mount point  
✅ `22:04:06` Panel via panel.test.lamaste.local contains title tag  

## 3. Panel without mTLS cert rejected

✅ `22:04:06` Panel without mTLS cert rejected (HTTP 400)  

## 4. Dashboard API returns data

✅ `22:04:06` GET /api/health returns status: ok  
✅ `22:04:07` GET /api/system/stats has cpu field  
✅ `22:04:07` GET /api/system/stats has memory field  
✅ `22:04:07` GET /api/system/stats has disk field  

## 5. Tunnel management via panel

✅ `22:04:07` GET /api/tunnels returns tunnels array  
ℹ️ `22:04:07` Tunnels before create: 0  
✅ `22:04:07` POST /api/tunnels create returned ok: true  
✅ `22:04:07` Created tunnel has an ID  
✅ `22:04:07` Created tunnel is owned by test-agent  
ℹ️ `22:04:07` Created tunnel ID: fbbd01cf-675c-44aa-94b9-35c7fd5cc80d  
✅ `22:04:07` New tunnel appears in tunnel list  
✅ `22:04:08` PATCH /api/tunnels/:id disable returned ok: true  
✅ `22:04:08` Tunnel shows as disabled after PATCH  
✅ `22:04:09` PATCH /api/tunnels/:id re-enable returned ok: true  
✅ `22:04:09` Tunnel shows as enabled after re-enable PATCH  
✅ `22:04:10` DELETE /api/tunnels/:id returned ok: true  
✅ `22:04:11` Tunnel no longer appears after DELETE  

## 6. User management via panel

✅ `22:04:11` GET /api/users returns users array  
✅ `22:04:11` Users list contains at least one user (count: 2)  
✅ `22:04:12` POST /api/users create returned ok: true  
✅ `22:04:12` New user appears in users list  
✅ `22:04:13` PUT /api/users/:username update returned ok: true  
✅ `22:04:13` POST /api/users/:username/reset-totp returns otpauth URI  
✅ `22:04:13` TOTP otpauth URI has correct scheme  
✅ `22:04:14` DELETE /api/users/:username returned ok: true  
✅ `22:04:14` User no longer appears after DELETE  

## 7. Service management via panel

✅ `22:04:14` GET /api/services returns services array  
✅ `22:04:14` Service 'nginx' is listed  
✅ `22:04:14` Service 'chisel' is listed  
✅ `22:04:14` Service 'authelia' is listed  
✅ `22:04:14` Service 'lamalibre-lamaste-serverd' is listed  

## 8. Certificate management

✅ `22:04:14` GET /api/certs returns certificate info  
ℹ️ `22:04:14` Certs response keys: certs  

## 9. Cleanup

ℹ️ `22:04:14` All test sections completed. EXIT trap will handle resource cleanup.  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `37` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `37` |

ℹ️ `22:04:14` Cleaning up test resources...  
