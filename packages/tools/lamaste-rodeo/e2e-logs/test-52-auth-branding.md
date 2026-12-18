# Lamaste E2E: 52 — Per-domain branding: two brands, a stock third (Three-VM)

> Started at `2026-12-18 22:52:50 UTC`


## Pre-flight

✅ `22:52:50` Onboarding is complete  
✅ `22:52:50` Agent test-agent is enrolled on the host  
✅ `22:52:50` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domains B and C active; the image fixtures

✅ `22:52:51` Domain lamaste-second.local added (201)  
✅ `22:52:51` …pending until activated  
✅ `22:52:51` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `22:52:51` …the one required record is auth.lamaste-second.local  
✅ `22:52:52` lamaste-second.local is active  
✅ `22:52:53` Domain lamaste-third.local added (201)  
✅ `22:52:53` …pending until activated  
✅ `22:52:53` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `22:52:53` …the one required record is auth.lamaste-third.local  
✅ `22:52:54` lamaste-third.local is active  
✅ `22:52:55` Four image fixtures written on the host VM, each with a digest  
✅ `22:52:55` …all four distinct  
✅ `22:52:55` Authelia's asset directory holds the placeholder logo (/etc/authelia/assets/logo.png)  
✅ `22:52:55` nginx's mime.types names a type for .ico (image/x-icon)  

## Brand A (dark, logo, ICO favicon) and brand B (light, logo, PNG favicon); C stays stock

✅ `22:52:56` PUT /api/domains/test.lamaste.local/branding: Brand A, dark, #1d4ed8, support contact  
✅ `22:52:56` …created at revision 1, dark, no warning  
✅ `22:52:57` PUT …/branding/logo: logo A (base64 in JSON)  
✅ `22:52:57` …revision 2, a 48×48 PNG, no warning  
✅ `22:52:57` …the answer's digest is the fixture's  
✅ `22:52:58` PUT …/branding/favicon: favicon A, an ICO — revision 3, its digest, no warning  
✅ `22:52:58` PUT /api/domains/lamaste-second.local/branding: Brand B, light, #b91c1c, nothing else  
✅ `22:52:59` Logo B set — revision 2, the fixture's digest  
✅ `22:53:00` Favicon B set, a PNG — revision 3, the fixture's digest  
✅ `22:53:00` lamaste-third.local has no brand  
✅ `22:53:00` Both brands are rendered at their revision (renderedCurrent)  

## The sign-in pages: theme, logo switch, stylesheet — C is the stock page

✅ `22:53:00` auth.test.lamaste.local/: 200  
✅ `22:53:00` …data-theme="dark" (A's theme)  
✅ `22:53:00` …data-logooverride="true" (A serves a logo)  
✅ `22:53:00` …links /brand.css  
✅ `22:53:00` …Authelia's Content-Security-Policy is sent, style-src 'self' as Authelia writes it  
✅ `22:53:00` …no light theme left anywhere in the page  
✅ `22:53:00` auth.lamaste-second.local/: data-theme="light" (B's theme)  
✅ `22:53:00` …data-logooverride="true" (B serves a logo)  
✅ `22:53:00` …links /brand.css  
✅ `22:53:00` auth.lamaste-third.local/: 200  
✅ `22:53:00` …data-theme="light" (the stock theme)  
✅ `22:53:00` …data-logooverride="false" (the placeholder is never shown)  
✅ `22:53:00` …links /brand.css: the stock stylesheet (4.14: the change-password link)  
✅ `22:53:00` …the same CSP as a branded domain's  

## /brand.css: the accent, the hidden footer, the asset headers

✅ `22:53:00` auth.test.lamaste.local/brand.css: 200  
✅ `22:53:00` …text/css (by the extension)  
✅ `22:53:00` …X-Content-Type-Options: nosniff  
✅ `22:53:00` …Cache-Control: public, max-age=0, must-revalidate  
✅ `22:53:00` …--primary is A's accent  
✅ `22:53:00` …the "Powered by" footer link is hidden  
✅ `22:53:00` auth.lamaste-second.local/brand.css: --primary is B's accent  
✅ `22:53:01` auth.lamaste-third.local/brand.css: 200, the stock stylesheet (no brand)  
✅ `22:53:01` …no brand colours, the change-password link's rules alone  

## The logos and favicons: the fixtures' bytes; C gets Authelia's

✅ `22:53:01` auth.test.lamaste.local/static/media/logo.png: logo A's bytes, image/png  
✅ `22:53:01` auth.lamaste-second.local/static/media/logo.png: logo B's bytes  
✅ `22:53:01` auth.lamaste-third.local/static/media/logo.png: Authelia's placeholder (the asset directory's logo.png)  
✅ `22:53:01` auth.test.lamaste.local/favicon.ico: favicon A's bytes, image/x-icon  
✅ `22:53:01` auth.lamaste-second.local/favicon.ico: favicon B's PNG bytes under the .ico name, image/x-icon by the extension  
✅ `22:53:01` auth.lamaste-third.local/favicon.ico: 200, Authelia's own  
✅ `22:53:01` …not favicon A  
✅ `22:53:01` …not favicon B  

## The locale files: the brand name in place of {{authelia}}, in English and Turkish

✅ `22:53:01` auth.test.lamaste.local/locales/en/portal.json: "Login - {{authelia}}" → "Login - Brand A"  
✅ `22:53:01` …"Powered by {{authelia}}" → "Powered by Brand A"  
✅ `22:53:01` …no {{authelia}} left in any value  
✅ `22:53:02` auth.test.lamaste.local/locales/tr/portal.json: the Turkish title carries Brand A (Giriş - Brand A)  
✅ `22:53:02` …and no placeholder  
✅ `22:53:02` auth.lamaste-second.local/locales/en/portal.json says Brand B  
✅ `22:53:02` auth.lamaste-third.local/locales/en/portal.json is Authelia's own: the title still interpolates {{authelia}}  
✅ `22:53:02` …no brand of another domain  
✅ `22:53:02` auth.test.lamaste.local/locales/en/settings.json carries Brand A too  

## The invitation page: A's branded, C's the stock page, the same script

✅ `22:53:02` auth.test.lamaste.local/invite/x: 200  
✅ `22:53:02` …titled Brand A — Accept Invitation  
✅ `22:53:02` …the brand's name in the header  
✅ `22:53:02` …and its tagline  
✅ `22:53:02` …the logo from the same origin  
✅ `22:53:02` …its colours from /brand.css (the inline style is one text for every brand: one CSP hash a release)  
✅ `22:53:02` …which carries the accent  
✅ `22:53:02` auth.lamaste-third.local/invite/x: 200  
✅ `22:53:02` …the stock page  
✅ `22:53:02` …no brand header  
✅ `22:53:02` Both pages carry a script of the same length  
✅ `22:53:02` …byte for byte the same script (the API calls, and the CSP hash, are one)  

## A member of A; a tunnel on each domain (B and C authenticated, A restricted)

✅ `22:53:04` User e2e52-a created, member of test.lamaste.local  
✅ `22:53:04` e2e52-a has a directory id  
✅ `22:53:05` Tunnel e2e52b.lamaste-second.local (authenticated), carried by test-agent  
✅ `22:53:07` Tunnel e2e52a.test.lamaste.local (restricted), carried by test-agent  
✅ `22:53:09` Tunnel e2e52c.lamaste-third.local (authenticated), carried by test-agent  
✅ `22:53:11` e2e52-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `22:53:33` e2e52-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `22:54:03` e2e52-a signed in at auth.lamaste-third.local (password, TOTP)  

## The domain refusal on B's tunnel carries brand B

✅ `22:54:03` e2e52-a (a member of A) on B's tunnel: 403  
✅ `22:54:03` …the domain refusal page  
✅ `22:54:03` …naming lamaste-second.local  
✅ `22:54:03` …never a redirect to a sign-in page (no login loop)  
✅ `22:54:03` …titled with Brand B  
✅ `22:54:03` …Brand B in the header  
✅ `22:54:03` …the logo from B's sign-in host  
✅ `22:54:03` …B's accent  
✅ `22:54:03` …no Help link (B names no support URL)  
✅ `22:54:03` …nothing of brand A  

## The access-request page on A's restricted tunnel carries brand A and its support contact

✅ `22:54:03` e2e52-a on A's restricted tunnel without a grant: 403  
✅ `22:54:03` …the access-request page  
✅ `22:54:03` …not the domain refusal  
✅ `22:54:03` …never a redirect to a sign-in page  
✅ `22:54:03` …titled with Brand A  
✅ `22:54:03` …Brand A in the header  
✅ `22:54:03` …its tagline  
✅ `22:54:03` …the logo from A's sign-in host  
✅ `22:54:03` …A's accent  
✅ `22:54:03` …the brand's support e-mail as the contact  
✅ `22:54:03` …and its support URL as the Help link  

## On C's tunnel the refusal is the stock page

✅ `22:54:04` e2e52-a on C's tunnel: 403  
✅ `22:54:04` …the domain refusal page  
✅ `22:54:04` …naming lamaste-third.local  
✅ `22:54:04` …never a redirect to a sign-in page (no login loop)  
✅ `22:54:04` …titled without a brand  
✅ `22:54:04` …no brand header  
✅ `22:54:04` …the pages' own accent  

## A's theme changed to oled: the page and its vhost follow

✅ `22:54:05` PUT …/branding with theme oled: revision 4, no warning  
✅ `22:54:05` auth.test.lamaste.local/ says data-theme="oled"  
✅ `22:54:05` The installed auth vhost of test.lamaste.local rewrites the theme to oled  
✅ `22:54:05` …and keeps the logo switch on  
✅ `22:54:05` nginx -t passes  

## A's logo removed: the logo switch off, the placeholder back

✅ `22:54:06` DELETE …/branding/logo: removed, revision 5, no warning  
✅ `22:54:06` auth.test.lamaste.local/ says data-logooverride="false"  
✅ `22:54:06` auth.test.lamaste.local/static/media/logo.png is Authelia's placeholder again  
✅ `22:54:06` …the stylesheet stays (the brand does)  

## B's brand removed: the stock page, its rendering gone

✅ `22:54:06` DELETE /api/domains/lamaste-second.local/branding: removed, no warning  
✅ `22:54:07` GET says lamaste-second.local has no brand  
✅ `22:54:07` auth.lamaste-second.local/ is the stock page: data-logooverride="false", the stock stylesheet  
✅ `22:54:07` …data-theme="light"  
✅ `22:54:07` auth.lamaste-second.local/brand.css: the stock stylesheet, no brand colours  
✅ `22:54:07` auth.lamaste-second.local/static/media/logo.png: the placeholder  
✅ `22:54:07` /var/www/lamaste/auth/lamaste-second.local is gone  
✅ `22:54:07` No rendering of lamaste-second.local is left under .renders/  
✅ `22:54:07` Exactly one rendering of test.lamaste.local serves (the previous ones removed)  

## The audit names fields and digests, never the name or the bytes

✅ `22:54:07` Five domain.branding.updated entries for test.lamaste.local: fields, logo, favicon, fields, logo removed  
✅ `22:54:07` …the field entries name the fields (name, theme, accent, …)  
✅ `22:54:07` …the logo entry carries its digest  
✅ `22:54:07` …and the removal is one entry  
✅ `22:54:07` …revisions 1 to 5  
✅ `22:54:07` …no entry carries the brand's name  
✅ `22:54:07` …nor the logo's bytes  
✅ `22:54:08` One domain.branding.removed entry for lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `142` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `142` |

ℹ️ `22:54:08` Cleaning up test resources...  
