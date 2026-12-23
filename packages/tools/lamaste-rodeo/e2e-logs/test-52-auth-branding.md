# Lamaste E2E: 52 — Per-domain branding: two brands, a stock third (Three-VM)

> Started at `2026-12-19 09:29:40 UTC`


## Pre-flight

✅ `09:29:41` Onboarding is complete  
✅ `09:29:41` Agent test-agent is enrolled on the host  
✅ `09:29:41` Base domains: A = test.lamaste.local (primary), B = lamaste-second.local, C = lamaste-third.local  

## Domains B and C active; the image fixtures

✅ `09:29:42` Domain lamaste-second.local added (201)  
✅ `09:29:42` …pending until activated  
✅ `09:29:42` DNS of lamaste-second.local: auth.lamaste-second.local resolves to the relay  
✅ `09:29:42` …the one required record is auth.lamaste-second.local  
✅ `09:29:43` lamaste-second.local is active  
✅ `09:29:44` Domain lamaste-third.local added (201)  
✅ `09:29:44` …pending until activated  
✅ `09:29:44` DNS of lamaste-third.local: auth.lamaste-third.local resolves to the relay  
✅ `09:29:44` …the one required record is auth.lamaste-third.local  
✅ `09:29:46` lamaste-third.local is active  
✅ `09:29:47` Four image fixtures written on the host VM, each with a digest  
✅ `09:29:47` …all four distinct  
✅ `09:29:47` Authelia's asset directory holds the placeholder logo (/etc/authelia/assets/logo.png)  
✅ `09:29:47` nginx's mime.types names a type for .ico (image/x-icon)  

## Brand A (dark, logo, ICO favicon) and brand B (light, logo, PNG favicon); C stays stock

✅ `09:29:49` PUT /api/domains/test.lamaste.local/branding: Brand A, dark, #1d4ed8, support contact  
✅ `09:29:49` …created at revision 1, dark, no warning  
✅ `09:29:50` PUT …/branding/logo: logo A (base64 in JSON)  
✅ `09:29:50` …revision 2, a 48×48 PNG, no warning  
✅ `09:29:50` …the answer's digest is the fixture's  
✅ `09:29:51` PUT …/branding/favicon: favicon A, an ICO — revision 3, its digest, no warning  
✅ `09:29:53` PUT /api/domains/lamaste-second.local/branding: Brand B, light, #b91c1c, nothing else  
✅ `09:29:54` Logo B set — revision 2, the fixture's digest  
✅ `09:29:55` Favicon B set, a PNG — revision 3, the fixture's digest  
✅ `09:29:55` lamaste-third.local has no brand  
✅ `09:29:55` Both brands are rendered at their revision (renderedCurrent)  

## The sign-in pages: theme, logo switch, stylesheet — C is the stock page

✅ `09:29:56` auth.test.lamaste.local/: 200  
✅ `09:29:56` …data-theme="dark" (A's theme)  
✅ `09:29:56` …data-logooverride="true" (A serves a logo)  
✅ `09:29:56` …links /brand.css  
✅ `09:29:56` …Authelia's Content-Security-Policy is sent, style-src 'self' as Authelia writes it  
✅ `09:29:56` …no light theme left anywhere in the page  
✅ `09:29:56` auth.lamaste-second.local/: data-theme="light" (B's theme)  
✅ `09:29:56` …data-logooverride="true" (B serves a logo)  
✅ `09:29:56` …links /brand.css  
✅ `09:29:56` auth.lamaste-third.local/: 200  
✅ `09:29:56` …data-theme="light" (the stock theme)  
✅ `09:29:56` …data-logooverride="false" (the placeholder is never shown)  
✅ `09:29:56` …links /brand.css: the stock stylesheet (4.14: the change-password link)  
✅ `09:29:56` …the same CSP as a branded domain's  

## /brand.css: the accent, the hidden footer, the asset headers

✅ `09:29:56` auth.test.lamaste.local/brand.css: 200  
✅ `09:29:56` …text/css (by the extension)  
✅ `09:29:56` …X-Content-Type-Options: nosniff  
✅ `09:29:56` …Cache-Control: public, max-age=0, must-revalidate  
✅ `09:29:56` …--primary is A's accent  
✅ `09:29:56` …the "Powered by" footer link is hidden  
✅ `09:29:56` auth.lamaste-second.local/brand.css: --primary is B's accent  
✅ `09:29:56` auth.lamaste-third.local/brand.css: 200, the stock stylesheet (no brand)  
✅ `09:29:56` …no brand colours, the change-password link's rules alone  

## The logos and favicons: the fixtures' bytes; C gets Authelia's

✅ `09:29:57` auth.test.lamaste.local/static/media/logo.png: logo A's bytes, image/png  
✅ `09:29:57` auth.lamaste-second.local/static/media/logo.png: logo B's bytes  
✅ `09:29:57` auth.lamaste-third.local/static/media/logo.png: Authelia's placeholder (the asset directory's logo.png)  
✅ `09:29:57` auth.test.lamaste.local/favicon.ico: favicon A's bytes, image/x-icon  
✅ `09:29:57` auth.lamaste-second.local/favicon.ico: favicon B's PNG bytes under the .ico name, image/x-icon by the extension  
✅ `09:29:57` auth.lamaste-third.local/favicon.ico: 200, Authelia's own  
✅ `09:29:57` …not favicon A  
✅ `09:29:57` …not favicon B  

## The locale files: the brand name in place of {{authelia}}, in English and Turkish

✅ `09:29:57` auth.test.lamaste.local/locales/en/portal.json: "Login - {{authelia}}" → "Login - Brand A"  
✅ `09:29:57` …"Powered by {{authelia}}" → "Powered by Brand A"  
✅ `09:29:57` …no {{authelia}} left in any value  
✅ `09:29:58` auth.test.lamaste.local/locales/tr/portal.json: the Turkish title carries Brand A (Giriş - Brand A)  
✅ `09:29:58` …and no placeholder  
✅ `09:29:58` auth.lamaste-second.local/locales/en/portal.json says Brand B  
✅ `09:29:58` auth.lamaste-third.local/locales/en/portal.json is Authelia's own: the title still interpolates {{authelia}}  
✅ `09:29:58` …no brand of another domain  
✅ `09:29:58` auth.test.lamaste.local/locales/en/settings.json carries Brand A too  

## The invitation page: A's branded, C's the stock page, the same script

✅ `09:29:58` auth.test.lamaste.local/invite/x: 200  
✅ `09:29:58` …titled Brand A — Accept Invitation  
✅ `09:29:58` …the brand's name in the header  
✅ `09:29:58` …and its tagline  
✅ `09:29:58` …the logo from the same origin  
✅ `09:29:58` …its colours from /brand.css (the inline style is one text for every brand: one CSP hash a release)  
✅ `09:29:58` …which carries the accent  
✅ `09:29:58` auth.lamaste-third.local/invite/x: 200  
✅ `09:29:58` …the stock page  
✅ `09:29:58` …no brand header  
✅ `09:29:58` Both pages carry a script of the same length  
✅ `09:29:59` …byte for byte the same script (the API calls, and the CSP hash, are one)  

## A member of A; a tunnel on each domain (B and C authenticated, A restricted)

✅ `09:30:00` User e2e52-a created, member of test.lamaste.local  
✅ `09:30:00` e2e52-a has a directory id  
✅ `09:30:02` Tunnel e2e52b.lamaste-second.local (authenticated), carried by test-agent  
✅ `09:30:05` Tunnel e2e52a.test.lamaste.local (restricted), carried by test-agent  
✅ `09:30:07` Tunnel e2e52c.lamaste-third.local (authenticated), carried by test-agent  
✅ `09:30:09` e2e52-a signed in at auth.lamaste-second.local (password, TOTP)  
✅ `09:30:33` e2e52-a signed in at auth.test.lamaste.local (password, TOTP)  
✅ `09:31:03` e2e52-a signed in at auth.lamaste-third.local (password, TOTP)  

## The domain refusal on B's tunnel carries brand B

✅ `09:31:03` e2e52-a (a member of A) on B's tunnel: 403  
✅ `09:31:03` …the domain refusal page  
✅ `09:31:03` …naming lamaste-second.local  
✅ `09:31:03` …never a redirect to a sign-in page (no login loop)  
✅ `09:31:03` …titled with Brand B  
✅ `09:31:03` …Brand B in the header  
✅ `09:31:03` …the logo from B's sign-in host  
✅ `09:31:03` …B's accent  
✅ `09:31:03` …no Help link (B names no support URL)  
✅ `09:31:03` …nothing of brand A  

## The access-request page on A's restricted tunnel carries brand A and its support contact

✅ `09:31:03` e2e52-a on A's restricted tunnel without a grant: 403  
✅ `09:31:03` …the access-request page  
✅ `09:31:03` …not the domain refusal  
✅ `09:31:03` …never a redirect to a sign-in page  
✅ `09:31:03` …titled with Brand A  
✅ `09:31:03` …Brand A in the header  
✅ `09:31:03` …its tagline  
✅ `09:31:03` …the logo from A's sign-in host  
✅ `09:31:03` …A's accent  
✅ `09:31:03` …the brand's support e-mail as the contact  
✅ `09:31:03` …and its support URL as the Help link  

## On C's tunnel the refusal is the stock page

✅ `09:31:03` e2e52-a on C's tunnel: 403  
✅ `09:31:03` …the domain refusal page  
✅ `09:31:03` …naming lamaste-third.local  
✅ `09:31:03` …never a redirect to a sign-in page (no login loop)  
✅ `09:31:03` …titled without a brand  
✅ `09:31:03` …no brand header  
✅ `09:31:03` …the pages' own accent  

## A's theme changed to oled: the page and its vhost follow

✅ `09:31:05` PUT …/branding with theme oled: revision 4, no warning  
✅ `09:31:05` auth.test.lamaste.local/ says data-theme="oled"  
✅ `09:31:05` The installed auth vhost of test.lamaste.local rewrites the theme to oled  
✅ `09:31:05` …and keeps the logo switch on  
✅ `09:31:05` nginx -t passes  

## A's logo removed: the logo switch off, the placeholder back

✅ `09:31:07` DELETE …/branding/logo: removed, revision 5, no warning  
✅ `09:31:10` auth.test.lamaste.local/ says data-logooverride="false"  
✅ `09:31:10` auth.test.lamaste.local/static/media/logo.png is Authelia's placeholder again  
✅ `09:31:10` …the stylesheet stays (the brand does)  

## B's brand removed: the stock page, its rendering gone

✅ `09:31:11` DELETE /api/domains/lamaste-second.local/branding: removed, no warning  
✅ `09:31:11` GET says lamaste-second.local has no brand  
✅ `09:31:11` auth.lamaste-second.local/ is the stock page: data-logooverride="false", the stock stylesheet  
✅ `09:31:11` …data-theme="light"  
✅ `09:31:11` auth.lamaste-second.local/brand.css: the stock stylesheet, no brand colours  
✅ `09:31:12` auth.lamaste-second.local/static/media/logo.png: the placeholder  
✅ `09:31:12` /var/www/lamaste/auth/lamaste-second.local is gone  
✅ `09:31:12` No rendering of lamaste-second.local is left under .renders/  
✅ `09:31:12` Exactly one rendering of test.lamaste.local serves (the previous ones removed)  

## The audit names fields and digests, never the name or the bytes

✅ `09:31:12` Five domain.branding.updated entries for test.lamaste.local: fields, logo, favicon, fields, logo removed  
✅ `09:31:12` …the field entries name the fields (name, theme, accent, …)  
✅ `09:31:12` …the logo entry carries its digest  
✅ `09:31:12` …and the removal is one entry  
✅ `09:31:12` …revisions 1 to 5  
✅ `09:31:12` …no entry carries the brand's name  
✅ `09:31:12` …nor the logo's bytes  
✅ `09:31:12` One domain.branding.removed entry for lamaste-second.local  

---

## Results

| Metric | Count |
|--------|-------|
| **Passed** | `142` |
| **Failed** | `0` |
| **Skipped** | `0` |
| **Total** | `142` |

ℹ️ `09:31:12` Cleaning up test resources...  
