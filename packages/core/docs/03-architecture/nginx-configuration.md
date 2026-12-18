# nginx Configuration Architecture

> nginx is the only public-facing service in Lamaste. It handles TLS termination, mTLS enforcement, reverse proxying, forward authentication, and WebSocket upgrades for all traffic.

## In Plain English

Every request to Lamaste passes through nginx first. For the admin panel, nginx checks that your browser has a valid client certificate before letting the request through. For tunneled apps, nginx asks Authelia to verify the user's identity. For tunnel connections from your machine, nginx upgrades the connection to a WebSocket and forwards it to the Chisel tunnel server.

nginx is the gatekeeper. The services behind it (Panel Server, Authelia, Chisel) all bind to `127.0.0.1` and are invisible from the internet. nginx is what makes them accessible — securely and selectively.

## Overview

```
Internet
  │
  ├── :80 (every hostname)
  │   └── lamalibre-lamaste-http-redirect (default_server)
  │       └── 301 → https://$host$request_uri
  │
  ├── :443 (a hostname no site serves)
  │   └── lamalibre-lamaste-https-default (default_server)
  │       └── TLS handshake refused (ssl_reject_handshake)
  │
  ├── :9292 (IP-based, always available)
  │   └── lamalibre-lamaste-panel-ip
  │       ├── Self-signed TLS cert
  │       ├── mTLS client cert required
  │       └── Proxy → 127.0.0.1:3100 (Panel Server)
  │
  └── :443 (domain-based, after onboarding)
      │
      ├── panel.<domain>
      │   └── lamalibre-lamaste-panel-domain
      │       ├── Let's Encrypt TLS cert
      │       ├── mTLS client cert required
      │       └── Proxy → 127.0.0.1:3100 (Panel Server)
      │
      ├── auth.<domain>
      │   └── lamalibre-lamaste-auth
      │       ├── Let's Encrypt TLS cert
      │       └── Proxy → 127.0.0.1:9091 (Authelia)
      │
      ├── tunnel.<domain>
      │   └── lamalibre-lamaste-tunnel
      │       ├── Let's Encrypt TLS cert
      │       ├── WebSocket upgrade
      │       └── Proxy → 127.0.0.1:9090 (Chisel Server)
      │
      └── <app>.<domain>
          └── lamalibre-lamaste-app-<name>
              ├── Let's Encrypt TLS cert
              ├── Gatekeeper/Authelia auth (unless the tunnel is public)
              ├── client_max_body_size (per tunnel)
              ├── Proxy headers per location; X-SSL-Client-* cleared
              ├── WebSocket upgrade
              └── Proxy → 127.0.0.1:<port> (Chisel → carrying agent)
```

## Vhost Types

Lamaste manages nine categories of nginx vhosts. Each is generated programmatically by the Panel Server's `nginx.js` library or the installer's `nginx.js` task. Every server block among them carries `access_log /var/log/nginx/access.log lamaste_noquery;` at server level — left out of the examples below ([Access logging and queries](#access-logging-and-queries)).

### 1. IP Panel Vhost (`lamalibre-lamaste-panel-ip`)

Created by the installer. The fallback admin access path that always works.

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 9292 ssl;
    server_name _;

    ssl_certificate /etc/lamalibre/lamaste/pki/self-signed.pem;
    ssl_certificate_key /etc/lamalibre/lamaste/pki/self-signed-key.pem;

    include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Certificate help page for visitors without client cert
    error_page 495 496 /cert-help.html;
    location = /cert-help.html {
        root /opt/lamalibre/lamaste/lamaste-server-ui;
        internal;
    }

    # Proxy to lamalibre-lamaste-serverd
    location / {
        proxy_pass http://127.0.0.1:3100;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # A relay assertion comes only from Gatekeeper, on a plugin's user surface
        proxy_set_header X-Lamalibre-Relay-Assertion "";
    }

    # Site file uploads — the one panel route that takes large bodies
    location ~ ^/api/sites/[^/]+/files$ {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }
        client_max_body_size 64m;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # The headers of /api below, without the WebSocket upgrade
    }

    # API paths with WebSocket upgrade support
    location /api {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # A relay assertion comes only from Gatekeeper, on a plugin's user surface
        proxy_set_header X-Lamalibre-Relay-Assertion "";

        # WebSocket: only upgrade when client requests it
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
```

Key characteristics:

- Listens on port 9292, separate from standard HTTPS port 443
- Uses a self-signed TLS certificate (browser will warn, this is expected)
- Includes the mTLS snippet for client certificate enforcement
- Error pages 495 (no cert) and 496 (bad cert) serve a static help page with import instructions
- Two `location` blocks: `/` for standard HTTP proxy, `/api` for WebSocket-capable proxy — and between them the site upload location (below)
- Request bodies: nginx's 1 MiB default everywhere but `~ ^/api/sites/[^/]+/files$`, the static site upload route (`POST /api/sites/:id/files`), which takes up to 64 MiB a request (`SITE_UPLOAD_MAX_REQUEST_MIB` in `@lamalibre/lamaste`). A regex location wins over the `/api` prefix, so the upload route alone gets the larger limit; it repeats `/api`'s certificate check and headers. A larger request is refused with 413 before the panel sees it — see [Why a body limit at one location only?](#why-a-body-limit-at-one-location-only)
- Every location that proxies to the panel clears a client's `X-Lamalibre-Relay-Assertion` (`proxy_set_header X-Lamalibre-Relay-Assertion "";`): only Gatekeeper's, on a plugin's user surface, may reach the panel. The panel cannot write this vhost; `create-lamaste`'s redeploy refreshes it when its text differs (from 4.5)

### 2. Domain Panel Vhost (`lamalibre-lamaste-panel-domain`)

Created during onboarding provisioning. Domain-based panel access with proper TLS.

```nginx
server {
    listen 443 ssl;
    server_name panel.example.com;

    ssl_certificate /etc/letsencrypt/live/panel.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/panel.example.com/privkey.pem;

    # mTLS — same as IP-based access
    include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    location / {
        proxy_pass http://127.0.0.1:3100;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Site file uploads — the one panel route that takes large bodies
    location ~ ^/api/sites/[^/]+/files$ {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }
        client_max_body_size 64m;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # The headers of /api below, without the WebSocket upgrade
    }

    # API paths with WebSocket upgrade support
    location /api {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket: only upgrade when client requests it
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
```

Identical to the IP vhost except:

- Listens on port 443 (standard HTTPS)
- Uses Let's Encrypt certificate (no browser warning)
- `server_name` is `panel.<domain>`
- Requires the `map $http_upgrade $connection_upgrade` block from the IP vhost (or a shared config) to be present

Both carry the same site upload location with the same 64 MiB request limit; the panel rewrites this vhost at startup when its text differs, and `create-lamaste`'s redeploy refreshes the IP vhost, so an upgraded relay gets the location without re-onboarding.

### 3. Auth Vhost (`lamalibre-lamaste-auth-<domain>`)

Created during onboarding provisioning (the primary's) and at a domain's activation (every other). Serves the Authelia authentication portal, the invitation page, and — since 4.8 — the domain's brand on it. The example is a branded domain's (theme `dark`, a logo set); what an unbranded domain's differs in follows.

```nginx
server {
    listen 443 ssl;
    server_name auth.example.com;

    ssl_certificate /etc/letsencrypt/live/auth.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/auth.example.com/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # Invitation page — the domain's own when it has a brand, else the stock
    # page; `= /invite` too, since a link carries its token in the fragment.
    # Core's page headers (INVITE_PAGE_HEADERS) on each location.
    location = /invite {
        root /var/www/lamaste/auth/example.com;
        try_files /invite/index.html @invite;
        add_header Content-Security-Policy "default-src 'none'; script-src 'sha256-…'; …" always;
        add_header X-Frame-Options "DENY" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Referrer-Policy "same-origin" always;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
    }
    location /invite/ { … the same … }
    location @invite {
        root /var/www/lamaste/invite;
        try_files /index.html =404;
        # the same headers
    }

    # The inviter's page of delegated invitations, the same way, with
    # INVITATIONS_PAGE_HEADERS and /var/www/lamaste/invitations as the fallback
    location /invitations/ { … }
    location @invitations { … }

    # Invitation API — proxied to panel server (no mTLS). A literal Host and
    # no X-Forwarded-Host: the panel answers a delegated token only for its
    # own domain's portal
    location /api/invite/ {
        proxy_pass http://127.0.0.1:3100/api/invite/;
        proxy_set_header Host auth.example.com;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Lamalibre-Relay-Assertion "";
    }

    # The inviter's API: Gatekeeper vouches for the user to the panel
    location = /internal/lamaste/delegated-invitations-authz {
        internal;
        auth_request off;
        proxy_pass http://127.0.0.1:9294/authz/delegated-invitations/example.com;
        proxy_pass_request_body off;
        # X-Original-URL, X-Original-Method, Host auth.example.com, the cookie
    }
    location ^~ /api/delegated-invitations/ {
        auth_request /internal/lamaste/delegated-invitations-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;
        # Cookie, Authorization, Remote-*, X-SSL-Client-*, X-Forwarded-Host cleared
        proxy_set_header Host auth.example.com;
        proxy_pass http://127.0.0.1:3100;   # no URI: the raw target the assertion is bound to
        client_max_body_size 16k;
        error_page 401 = /internal/lamaste/delegated-invitations-401;   # JSON
        error_page 403 = /internal/lamaste/delegated-invitations-403;   # JSON
    }

    # Brand overrides: the domain's file when it has one, else Authelia's own
    location = /favicon.ico {
        root /var/www/lamaste/auth/example.com;
        try_files $uri @authelia;
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }
    location = /static/media/logo.png {
        root /var/www/lamaste/auth/example.com;
        try_files $uri @authelia;
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }
    location /locales/ {
        root /var/www/lamaste/auth/example.com;
        try_files $uri @authelia;
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }
    location = /brand.css {
        root /var/www/lamaste/auth/example.com;
        try_files $uri =404;
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }

    # Authelia's own answer for an override the domain lacks
    location @authelia {
        proxy_pass http://127.0.0.1:9091;
        proxy_set_header Host auth.example.com;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host auth.example.com;
        proxy_set_header X-Forwarded-Proto https;
    }

    # Default — proxy to Authelia
    location / {
        proxy_pass http://127.0.0.1:9091;
        proxy_set_header Host auth.example.com;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host auth.example.com;
        proxy_set_header X-Forwarded-Proto https;

        # The index HTML, as Authelia renders it for every domain, made this domain's
        proxy_set_header Accept-Encoding "";
        sub_filter_once off;
        sub_filter 'data-theme="light"' 'data-theme="dark"';
        sub_filter 'data-logooverride="true"' 'data-logooverride="true"';
        sub_filter '</head>' '<link rel="stylesheet" href="/brand.css"></head>';
    }
}
```

No mTLS requirement — end users access this to authenticate. Protected by Authelia's own login form and TOTP. The auth vhost also serves the invitation page (static HTML at `/invite`; a link carries its token in the fragment, `/invite#<token>`, so no log keeps it, and a 4.8 link's `/invite/<token>` opens the same page) and proxies invitation API requests (`/api/invite/`) to the panel server, allowing invited users to set up their accounts without needing mTLS credentials. The page is the domain's own when it has a brand — `invite/index.html` of its rendering, served through the same link as the overrides below (`try_files` with a fixed path resolves it against the location's `root`) — and otherwise the stock page from `/var/www/lamaste/invite/` (the `@invite` fallback), which the panel writes from `@lamalibre/lamaste/server`'s `renderInvitePage(null)` at provisioning and at every start once onboarding is complete, compared first so an identical file is left alone — a change to the page reaches a relay at its update. Every location of both pages sends core's headers: a CSP by hash — their inline script and style are the same for every brand (a brand's colours are in `/brand.css`), so one pair of hashes per release holds —, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: same-origin` (`no-referrer` would make a same-origin `fetch` POST send `Origin: null`), `Cache-Control: no-store` and `nosniff`. Delegated invitations add the inviter's page (`/invitations/`, the same way) and its API (`/api/delegated-invitations/`): Gatekeeper authenticates the session for that URL and signs a relay assertion, nothing of the browser's credentials reaches the panel, and the body limit is 16 KiB ([Invitations API](../04-api-reference/invitations.md#the-inviters-api)). They live here, not on the plugin's site, because the plugin's code must not be able to script them. A portal vhost from before 4.9 is rewritten at start. The primary domain's portal besides serves `/api/user-access/authorize` (the desktop's user login) with its rate-limit zone; a second domain's does not (see [Vhosts on several domains](#vhosts-on-several-domains)).

**Why the brand lives in nginx.** One Authelia serves every domain's `auth.<domain>`, and Authelia 4.39 can brand only one instance: one `server.asset_path`, from which it serves a file in place of its own for exactly three routes — `/favicon.ico`, `/static/media/logo.png`, `/locales/<lang>/<namespace>.json` — never reading the `Host` header; one `theme`; and `data-logooverride` on the index HTML decided once at start by whether `asset_path/logo.png` exists. So the per-domain part is the vhost's ([Per-Domain Branding of the Auth Pages](../auth-branding-design.md)): the three overridable routes and the generated stylesheet are answered from the domain's rendered directory `/var/www/lamaste/auth/<domain>/` when the file is there (`try_files $uri @authelia`: a domain without a brand has no directory, so every request falls through to Authelia; `/brand.css` alone answers 404 instead), and the index HTML is rewritten on its way through with `ngx_http_sub_module`: `data-theme="light"` — Authelia's global theme, written explicitly into its configuration — becomes the domain's theme, `data-logooverride="true"` — true for every domain, because the panel keeps a placeholder `logo.png` in Authelia's asset directory — becomes `"false"` unless the domain has a logo, and the stylesheet link is added before `</head>`. `sub_filter` matches literal strings, ignoring case, in `text/html` responses only (the module's default), so Authelia's JSON, scripts and the per-request CSP nonce are untouched; `Accept-Encoding` is cleared towards Authelia so the filter reads plain text. The directory entry is a symbolic link to the rendering that serves, switched by one rename at every change, so the vhost never sets `disable_symlinks`. The static answers add `nosniff` and `Cache-Control: public, max-age=0, must-revalidate`; their content type comes from the extension, never from the bytes. The headers apply to a file served from the override location alone — the fallback is produced in `@authelia`, which adds none and, like `location /`, sets every proxy header itself (a location that sets any header inherits none of the server's).

An **unbranded domain's** vhost differs in `location /` alone: `data-theme="light"` stays `light` and `data-logooverride` becomes `"false"` — the placeholder logo never shown. Since 4.14 every portal links `/brand.css`: an unbranded domain with no language gets the stock stylesheet (`@stock_css`, `/var/www/lamaste/auth-stock/brand.css`), which carries the change-password link's rules alone. A **branded domain without a logo** gets its theme and stylesheet with `data-logooverride="false"`: Authelia's generic icon, never Lamaste's placeholder.

**A domain with a page language** (4.10, [Domains — Page language](../04-api-reference/domains.md#page-language), design `page-language-design.md`) gets two more things. A regex location answers **every** locale file the portal can ask for — whatever language Authelia's detection picked from the visitor's choice or browser, a variant Authelia itself would answer with a sibling (`de-AT` → German) included — with the one rendered file of its namespace, in the domain's language:

```nginx
    # Every locale file the portal can ask for is the forced file of its namespace
    location ~ "^/locales/[^/]{1,64}/(consent|portal|settings)[.]json$" {
        root /var/www/lamaste/auth/example.com;
        try_files /locales/forced/$1.json $uri @authelia;
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }
```

nginx checks regex locations after the prefix ones not marked `^~`, so this one wins over `/locales/`; without a forced file (a rendering of no language, served while the rewrite for a cleared language is pending) the path's own file comes next, as from `/locales/`, so a branded domain keeps its brand; the portal's language list (`GET /locales`, no second segment) still reaches Authelia. `[.]` stands for the dot because `lamaste-priv` refuses a backslash. And `location /` rewrites the index page's `lang` and its `<noscript>` sentence, and links the stylesheet (which hides Authelia's language menu) even without a brand:

```nginx
        sub_filter '<html lang="' '<html lang="tr" data-authelia-lang="';
        sub_filter 'You need to enable JavaScript to run this app.' 'Bu uygulama i&#231;in taray&#305;c&#305;n&#305;zda JavaScript etkin olmal&#305;d&#305;r.';
        sub_filter '</head>' '<link rel="stylesheet" href="/brand.css"></head>';
```

Authelia writes the cookie's language into `lang` (`<html lang="{{ .Language }}">`); the filter puts the domain's first and moves Authelia's into a harmless `data-` attribute. Everything Lamaste writes into a vhost is printable ASCII without `$` — `lamaste-priv` refuses anything else, Turkish in a quoted string included — so the Turkish sentence travels as numeric character references (core `autheliaIndexLanguageFilters`), which the browser shows as the letters. A domain without a language keeps the vhost it had; one with a language and no brand gets the stock theme and logo switch plus these lines.

The vhost says two things about a brand — the theme and whether a logo is served — and the panel rewrites it when either changes (`lib/auth-branding.js`: after the record is committed and the directory rendered, through the write-with-rollback pattern, its link state kept; a change to the name, the tagline, the accent, the support contact or the favicon touches nginx not at all). A rewrite nginx or `lamaste-priv` refused keeps the record, answers the change with a `vhost` warning, is audited `domain.branding.vhost.failed` and raised to the administrators, and is retried every minute until it converges (`domain.branding.vhost.recovered`); the startup reconcile compares every auth vhost against its record, so a restart loses nothing. A brand set on a pending domain is in its vhost from activation. The relay's nginx must be built with the sub module (`--with-http_sub_module` in `nginx -V`, static — Ubuntu 24.04's `nginx` package is): `create-lamaste` checks it on a fresh install right after installing nginx and first on a redeploy, before anything on the relay changes.

**Mail (4.14).** Every auth vhost also carries what people need for their own password ([Mail API](../04-api-reference/mail.md), design `mail-design.md`):

- `location = /reset` and `location ^~ /api/account/reset/` — public, like `/invite` and `/api/invite/`: the page is the domain's rendering's or the stock one (`/var/www/lamaste/reset/`), with core's page headers; the API is proxied to the panel with `Host` written literally (the panel answers only a sign-in host's), identity headers cleared, a 16 KiB body limit.
- `location = /account/password` — behind Authelia's two-factor forward auth (an internal `/internal/lamaste/account-authz` location, the `/api/user-access/authorize` pattern).
- `location = /api/account/password` — behind Gatekeeper (`/internal/lamaste/account-api-authz` → `127.0.0.1:9294/authz/account/<domain>`), which asks Authelia about the session for that URL and answers a relay assertion nginx forwards as `X-Lamalibre-Relay-Assertion`; every `Remote-*`, `Authorization`, client-certificate header and `Cookie` is cleared. JSON 401/403 (`/internal/lamaste/account-401`, `account-403`). The panel takes the user from the assertion alone and still requires the current password.
- On the primary alone, `location = /mail/google/callback` — Google's return from a mail consent, public, proxied to the panel with `Host` literal, `access_log off` (its query carries Google's single-use code).
- In `location /`, mail filters on Authelia's index: Authelia has one `password_reset.custom_url` (the primary's `/reset`), so every other domain's vhost rewrites `data-resetpasswordcustomurl` to its own `/reset` — or, where the domain cannot send, sets `data-resetpassword="false"` and empties the URL —, and a plain `Change password` link (no script; Authelia's CSP untouched) is inserted before `</body>`:

```nginx
        sub_filter 'data-resetpasswordcustomurl="https://auth.example.com/reset"' 'data-resetpasswordcustomurl="https://auth.client.example/reset"';
        sub_filter '</body>' '<a id="lamaste-account-password" href="/account/password">Change password</a></body>';
```

Every directive is one `lamaste-priv` already admits. The panel rewrites every active domain's auth vhost after each mail change.

### 4. Tunnel Vhost (`lamalibre-lamaste-tunnel`)

Created during onboarding provisioning. WebSocket endpoint for Chisel client connections.

```nginx
server {
    listen 443 ssl;
    server_name tunnel.example.com;

    ssl_certificate /etc/letsencrypt/live/tunnel.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/tunnel.example.com/privkey.pem;

    # ... standard SSL and proxy headers

    location / {
        proxy_pass http://127.0.0.1:9090;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Long timeout for persistent tunnel connections
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
```

Key characteristics:

- WebSocket upgrade is mandatory (Chisel uses WebSocket transport)
- 24-hour read/send timeouts to keep tunnel connections alive without nginx closing them
- No mTLS and no Authelia — Chisel handles its own authentication

### 5. App Vhost (`lamalibre-lamaste-app-<fqdn>`)

Created when a tunnel is added via the management UI or `POST /api/tunnels`. Each tunnel gets its own vhost, rendered by one of three writers according to the tunnel's `accessMode`:

| `accessMode`           | Writer                      | Authorization                                | Section |
| ---------------------- | --------------------------- | -------------------------------------------- | ------- |
| `restricted` (default) | `writeRestrictedVhost()`    | Gatekeeper: Authelia session **and** a grant | 9       |
| `authenticated`        | `writeAuthenticatedVhost()` | Gatekeeper: any Authelia session             | 8       |
| `public`               | `writePublicVhost()`        | None                                         | 7       |

All three proxy to `127.0.0.1:<port>` — the port Chisel binds on the server for the tunnel's carrying agent — with WebSocket upgrade and 24-hour timeouts, and all three emit the tunnel's request body limit:

```nginx
    client_max_body_size 10m;   # from the tunnel's maxBodySizeMb (1–10240, default 10)
```

All three also declare the same request headers inside their `location /` (`TUNNEL_PROXY_HEADERS` in `nginx.js`):

```nginx
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Never forward client-supplied certificate headers
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        # Never Authelia's session cookie: the browser's other cookies only
        proxy_set_header Cookie $lamaste_backend_cookie;

        # WebSocket support
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
```

- **Per location, not per server.** nginx inherits `proxy_set_header` from the enclosing level only when a level declares none of its own. Every tunnel location declares some (`Upgrade`, `Remote-*`), so headers placed at server level never reached the app — it saw `Host: 127.0.0.1:<port>` and no client address. Declared in the location, `Host`, `X-Real-IP`, `X-Forwarded-For` and `X-Forwarded-Proto` now reach the app.
- **Client-certificate headers are always cleared.** The panel treats `X-SSL-Client-*` from nginx as proof of an mTLS client certificate. A tunnel vhost never passes client-supplied values through, whatever listens on its port.
- **Authelia's session cookie never reaches the backend.** `Cookie` is set from `$lamaste_backend_cookie`: the browser's cookies with every `authelia_session` pair removed — or no `Cookie` header at all when nothing else is left, or when the map could not strip it ([The backend cookie map](#the-backend-cookie-map)). The cookie is scoped to the base domain, so the browser sends it to every tunnel host; an application that received it could replay the visitor's session on every authenticated host and every plugin's user surface. The agent-panel vhost's `location /` sets it the same way.
- **Identity headers.** Public vhosts also clear `Remote-User`, `Remote-Groups`, `Remote-Name` and `Remote-Email` — a public tunnel has no authenticated user, and an app might trust those headers from an authenticated vhost. Authenticated and restricted vhosts set them from the Gatekeeper's answer, which replaces anything the client sent.
- **Relay assertions on plugin tunnels.** A plugin tunnel (a vhost with a `pathPrefix`) ends at the agent's lamaste-agentd, which takes the user only from a relay assertion — its port can be reached without nginx, so a `Remote-User` header proves nothing to it. Authenticated and restricted plugin vhosts forward the one Gatekeeper signs for the request (`auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;` and `proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;`); public plugin vhosts clear the header. App tunnel vhosts clear it too: Gatekeeper signs one only for a plugin tunnel or the panel, never one a client sent. An app tunnel's backend gets the user only as the unsigned `Remote-*` headers — trustworthy as far as nginx goes, but anything that reaches its loopback port can send them as well. An app tunnel bound as a plugin's user surface also carries the [user-surface locations](#user-surface-locations). See [Security Model](../01-concepts/security-model.md#5c-the-agent-daemon-lamaste-agentd-and-relay-assertions).

A tunnel created before `maxBodySizeMb` existed has no value and its vhost has no directive, so nginx applies its built-in 1 MiB limit until a body limit is set on it (`PATCH /api/tunnels/:id` with `maxBodySizeMb`, or **Edit** in the panel). Changing the access mode or body limit re-renders the vhost in place through the write-with-rollback pattern below; a disabled tunnel's vhost stays disabled.

Agent panel tunnels (`type: 'panel'`) use a separate mTLS vhost (`writeAgentPanelVhost()`) with no body limit setting. Every request on it is authorized by the panel, which signs the relay assertion the agent's lamaste-agentd requires:

```nginx
# Authorization by the panel: refuses revoked and foreign certificates,
# otherwise answers with the relay assertion for this one request
location = /internal/lamaste/agent-panel-authz {
    internal;
    proxy_pass http://127.0.0.1:3100/api/agent-panel/authz/<label>;
    proxy_pass_request_body off;
    proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
    proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
    proxy_set_header X-SSL-Client-Serial $ssl_client_serial;
    proxy_set_header X-Original-Method $request_method;
    proxy_set_header X-Original-URI $request_uri;
    proxy_set_header X-Forwarded-For $remote_addr;
    # ... Cookie, Authorization and Remote-* cleared
}

location / {
    if ($ssl_client_verify != SUCCESS) { return 496; }
    auth_request /internal/lamaste/agent-panel-authz;
    auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;
    proxy_pass http://127.0.0.1:<port>;
    proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;
    # X-SSL-Client-* are still sent for agents older than 4.3; lamaste-agentd 4.3 removes them unread
    # Never Authelia's session cookie
    proxy_set_header Cookie $lamaste_backend_cookie;
    # ...
}
```

`location /` has no rewrite: the daemon must receive exactly the `$request_uri` the assertion names. The panel admits the admin certificate and the agent's own (`403` otherwise, also when the agent has no enabled panel tunnel); the panel's 2FA does not apply to this subrequest.

### 6. Static Site Vhost (`lamalibre-lamaste-site-<id>`)

Created when a static site is added via the management UI. Serves files directly from disk.

```nginx
server {
    listen 443 ssl;
    server_name blog.example.com;

    ssl_certificate /etc/letsencrypt/live/blog.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/blog.example.com/privkey.pem;

    root /var/www/lamaste/<site-id>/;
    index index.html;

    # Security headers
    add_header X-Frame-Options SAMEORIGIN always;
    add_header X-Content-Type-Options nosniff always;

    # Optional Authelia forward auth (auth_request to 127.0.0.1:9091/api/authz/auth-request,
    # X-Original-URL https://blog.example.com$lamaste_request_path — the site's own
    # hostname, the path without its query; a 401 goes to Gatekeeper's sign-in redirect)

    location / {
        try_files $uri $uri/ =404;       # Standard mode
        # OR
        try_files $uri $uri/ /index.html; # SPA mode
    }
}

# Only for a custom-domain site with aliases — same certificate lineage
server {
    listen 443 ssl;
    server_name www.myblog.net;

    ssl_certificate /etc/letsencrypt/live/myblog.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/myblog.net/privkey.pem;

    return 301 https://myblog.net$request_uri;
}
```

Two serving modes based on the `spaMode` flag:

- **Standard**: `try_files $uri $uri/ =404` — serves files as-is, 404 for missing paths
- **SPA**: `try_files $uri $uri/ /index.html` — falls back to `index.html` for client-side routing

Optional Authelia protection is controlled by the `autheliaProtected` flag on the site object. Authelia's rules for a site restricted to some users (`allowedUsers`) are keyed by the site's hostname, so the subrequest names that hostname, never the client's `Host` header (see [below](#authorization-subrequests-name-their-own-hostname)).

A custom-domain site may list `aliases` (e.g. `www.myblog.net`). They are served by a second server block that answers with a 301 to the primary host. One certificate lineage, named after the site's domain (`certbot certonly --nginx --cert-name <fqdn> -d <fqdn> -d <alias> ...`), covers the primary name and every alias, so both blocks point at the same `live/<fqdn>/` directory.

### Web-surface vhosts

A site a plugin owns for its [web surface](../04-api-reference/agent-hosted-plugins.md#web-surface) has a vhost of its own kind under the site name (`lamalibre-lamaste-site-<id>`), rendered by the panel from the plugin's state (`renderWebSurfaceVhost`) — never by the static-site generator. While the surface is served:

```nginx
server {
    listen 443 ssl;
    server_name piyasa.example.com;
    ssl_certificate /etc/letsencrypt/live/piyasa.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/piyasa.example.com/privkey.pem;

    root /var/www/lamaste/apps/market-indicators/current;
    index index.html;

    # Every path of the shell: Gatekeeper first (the API's locations ask on their own)
    auth_request /internal/lamaste/shell-authz;
    error_page 401 = /internal/lamaste/sign-in;   # Gatekeeper's sign-in redirect, below
    error_page 403 = /internal/lamaste/shell-authz;

    location = /internal/lamaste/shell-authz {
        internal;
        auth_request off;
        # Never reads the body: the location serving the request owns the limit
        client_max_body_size 0;
        proxy_pass http://127.0.0.1:9294/authz/user-surface-shell/piyasa.example.com;
        # ... as every Gatekeeper subrequest
    }

    # /internal/lamaste/user-surface-authz, -401, -403 and the
    # /api/market-indicators/app locations — exactly the user-surface
    # locations of a bound tunnel. No client_max_body_size at server level:
    # the shell takes no body (nginx's 1 MiB, and 405 for anything but GET
    # and HEAD); the API's locations carry the plugin's limit.

    # A script, style, font or image the current tree lacks: the previous
    # tree's (a page still running the old shell), else 404
    location ~* [.](?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|ico)$ {
        if ($request_method !~ ^(GET|HEAD)$) { return 405; }
        if ($http_service_worker) { return 404; }
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; ..." always;
        # X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, COOP, CORP, Cache-Control no-cache
        types { text/javascript js mjs; text/css css; ... }   # core WEB_TREE_CONTENT_TYPES
        try_files $uri @previous;
    }

    # Everything else: the current tree's file, else the shell
    location / {
        # the same method check, worker refusal, headers and types
        try_files $uri /index.html;
    }

    location @previous {
        # the same headers and types
        root /var/www/lamaste/apps/market-indicators/previous;
        try_files $uri =404;
    }
}
```

`auth_request` sits at server level so every location of the shell asks Gatekeeper — the API's locations name their own subrequest, and the internal ones turn it `off`. The API's prefix location is `^~`, so the subresource regex never takes an API path. The shell's headers are set in its locations only: the API's answers are the panel's to head. A document, an SVG or a manifest is never served from the previous tree, and a service worker's script (`Service-Worker: script`) is always `404` — a worker would outlive the tree that installed it. The `types` block names each extension's content type from core's list (`lamaste-priv` accepts a `types` block in a location — `media/type ext…` entries only, no `include`) rather than trust the host's `mime.types`, which differs between nginx versions. `current` and `previous` are links the panel switches with a rename (see [Serving the tree](../04-api-reference/agent-hosted-plugins.md#serving-the-tree)); nginx follows them per request. While the surface is not served, the vhost answers everything with `503` (`Cache-Control: no-store`, a worker's script `404`) — and, once the plugin is uninstalled, `Clear-Site-Data: "storage"`. Since 4.10 the `503` carries Lamaste's **"not available" page** in the domain's [page language](../04-api-reference/domains.md#page-language) and brand instead of nginx's own:

```nginx
    error_page 503 /internal/lamaste/unavailable;
    location = /internal/lamaste/unavailable {
        internal;
        root /var/www/lamaste/auth/example.com;      # the domain's rendering
        try_files /unavailable/index.html @unavailable;
        # core's headers for the page (unavailablePageHeaders): its inline style
        # by hash, the logo from https://auth.example.com, no-store; Clear-Site-Data
    }
    location @unavailable {
        root /var/www/lamaste/unavailable;           # the stock English page
        try_files /index.html =503;
        # the same headers
    }
```

`error_page` without `=` keeps the status 503. The page has no script and one inline style, the same text for every language and brand; it links nothing on the plugin's host (every path there answers 503), so its logo comes from the domain's sign-in host. A domain without a rendering falls through to the stock copy the panel writes at start and at onboarding. Gatekeeper's other refusals on the shell — the site not a web surface, not served, names that disagree — get its "not allowed" page in the same language ([Gatekeeper](../04-api-reference/gatekeeper.md)).

Moving a bound tunnel's host to a web surface hands the hostname over in **one reload**: the tunnel's vhost is unlinked, the site's written and linked, `nginx -t` run, nginx reloaded once; the tunnel's file stays installed, unlinked, so the tunnel can be enabled again once the site is deleted. On a failed test both are put back.

### 7. Public Tunnel Vhost (`lamalibre-lamaste-app-<fqdn>`, access mode: public)

Created when a tunnel is configured with public access. Direct proxy with no authentication.

```nginx
server {
    listen 443 ssl;
    server_name public-app.example.com;

    ssl_certificate /etc/letsencrypt/live/public-app.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/public-app.example.com/privkey.pem;

    # ... standard SSL settings
    client_max_body_size 10m;

    location / {
        # A public tunnel has no authenticated user: clear identity headers
        # an app might trust from an authenticated vhost.
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";

        # ... the tunnel proxy headers (section 5): Host, X-Real-IP,
        #     X-Forwarded-For/Proto, X-SSL-Client-* cleared,
        #     Cookie $lamaste_backend_cookie, WebSocket

        proxy_pass http://127.0.0.1:<port>;
        proxy_http_version 1.1;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
```

No `auth_request`, no Authelia, no Gatekeeper. Traffic is proxied directly to the tunneled app. Use only for services that handle their own authentication or are intentionally public.

### 8. Authenticated Tunnel Vhost (`lamalibre-lamaste-app-<fqdn>`, access mode: authenticated)

Created when a tunnel requires Authelia login but no per-user grant checking. Any authenticated Authelia user can access the tunnel.

```nginx
server {
    listen 443 ssl;
    server_name app.example.com;

    ssl_certificate /etc/letsencrypt/live/app.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.example.com/privkey.pem;

    # ... standard SSL settings
    client_max_body_size 10m;

    # Gatekeeper authorization subrequest (handles Authelia validation + grant check).
    # The tunnel is named in the path — never by the client's Host header.
    location /internal/lamaste/authz {
        internal;

        proxy_pass http://127.0.0.1:9294/authz/tunnel/app.example.com;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL https://app.example.com$request_uri;
        proxy_set_header X-Forwarded-For $remote_addr;
        # ... X-Forwarded-Host, -Proto, -Uri and -Method cleared ("")
        proxy_set_header Host app.example.com;
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;
        proxy_buffers 4 32k;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503;
    }

    location / {
        auth_request /internal/lamaste/authz;
        auth_request_set $user $upstream_http_remote_user;
        auth_request_set $groups $upstream_http_remote_groups;
        auth_request_set $name $upstream_http_remote_name;
        auth_request_set $email $upstream_http_remote_email;

        # Identity comes from the Gatekeeper's answer, replacing anything
        # the client sent under these names
        proxy_set_header Remote-User $user;
        proxy_set_header Remote-Groups $groups;
        proxy_set_header Remote-Name $name;
        proxy_set_header Remote-Email $email;

        # ... the tunnel proxy headers (section 5): Host, X-Real-IP,
        #     X-Forwarded-For/Proto, X-SSL-Client-* cleared,
        #     Cookie $lamaste_backend_cookie, WebSocket

        proxy_pass http://127.0.0.1:<port>;
        proxy_http_version 1.1;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;

        # No session -> the domain's sign-in, back to this very URL, query included
        # (location = /internal/lamaste/sign-in, see "Access logging and queries")
        error_page 401 = /internal/lamaste/sign-in;
    }
}
```

Key characteristics:

- `auth_request` targets the Gatekeeper at `127.0.0.1:9294/authz/tunnel/<fqdn>` instead of Authelia directly
- The subrequest names the tunnel by the vhost's own hostname, written into the configuration — in its path, `X-Original-URL` and `Host` — never by the client's `Host` header (see [below](#authorization-subrequests-name-their-own-hostname))
- The Gatekeeper validates the Authelia session cookie and returns 200 (authenticated) or 401 (unauthenticated) — the subrequest is the one place the browser's `Cookie` goes as it is (`$http_cookie`), and Gatekeeper sends Authelia the `authelia_session` pair alone; a request with two is a 401
- The backend gets the browser's other cookies (`$lamaste_backend_cookie`), never the session
- The upstream receives `Remote-*` headers only as set from the Gatekeeper's response; client-supplied values under those names are replaced
- 401 redirects to the Authelia login portal

> **Note:** The `lamalibre-lamaste-authz-cache.conf` nginx snippet is installed by the Gatekeeper installer task, but the generated vhosts do not currently include `proxy_cache` directives. Authorization caching relies on the Gatekeeper's in-memory session cache (30-second TTL) rather than nginx-level proxy caching.

### 9. Restricted Tunnel Vhost (`lamalibre-lamaste-app-<fqdn>`, access mode: restricted)

Created when a tunnel requires both Authelia login and an explicit access grant. Only users with a matching grant in Gatekeeper (`gatekeeper.db`) can access the tunnel.

```nginx
server {
    listen 443 ssl;
    server_name restricted-app.example.com;

    ssl_certificate /etc/letsencrypt/live/restricted-app.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/restricted-app.example.com/privkey.pem;

    # ... standard SSL settings
    client_max_body_size 10m;

    # Gatekeeper authorization subrequest (handles Authelia validation + grant check).
    # The tunnel is named in the path — never by the client's Host header.
    location /internal/lamaste/authz {
        internal;

        proxy_pass http://127.0.0.1:9294/authz/tunnel/restricted-app.example.com;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL https://restricted-app.example.com$request_uri;
        proxy_set_header X-Forwarded-For $remote_addr;
        # ... X-Forwarded-Host, -Proto, -Uri and -Method cleared ("")
        proxy_set_header Host restricted-app.example.com;
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;
        proxy_buffers 4 32k;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503;
    }

    location / {
        auth_request /internal/lamaste/authz;
        auth_request_set $user $upstream_http_remote_user;
        auth_request_set $groups $upstream_http_remote_groups;
        auth_request_set $name $upstream_http_remote_name;
        auth_request_set $email $upstream_http_remote_email;

        # Identity comes from the Gatekeeper's answer, replacing anything
        # the client sent under these names
        proxy_set_header Remote-User $user;
        proxy_set_header Remote-Groups $groups;
        proxy_set_header Remote-Name $name;
        proxy_set_header Remote-Email $email;

        # ... the tunnel proxy headers (section 5): Host, X-Real-IP,
        #     X-Forwarded-For/Proto, X-SSL-Client-* cleared,
        #     Cookie $lamaste_backend_cookie, WebSocket

        proxy_pass http://127.0.0.1:<port>;
        proxy_http_version 1.1;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;

        # No session -> the domain's sign-in, back to this very URL, query included
        error_page 401 = /internal/lamaste/sign-in;

        # Authorization failure -> Gatekeeper serves inline access-request page
        error_page 403 = /internal/lamaste/authz;
    }
}
```

Key differences from the authenticated vhost:

- The Gatekeeper checks both the Authelia session and the access grant. If the user is authenticated but has no grant for this resource, the Gatekeeper returns 403 instead of 200
- `error_page 403 = /internal/lamaste/authz` replays the request to the Gatekeeper internal location. The `=` prefix causes nginx to use the response body and status code from the Gatekeeper, which serves an inline HTML access-request page with pre-filled message templates
- 401 (unauthenticated) still redirects to Authelia login as before

### User-surface locations

An `authenticated` or `restricted` app tunnel bound as the user surface of agent-hosted plugins ([Tunnels API](../04-api-reference/tunnels.md#user-surface-binding)) carries, for each plugin whose installed, approved version declares `identity` **and whose hosting agent is the agent carrying the tunnel**, two more locations — `= /api/<route>/app` and `/api/<route>/app/` — and two internal ones they share (`renderTunnelVhost` with `userSurface`, `userSurfaceLocations` in `nginx.js`). A bound route whose plugin does not declare identity yet, or is not hosted by the tunnel's agent (the tunnel moved or its agent revoked, the plugin hosted elsewhere or not at all), has no locations: its requests take `location /` down the tunnel. Moving the tunnel, revoking its agent and hosting or unhosting the plugin re-render the vhost. A public vhost never carries them (the generator refuses).

```nginx
    # The user surface of agent-hosted plugins on this host: Gatekeeper
    # vouches for the session's user to the panel, for one request each.
    location = /internal/lamaste/user-surface-authz {
        internal;
        auth_request off;
        # Never reads the body: the location serving the request owns the limit
        client_max_body_size 0;

        proxy_pass http://127.0.0.1:9294/authz/user-surface/app.example.com;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL https://app.example.com$request_uri;
        proxy_set_header X-Forwarded-For $remote_addr;
        # ... X-Forwarded-Host, -Proto, -Uri and -Method cleared ("")
        proxy_set_header Host app.example.com;
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;
    }

    location = /internal/lamaste/user-surface-401 {
        internal;
        auth_request off;
        client_max_body_size 0;

        proxy_pass http://127.0.0.1:9294/authz/user-surface-unauthenticated;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        # Gatekeeper's rate limit counts the client nginx saw, never one a client named
        proxy_set_header X-Forwarded-For $remote_addr;

        proxy_http_version 1.1;
    }

    # The user surface of plugin "market-indicators"
    location = /api/market-indicators/app { ... }   # the same block as below

    location ^~ /api/market-indicators/app/ {
        auth_request /internal/lamaste/user-surface-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;

        # The user, vouched for by Gatekeeper to the panel for this one request
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;

        # Nothing else that any part of the panel trusts
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";
        proxy_set_header X-Forwarded-Host "";

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        # No URI: the request target reaches the panel as the browser sent it
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        client_max_body_size 26m;      # the plugin's agent.maxBodySizeMb (default 10)
        # The request reaches the panel as it arrives, its body streamed:
        # the panel checks Gatekeeper's assertion when the headers come, so
        # an upload slower than the assertion lives is never refused for it
        proxy_request_buffering off;
        # A client silent this long between two reads of its body gets 408:
        # a stalled upload holds no connection to the panel
        client_body_timeout 30s;
        # No response lives longer (the panel ends one then)
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;

        # No session: a JSON 401, never a redirect
        error_page 401 = /internal/lamaste/user-surface-401;
    }
```

- **Gatekeeper attests, the panel identifies.** The subrequest names the tunnel as the tunnel's own does; Gatekeeper answers with a single-use relay assertion for the panel (never cached) and no `Remote-*` headers. The location passes that assertion to the panel and **nothing else of the browser's credentials**: the panel serves other contexts on the same listener, so everything any of them trusts — the client-certificate headers, `Remote-*`, a desktop session's `Authorization`, an administrator's 2FA `Cookie`, `X-Forwarded-Host` — is cleared. `X-Forwarded-For` is the client's address alone: the panel trusts one loopback hop, and the user surface's rate limit keys on it.
- **`proxy_pass` names no URI**, so the panel receives `$request_uri` unchanged — the raw target the assertion is bound to and the panel compares byte for byte. A normalized path would differ from what Gatekeeper signed.
- **The body limit is the plugin's** (its manifest's `agent.maxBodySizeMb`, 1–100 MiB, default 10 — [Request body limit](../04-api-reference/agent-hosted-plugins.md#request-body-limit)), not the tunnel's, and only these two locations carry it. **The internal locations check none** (`client_max_body_size 0`): the Gatekeeper subrequest, and the `401` and `403` locations a refusal is redirected to. nginx checks a request's `Content-Length` against the limit of every location it enters — a subrequest and an internal redirect keep the main request's headers — so without it these locations would keep the server block's limit: the tunnel's, or nginx's own 1 MiB on a plugin's site, which sets none. An upload above it failed Gatekeeper's check with `413`, which `auth_request` answers as `500`, and a refusal became `413`. `0` is exact: the location serving the request applied its limit before any of them is entered, and none reads a byte of the body (`proxy_pass_request_body off`, or a fixed answer). The tunnel's own Gatekeeper location (`/internal/lamaste/authz`) carries the same line. The timeouts are one hour (`USER_SURFACE_MAX_RESPONSE_SECONDS`), the longest a user-surface response lives: long enough for server-sent events, which the panel streams unbuffered, and no longer than the panel lets any response stay open — it ends one after an hour, and at once when its user loses access.
- **The request is streamed, not buffered** (`proxy_request_buffering off`). Gatekeeper signs the assertion when nginx has the request's headers — `auth_request` runs before the body is read and passes none — and the assertion lives 60 s (+ 5 s skew). With nginx's default, it read the whole body before it passed anything on, so an upload that took longer than that (about 50 MiB at 5 Mbit/s) reached the panel with an expired assertion and was refused `401` on every try. Now the panel receives the headers at once and checks the assertion then; the body follows as it arrives, and the panel streams it on to the agent half (it never buffers a forwarded body either). The limit still holds: a `Content-Length` above `client_max_body_size` is `413` before anything is passed on, as before; a chunked body that grows past it is cut off by nginx; and the panel's forwarder counts the body against the same limit (`413`, `maxBodyBytes`). What changes is only that a refused or unreadable request may have sent part of its body to the panel by then, which the panel discards (it refuses before it reads a byte). nginx cannot retry an unbuffered request on another upstream; there is only the panel. The forwarder waits its 30 s for the agent half's headers only from the moment the whole body was written, so a slow upload reaches the half whole.
- **A stalled body is ended** (`client_body_timeout 30s`, `USER_SURFACE_BODY_IDLE_SECONDS`): with the request streamed, a client that stops sending would otherwise hold the panel's connection and the agent half's for as long as nginx waits. After 30 s without a byte nginx answers `408`; the forwarder ends such a request after 45 s of silence on any entry (`requestBodyIdleTimeoutMs`).
- **A bound route not served for now** is answered by these locations themselves, never by the tunnel: `503 {"error":"The plugin is not available right now"}` with `Retry-After: 30` (`USER_SURFACE_RETRY_AFTER_SECONDS`, the same as the panel's 503s), `Cache-Control: no-store`.
- **The panel's answer steers nothing.** It never carries `X-Accel-*` from an agent half (nginx obeys `X-Accel-Redirect` from 3100); the panel sets `X-Accel-Buffering: no` itself on an event stream. Every answer carries `Cross-Origin-Resource-Policy: same-origin`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`, and no `Access-Control-*`.
- **`= /api/<route>/app`** and **`/api/<route>/app/`** are both needed: a prefix location `/api/<route>/app` would also match `/api/<route>/apps`, which belongs to the tunnel.

**A client's relay assertion is cleared wherever a browser reaches the panel.** The panel accepts `X-Lamalibre-Relay-Assertion` only on the user surface, and only from Gatekeeper; every location of the domain panel vhost, the auth vhost's panel locations, the agent-panel vhost's subrequest to the panel and the IP panel vhost set it to `""`, and so does every tunnel vhost that does not set Gatekeeper's (app tunnels, public vhosts). The panel's startup reconcile rewrites the domain panel and auth vhosts and every tunnel vhost; the IP panel vhost, which the installer writes and the panel cannot, is refreshed by `create-lamaste`'s redeploy (`Refreshing the IP panel vhost`).

### Authorization subrequests name their own hostname

Every authorization subrequest — to Gatekeeper from an `authenticated` or `restricted` tunnel vhost (app and plugin tunnels), to Authelia from a protected static site, from the auth portal's `/api/user-access/authorize` and from its change-password page — names the vhost by its own hostname, written into the configuration: `X-Original-URL https://<fqdn>$request_uri` to Gatekeeper, which also gets the path, `/authz/tunnel/<fqdn>`, and `Host <fqdn>`; `X-Original-URL https://<fqdn>$lamaste_request_path` — the same URL without its query — to Authelia ([Access logging and queries](#access-logging-and-queries)). Every page without a session — a tunnel's, a web-surface shell's, a protected static site's, the portal's change-password page and `/api/user-access/authorize` — goes to Gatekeeper's `/authz/sign-in/<domain>/<fqdn>`, which answers with the redirect to the sign-in, the whole `https://<fqdn>$request_uri` — query included, encoded — as `rd`. The client's `X-Forwarded-Host`, `-Proto`, `-Uri` and `-Method` are cleared in these subrequests. Generated vhosts contain no `$http_host`.

nginx selects the vhost from the request line when a request is in absolute form (`GET https://a.example.com/x HTTP/1.1`) and from `Host` otherwise, so a client can send the request line of one hostname with the `Host` header of another. Vhosts written before 4.3 built `X-Original-URL` and `Host` from `$http_host` — the client's `Host` header — so the subrequest asked about the other hostname while nginx served this one: an Authelia user allowed on any tunnel (every user, on an `authenticated` tunnel) reached any `restricted` tunnel, app or plugin, without a grant, and any Authelia user reached a static site restricted to other users. `$host` would not fix it — on the default server it is whatever `Host` the client sent. `$request_uri` is what follows the host in the request target — it starts with `/`, or with `?` for an absolute-form target without a path — so it cannot change the URL's host; the scheme is fixed because every such vhost listens on 443 with TLS only. The generators refuse a hostname that is not a plain DNS name, so nothing but a literal reaches these headers. For the auth portal the change is hardening: no rule Lamaste writes for Authelia is more permissive than the portal's own (the default, `two_factor`), so naming another hostname there gained nothing.

Gatekeeper authorizes the tunnel named in the path, and refuses a check whose `X-Original-URL` or `Host` names another hostname, or has no `Host` (401). It refuses `/authz/check` — what vhosts written before 4.3 call, with the client's `Host` in both headers — outright (403, logged as `vhost_predates_host_binding`): a tunnel vhost the panel has not rewritten is closed, not open to the users of other tunnels. The panel rewrites them at startup (see [Rewritten at Startup](#rewritten-at-startup)).

Authelia evaluates the raw `$request_uri`, while nginx serves the normalized `$uri` (`/a/../b` is `/b`, `%2e` is `.`). Lamaste writes no path (`resources`) rules into Authelia's `access_control`, only hostname rules; a path rule added by hand would see a different path than nginx serves.

## Vhosts on several domains

A relay may serve several base domains ([Domains API](../04-api-reference/domains.md)). Vhost files are therefore named by full hostname — `lamalibre-lamaste-app-<fqdn>`, `lamalibre-lamaste-agent-panel-<fqdn>`, `lamalibre-lamaste-auth-<domain>` — so the same subdomain on two domains never shares a file. At start the panel renames vhosts written under the earlier names (`lamalibre-lamaste-app-<subdomain>`, `lamalibre-lamaste-agent-panel-<subdomain>`, `lamalibre-lamaste-auth`): the new file is written with the old one's link state, the old file and link removed, then one `nginx -t` and reload, with the old files restored if the test fails. `lamaste-priv` accepts the hostname names for every action and the legacy names for everything but `write`.

- **One auth vhost per active domain** (`auth.<domain>`, its own certificate). Only the primary's carries `/api/user-access/authorize` and the `user_access_auth` rate-limit zone (desktop user access is primary-only); every domain's serves `/`, `/invite`, `/invitations/`, `/api/invite/` and `/api/delegated-invitations/`.
- **The 401 redirect** of every page that asks for a session — tunnels, web-surface shells, protected static sites, the auth portal's own protected pages — goes through Gatekeeper's `/authz/sign-in/<domain>/<fqdn>`, the domain written by the vhost's generator, which sends the browser to `https://auth.<domain>/` with the original URL encoded as `rd`. A user surface's API answers JSON (`401`), never a redirect.
- **A 403** from Gatekeeper (a signed-in non-member, or a missing grant) is served inline; Authelia-protected static sites route `error_page 403` to Gatekeeper's `/authz/refusal/<fqdn>`.
- **Authenticated and restricted tunnels share one vhost** (`writeGatekeeperVhost`): Gatekeeper decides by the access mode in `tunnels.json`.
- **Certificates** stay HTTP-01 per hostname; a wildcard is used when one for the host's domain is already present.

## The backend cookie map

Authelia's session cookie (`authelia_session`, the name core configures in `server/authelia.ts` and exports as `AUTHELIA_SESSION_COOKIE`) is scoped to the base domain, so a browser sends it to every host under it. No tunnel or agent backend may receive it: every location that proxies to one sends

```nginx
        proxy_set_header Cookie $lamaste_backend_cookie;
```

and the variable comes from an http-level map that create-lamaste installs as `/etc/nginx/conf.d/lamalibre-lamaste-backend-cookie.conf` (root-owned, 0644; nginx's own `nginx.conf` includes `conf.d/*.conf` in `http {}`). Its text is core's `renderBackendCookieMap()`:

```nginx
map $http_cookie $lamaste_cookie_strip_1 {
    default $http_cookie;
    "~^[ \t]*authelia_session[ \t]*=[^;]*(?:;[ \t]*)?(.*)$" $1;      # the first pair
    "~^(.*?)[ \t]*;[ \t]*authelia_session[ \t]*=[^;]*(.*)$" $1$2;    # a later pair
}
# ... $lamaste_cookie_strip_2 to _4 from the one before, alike

map $lamaste_cookie_strip_4 $lamaste_backend_cookie {
    default $lamaste_cookie_strip_4;
    "~(?:^|;)[ \t]*authelia_session[ \t]*=" "";                       # one left: fail closed
}
```

- **One pair per round, four rounds.** A pair is the session cookie when its name — spaces and tabs around it trimmed — is exactly `authelia_session` (case-sensitive, as cookie names are and as Authelia reads them); `authelia_session_x`, `xauthelia_session` and a value containing `authelia_session=` are other cookies and stay. A browser holds one cookie per name, domain and path, so more than four is a request no browser of Authelia's makes — and a fifth pair empties the variable: the backend gets **no `Cookie` header at all**, never the session. nginx sends no header whose value is empty.
- **The rest of the cookies stay**, in order — an application keeps its own session and preferences.
- **Several `Cookie` lines** (HTTP/1.1, or HTTP/2's split cookies) are one `$http_cookie` to nginx, joined with `; `, and `proxy_set_header Cookie` replaces all of them.
- **Gatekeeper reads the same grammar** (core `autheliaSessionCookies`): it is the only party handed the browser's `Cookie` as it is (`proxy_set_header Cookie $http_cookie;` in the authorization subrequests), sends Authelia the one pair alone, and refuses a request with more than one.
- **Order of installation.** A vhost that names the variable fails `nginx -t` without the map and is rolled back, so the map is installed before the panel writes its first tunnel vhost — on a fresh install with nginx's own configuration, on a redeploy as its first step, before the running panel is stopped (a relay whose nginx refuses the map keeps the version it runs). The panel's startup reconcile then rewrites every tunnel and agent-panel vhost to use it.
- **Tested** by evaluating the rendered map's expressions as PCRE does (they use only constructs PCRE and JavaScript read alike) against cookie strings with the session first, in the middle, last, repeated, beside similar names and with any spacing, and — where an nginx binary is installed — by running nginx with the map and a backend that reports the `Cookie` it received (`packages/provisioners/server/test/backend-cookie.test.js`).

## Access logging and queries

A query string is the application's: a plugin may carry a personal identifier, a search term or a single-use code in it. The relay keeps it out of the two places that would otherwise record it.

**nginx's access log.** Ubuntu's `nginx.conf` logs every server to `/var/log/nginx/access.log` in nginx's `combined` format, which records `$request` (the request line, query included), `$remote_user` (a Basic username the client chose) and `$http_referer` (the previous page's URL, query included); logrotate keeps 14 days. An http-level `access_log` cannot be replaced from `conf.d` — a second one adds a log — but a server-level one replaces every inherited one. So every server block the relay renders — the panel's, the auth portals', chisel's, every tunnel vhost of every access mode, agent panels, static sites and their alias blocks, web surfaces, the IP panel, the port-80 redirect and the 443 catch-all — carries exactly (core `ACCESS_LOG_DIRECTIVE`):

```nginx
    access_log /var/log/nginx/access.log lamaste_noquery;
```

The same file, so logrotate and log tools keep working; `combined`'s shape, so they still parse it; but what may carry personal data is written as `-`:

```nginx
log_format lamaste_noquery '$remote_addr - - [$time_local] "$request_method $lamaste_request_path $server_protocol" $status $body_bytes_sent "-" "$http_user_agent"';
```

`$lamaste_request_path` is the request's path as the client sent it — `$request_uri` up to its first `?` or `#` — rather than `$uri`: not decoded (a percent-encoded byte stays encoded, so a line keeps its shape), and not changed by an internal redirect, so the log names the path the client asked for, not an `error_page` or `try_files` target. The path itself is kept: an application that puts a personal identifier in a path segment still has it logged. The locations that already logged nothing (`access_log off` — Google's return from a mail consent, a native app's redirect paths) still log nothing.

**Authelia.** Asked about a URL (`X-Original-URL` on `/api/authz/auth-request`), Authelia logs it at `info` whenever it refuses a signed-in user — into its log file, `/var/log/authelia/authelia.log` (`log.file_path`). Lamaste writes no `resources` rules into Authelia's `access_control` (it decides by host and subject), so Authelia is no longer asked about a query: the locations that ask it directly (a protected static site, the change-password page, the desktop's `/api/user-access/authorize`) send `https://<fqdn>$lamaste_request_path`, and Gatekeeper cuts the query (at the first `?` or `#`, from the raw string) before it asks Authelia — while it keeps the whole original URL for its own checks (a user surface's target, the assertion's path, byte for byte).

**The sign-in redirect.** Authelia's own 401 redirect is built from the URL it was asked about, so it would bring the user back without the query; and the redirect tunnel and web-surface vhosts used to write themselves (`?rd=https://<fqdn>$request_uri`) could not encode the URL, so an `&` in its query ended `rd`. Every page that asks for a session now sends a request without one (`error_page 401 = /internal/lamaste/sign-in;`) to one internal location:

```nginx
    location = /internal/lamaste/sign-in {
        internal;
        auth_request off;
        proxy_pass http://127.0.0.1:9294/authz/sign-in/<domain>/<fqdn>;
        proxy_pass_request_body off;
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header X-Original-URL https://<fqdn>$request_uri;   # an internal redirect keeps it
        proxy_set_header Host <fqdn>;
        # … Content-Length, Connection, X-Forwarded-* cleared
    }
```

Gatekeeper answers `302` to `https://auth.<domain>/?rd=<the whole URL, percent-encoded byte for byte>` — no cookie sent, no session or projection read, nothing decided; `403` when the host is not the domain or under it, or the URL or `Host` names another host. A user surface's API keeps its JSON `401` (`/internal/lamaste/user-surface-401`). **Gatekeeper is required for signing in** — on protected static sites, the auth portal's change-password page and `/api/user-access/authorize`, tunnels and web-surface shells: while it is down, a page without a session gets nginx's `502` instead of the sign-in. The redeploy starts Gatekeeper whenever it installs it, before the panel and never in the way of its restart, and proves it ready by its health endpoint as its last step (a failure there fails the redeploy with the panel running). Authelia's portal receives the whole URL as `rd`, which it logs at `debug` only (the relay runs it at `info`).

Both come from one http-level file create-lamaste installs as `/etc/nginx/conf.d/lamalibre-lamaste-request-privacy.conf` (core `renderRequestPrivacyConf()`, root-owned 0644, atomic, never through a symlink):

```nginx
map $request_uri $lamaste_request_path {
    "~^([^?#]*)" $1;
}

log_format lamaste_noquery '…as above…';
```

- **Order of installation.** nginx refuses a vhost naming the format or the variable without the file (`nginx -t`), so it is installed before any such vhost: on a fresh install first among nginx's steps, before the IP panel vhost; on a redeploy beside the backend cookie map, before the running panel is stopped (a relay whose nginx refuses it keeps the version it runs). The redeploy then refreshes the installer's own sites, and the panel it starts rewrites the vhosts it manages and can render ([Rewritten at Startup](#rewritten-at-startup)); the panel raises any enabled vhost still without the directive.
- **Logs written before the update** keep their queries until logrotate ages them out (Ubuntu's default: daily, 14 rotations, about two weeks). An operator who wants them gone sooner removes `/var/log/nginx/access.log.*` by hand.
- **When the guarantee does not hold, the administrators are told.** The panel reads the file and every `lamalibre-lamaste-*` link in `sites-enabled` after its start-up reconcile and every 10 minutes (`lib/request-privacy-check.js`): the file missing, changed or unreadable, or an enabled vhost whose server blocks do not each carry the directive — a vhost the reconcile left as it was, an orphan nobody renders, an installer site whose refresh failed — is audited (`relay.request-privacy.degraded`, with the vhosts' names) and notified (warning) when it starts, when what is wrong changes and once a day while it lasts; its return is audited (`relay.request-privacy.restored`). `GET /api/system/stats` carries its status as `requestPrivacy` — `{ status, checkedAt }` only, since agent certificates with `system:read` read that route; the names are in the notification and the audit log. Each audit carries a `noticeKey` (a digest of what is wrong), so a panel restarted while the same thing is wrong tells nobody again until the daily reminder; the HTTPS catch-all's notice (`lib/relay-notice.js`, shared) does the same. One check runs at a time. The reconcile's own log line marks each vhost it left as it was that keeps the combined log (`logsQueries`).
- **No vhost sets a `$lamaste_` variable.** `lamaste-priv` refuses a `map` onto one, an `auth_request_set` of one and a named regex capture called `lamaste_…` anywhere: the variables of the installer's files stay what they define.
- **nginx's error log is not covered.** It has no format: on an upstream error (a tunnel down — `connect() failed` —, a backend that does not answer) nginx writes `request: "GET /path?query HTTP/1.1"` and the `referrer` into `/var/log/nginx/error.log`, and a request `limit_req` rejects (`/api/user-access/authorize`, with its `?challenge=…&nonce=…`) is logged there the same way. Lamaste leaves the error log's level as it is; see the security model.
- **Tested** where an nginx binary is installed: the file in a real `http {}` block, a server logging with the directive, a location sending `X-Original-URL` as the Authelia locations do, and a `401` sent to a sign-in location that gets the whole URL while Authelia's stand-in gets the path (`packages/provisioners/server/test/request-privacy.test.js`); every rendered server block carries the directive exactly once, right after `listen` (`packages/server/daemon/test/nginx-vhosts.test.js`).

## nginx Cache Zone (`lamaste_authz`)

The Gatekeeper authorization responses are cached by nginx to reduce subrequest overhead. The cache zone is defined in a shared snippet:

**File:** `/etc/nginx/snippets/lamalibre-lamaste-authz-cache.conf`

```nginx
proxy_cache_path /var/cache/nginx/authz levels=1:2 keys_zone=lamaste_authz:1m max_size=10m inactive=5m;
```

| Parameter   | Value | Purpose                                                   |
| ----------- | ----- | --------------------------------------------------------- |
| `keys_zone` | `1m`  | 1 MB for cache keys (sufficient for thousands of entries) |
| `max_size`  | `10m` | 10 MB maximum disk storage for cached responses           |
| `inactive`  | `5m`  | Evict entries not accessed within 5 minutes               |

The installer also writes the location-level policy, `/etc/nginx/snippets/lamalibre-lamaste-authz-cache-loc.conf`:

```nginx
proxy_cache lamaste_authz;
proxy_cache_key "$server_name|$cookie_authelia_session";
proxy_cache_valid 200 10s;
proxy_cache_valid 403 0;
proxy_cache_use_stale off;
```

**Cache key:** `$server_name|$cookie_authelia_session` — one entry per vhost and user session. `$server_name` is the vhost's own name, first and followed by a character no hostname contains, so no other vhost and session give the same key. `$http_host` (in the key before 4.3) is the client's `Host` header, which can name another tunnel than the vhost serving the request (see [above](#authorization-subrequests-name-their-own-hostname)), so a decision cached for that other tunnel would have been replayed. A relay installed before 4.3 keeps the old snippet until it is reinstalled; no vhost includes it.

**Cache TTLs (when used):** `200` (authorized) for 10 seconds, matching the `Cache-Control: max-age=10` Gatekeeper sends; `403` never, so a new grant takes effect at once. Gatekeeper marks a plugin tunnel's answer `no-store` — it carries a single-use relay assertion.

> **Note:** The cache zone is installed by the Gatekeeper installer task, but the generated vhosts (`buildGatekeeperVhost()`) do not currently include `proxy_cache` directives in the internal location block. Authorization caching currently relies on the Gatekeeper's in-memory session cache (30-second TTL). The nginx cache zone is available for future use if nginx-level caching is needed.

## mTLS Snippet Pattern

The mTLS configuration is shared across panel vhosts via an nginx snippet:

**File:** `/etc/nginx/snippets/lamalibre-lamaste-mtls.conf`

```nginx
ssl_client_certificate /etc/lamalibre/lamaste/pki/ca.crt;
ssl_verify_client optional;
```

Included with `include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf;` in any vhost that requires client certificate verification.

**What `ssl_verify_client optional` does:**

- During the TLS handshake, nginx requests a client certificate from the browser
- The browser presents the imported `client.p12` certificate (or sends no certificate)
- nginx verifies the certificate was signed by the CA at `/etc/lamalibre/lamaste/pki/ca.crt`
- If verification succeeds: `$ssl_client_verify` is set to `SUCCESS`
- If no certificate is sent or verification fails: the TLS handshake still completes, but `$ssl_client_verify` is not `SUCCESS`

**Location-level mTLS enforcement:**

Protected locations (`/`, `/api`) enforce mTLS explicitly:

```nginx
if ($ssl_client_verify != SUCCESS) { return 496; }
```

Public locations (`/api/enroll`, `/api/invite/`, which writes `Host 127.0.0.1`: a client's own `Host` must not pass for a sign-in host, the only host that answers a delegated token) skip the mTLS check and clear cert headers to prevent spoofing:

```nginx
location /api/enroll {
    proxy_set_header X-SSL-Client-Verify "";
    proxy_set_header X-SSL-Client-DN "";
    proxy_set_header X-SSL-Client-Serial "";
    # ... proxy_pass to lamalibre-lamaste-serverd
    limit_req zone=enroll burst=5 nodelay;
}
```

The `/api/enroll` endpoint is rate-limited (`limit_req zone=enroll burst=5 nodelay`) to prevent brute-force token attempts. The `enroll` zone is defined in the `http` block.

This design allows the panel vhosts to serve both mTLS-protected and public endpoints on the same port, while keeping the security boundary at the location level.

## Write-With-Rollback Pattern

All vhost modifications in the Panel Server follow a safe write-with-rollback sequence, implemented once in `safeWriteVhost()` in `packages/server/daemon/src/lib/nginx.js` and used by tunnel, static site, agent panel and core vhosts. The panel cannot write `/etc/nginx` itself: every file operation is a call to the root-owned helper `sudo /usr/local/sbin/lamaste-priv nginx-site <action> <name>`, with the vhost text on stdin.

```
┌──────────────────────────────────────────────────────┐
│ 1. Backup existing vhost (if any)                     │
│    lamaste-priv nginx-site backup <name>              │
├──────────────────────────────────────────────────────┤
│ 2. Install the new vhost (text on stdin)              │
│    lamaste-priv nginx-site write <name>               │
│    → validated against the allow-list, then written   │
│      atomically to sites-available/<name> (0644)      │
├──────────────────────────────────────────────────────┤
│ 3. Enable (or disable) the site                       │
│    lamaste-priv nginx-site enable|disable <name>      │
├──────────────────────────────────────────────────────┤
│ 4. Test configuration                                 │
│    sudo nginx -t                                      │
│    ├── Success → continue to step 5                   │
│    └── Failure → rollback                             │
│        If backup exists: nginx-site restore <name>    │
│        If no backup:     nginx-site remove <name>     │
│        Restore the previous enabled/disabled state    │
│        Throw error with nginx -t output               │
├──────────────────────────────────────────────────────┤
│ 5. Reload nginx                                       │
│    sudo systemctl reload nginx                        │
├──────────────────────────────────────────────────────┤
│ 6. Clean up backup                                    │
│    lamaste-priv nginx-site discard-backup <name>      │
└──────────────────────────────────────────────────────┘
```

**Why this matters:** A bad vhost configuration can prevent nginx from reloading, breaking all sites on the server. The `nginx -t` test catches syntax errors and missing certificate files before the reload. The rollback ensures the previous working configuration — file and link state — is restored if the test fails. Any other error (including a vhost `lamaste-priv` refuses) triggers the same rollback.

Removing a vhost is `lamaste-priv nginx-site remove <name>` (the file, its `sites-enabled` link and its backup).

### Vhost allow-list

nginx's master process runs as root and opens the files a configuration names — `access_log /etc/cron.d/x` with a crafted `log_format` would be a root shell for whoever controls the panel. `lamaste-priv` therefore installs a vhost only if:

- its **name** is one the panel manages: `lamalibre-lamaste-panel-domain`, `-auth`, `-tunnel`, `-app-<subdomain>`, `-agent-panel-<label>` or `-site-<uuid>`. `lamalibre-lamaste-panel-ip` (written by the installer) may only be enabled or disabled — which is how panel 2FA turns the IP vhost off;
- every **directive** is on the allow-list for its context, with arguments that cannot name a file outside what Lamaste serves:

| Context    | Allowed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| top level  | `server`, `map` (plain `key value;` entries, no `include`), `limit_req_zone`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `server`   | `listen 443` / `[::]:443` with optional `ssl` / `http2`; `server_name` (hostnames); `access_log` exactly `/var/log/nginx/access.log lamaste_noquery` (that file, that format, no other parameter); `ssl_certificate(_key)` only `/etc/letsencrypt/live/<name>/{fullchain,privkey}.pem`; `include` only `/etc/nginx/snippets/lamalibre-lamaste-*.conf`; `root` only under `/var/www/lamaste/`; `auth_request` only a URI of the server or `off`; `ssl_protocols`, `ssl_ciphers`, `ssl_prefer_server_ciphers`, `client_max_body_size`, `index`, `add_header`, `proxy_set_header`, `error_page`, `return`, `rewrite`, `location` (a path, or a named location `@name`)       |
| `location` | `access_log off` only; `proxy_pass` only `http://127.0.0.1:<port>[/path]`; `root` / `alias` only under `/var/www/lamaste/`; `proxy_set_header`, `proxy_http_version`, `proxy_read_timeout`, `proxy_send_timeout`, `proxy_buffers`, `proxy_next_upstream`, `proxy_pass_request_body`, `auth_request`, `auth_request_set`, `limit_req`, `try_files` (the last argument may name a location, `@name`), `index`, `add_header`, `error_page`, `client_max_body_size`, `internal`, `return`, `rewrite`, `sub_filter` (exactly two strings of 1–512 bytes, neither naming a variable — nginx expands `$name` in both), `sub_filter_once` (`on` / `off`), `if`, nested `location` |
| `if`       | `return`, `rewrite`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Port 80 is not allowed: it belongs to the installer's HTTPS redirect and to certbot's HTTP-01 challenges. Backslashes, `${`, control characters and non-ASCII text outside comments are refused rather than interpreted (a quoted string, single or double, is read as nginx reads it: it may carry the other quote and must be followed by a space or a delimiter), as is any directive not listed — including ones nginx would accept (`log_format` anywhere, `access_log` to another file, in another format or with `buffer=` / `if=`, `ssl_*` files elsewhere, `proxy_pass` to another host, ...). The relay's format is defined once, by the installer, at http level. A refused `write` fails with `nginx site write failed for <name>: lamaste-priv: vhost line <n>: ...` and leaves the previous vhost in place.

Adding a directive to a generator therefore means adding it to the allow-list in `packages/provisioners/server/scripts/lamaste-priv` too. `npm test` checks both sides: `packages/server/daemon/test/nginx-vhosts.test.js` runs every generator's output through the allow-list, and `packages/provisioners/server/test/lamaste-priv.test.js` covers the refusals.

## Forward Auth Block

The Authelia forward auth integration uses nginx's `auth_request` module. Protected static sites call Authelia directly as shown below; `restricted` and `authenticated` tunnels send the same subrequest to Gatekeeper (`127.0.0.1:9294/authz/tunnel/<fqdn>`), which validates the Authelia session and, for restricted tunnels, the grant (sections 8 and 9). Here is the flow:

```
1. User requests https://myapp.example.com/page
   │
2. nginx sends internal subrequest to /internal/lamaste/authz
   │  ├── proxy_pass → http://127.0.0.1:9091/api/authz/auth-request
   │  ├── Sends X-Original-URL (https://myapp.example.com/page — the vhost's
   │  │   own hostname, never the client's Host header, and the path
   │  │   without its query: $lamaste_request_path), X-Original-Method
   │  └── Strips request body (Content-Length: "")
   │
3. Authelia checks the session cookie
   │  ├── Valid session → 200 + user info headers
   │  └── No session → 401 + Location header with redirect URL
   │
4. nginx processes auth_request result
   │  ├── 200 → Extract user info headers (auth_request_set)
   │  │         Set Remote-User, Remote-Groups, etc.
   │  │         Proxy to tunneled app at 127.0.0.1:<port>
   │  │
   │  └── 401 → error_page 401 = /internal/lamaste/sign-in
   │            → Gatekeeper /authz/sign-in/<domain>/<fqdn> answers 302 to
   │              https://auth.<domain>/?rd=<the whole URL, query included>
   │
5. After Authelia login (TOTP verified):
   │  Authelia sets session cookie on the domain
   │  Redirects back to original URL
   │  Step 3 succeeds on retry
```

The forward auth pattern means the tunneled app never needs to implement authentication. It receives pre-verified user identity via HTTP headers.

## WebSocket Upgrade Support

WebSocket support requires specific nginx configuration:

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

These directives are applied in:

- **Panel vhosts** (`/api` location) — for provisioning progress stream and live log streaming
- **Tunnel vhost** — for Chisel WebSocket transport
- **App vhosts** (`/` location) — for tunneled apps that use WebSocket

The 24-hour timeout (`proxy_read_timeout 86400s`) is set on tunnel and app vhosts to prevent nginx from closing long-lived WebSocket connections.

## Directory Structure

```
/etc/nginx/
├── nginx.conf                          ← Default nginx config (not modified by Lamaste)
├── conf.d/
│   ├── lamalibre-lamaste-backend-cookie.conf  ← http-level map: $lamaste_backend_cookie (installer, redeploy)
│   └── lamalibre-lamaste-request-privacy.conf ← http-level: $lamaste_request_path, log format lamaste_noquery (installer, redeploy)
├── sites-available/
│   ├── lamalibre-lamaste-http-redirect         ← :80 catch-all → HTTPS (created by installer)
│   ├── lamalibre-lamaste-panel-ip              ← IP:9292 panel access (created by installer)
│   ├── lamalibre-lamaste-panel-domain          ← panel.<domain> (created during onboarding)
│   ├── lamalibre-lamaste-auth        ← auth.<domain> (created during onboarding)
│   ├── lamalibre-lamaste-tunnel      ← tunnel.<domain> (created during onboarding)
│   ├── lamalibre-lamaste-app-myapp   ← <app>.<domain> (created per tunnel)
│   └── lamalibre-lamaste-site-<uuid> ← <site>.<domain> (created per static site)
├── sites-enabled/
│   ├── lamalibre-lamaste-http-redirect → ../sites-available/lamalibre-lamaste-http-redirect
│   ├── lamalibre-lamaste-panel-ip → ../sites-available/lamalibre-lamaste-panel-ip
│   ├── lamalibre-lamaste-panel-domain → ../sites-available/lamalibre-lamaste-panel-domain
│   ├── lamalibre-lamaste-auth → ../sites-available/lamalibre-lamaste-auth
│   ├── lamalibre-lamaste-tunnel → ../sites-available/lamalibre-lamaste-tunnel
│   ├── lamalibre-lamaste-app-myapp → ../sites-available/lamalibre-lamaste-app-myapp
│   └── lamalibre-lamaste-site-<uuid> → ../sites-available/lamalibre-lamaste-site-<uuid>
└── snippets/
    ├── lamalibre-lamaste-mtls.conf             ← Shared mTLS client cert verification
    └── lamalibre-lamaste-authz-cache.conf      ← Gatekeeper proxy_cache zone definition
```

All Lamaste-managed files are prefixed with `lamalibre-lamaste-` to distinguish them from other nginx configurations on the system. The installer writes its own files as root; the panel's vhosts (everything created during onboarding and at runtime, including `lamalibre-lamaste-agent-panel-<label>`) are installed through `lamaste-priv`.

## Vhost Lifecycle

### Created by the Installer

| Vhost                             | When                   | Removed                 |
| --------------------------------- | ---------------------- | ----------------------- |
| `lamalibre-lamaste-panel-ip`      | Installation           | Never (fallback access) |
| `lamalibre-lamaste-http-redirect` | Installation, redeploy | Uninstall               |
| `lamalibre-lamaste-https-default` | Installation, redeploy | Uninstall               |

Beside them the installer writes the http-level map `conf.d/lamalibre-lamaste-backend-cookie.conf` — on a fresh install with nginx's configuration, on every redeploy as the first step ([The backend cookie map](#the-backend-cookie-map)) — and `conf.d/lamalibre-lamaste-request-privacy.conf` — on a fresh install before the IP panel vhost, on every redeploy right after the map ([Access logging and queries](#access-logging-and-queries)); `lamaste-server uninstall` removes both (`conf.d/lamalibre-lamaste-*`) after the sites that use them.

`lamalibre-lamaste-http-redirect` is the port-80 catch-all:

```nginx
# Managed by Lamaste — plain HTTP is redirected to HTTPS.
server {
    listen 80 default_server;
    access_log /var/log/nginx/access.log lamaste_noquery;
    server_name _;
    return 301 https://$host$request_uri;
}
```

Without it nothing listens on port 80 and `http://` links to the relay's hostnames are refused. It does not interfere with Let's Encrypt: for an HTTP-01 challenge (`certbot certonly --nginx` and renewals) certbot's nginx plugin clones this default server block for the name being validated, answers the challenge path ahead of the redirect, and restores the file afterwards. This was verified on Ubuntu 24.04 (nginx 1.24, certbot 2.9) for new names, names that already have a 443 block, multi-name lineages and forced renewals. The installer tests the file with `nginx -t` and restores the previous state on failure; if another site already owns port 80's `default_server`, the step is skipped — not fatal — and the relay works without the redirect.

`lamalibre-lamaste-https-default` is the port-443 catch-all (4.14.1):

```nginx
# Managed by Lamaste — a hostname no site serves is refused at the TLS handshake.
server {
    listen 443 ssl default_server;
    access_log /var/log/nginx/access.log lamaste_noquery;
    server_name _;
    ssl_reject_handshake on;
    return 444;
}
```

Without it, nginx answers a hostname that no server block names with its first 443 server. That happens for a typo under a wildcard DNS record, or for any name pointed at the relay, and the client gets that site's certificate and its sign-in redirect. The catch-all listens exactly as the relay's vhosts do (`listen 443 ssl;`, IPv4, no `http2`), holds no certificate, and fails the handshake for every name no site serves. It also carries their TLS settings (core `RELAY_TLS_DIRECTIVES`): nginx settles the protocol version and the cipher list with the socket's default server before SNI picks a site, so the default server's settings are every name's floor. serverd's `nginx-vhosts.test.js` holds every generator to the same `listen` and TLS lines, and `lamaste-priv` accepts only `listen 443`. When nginx refuses the catch-all because another site owns the 443 default server, the panel raises it: an admin notification, an audit entry and a warning on the Dashboard. A client without SNI is refused too; the panel at the relay's IP address is on 9292. No other site can take the default: `lamaste-priv` refuses `default_server` and `ssl_reject_handshake` in any vhost the panel writes, and refuses both catch-alls' names for every action. Port 80 is unchanged. Its redirect sends an unknown name to `https://` on the same name, which this site then refuses, and it stays the default server that certbot clones for HTTP-01. Like the redirect, it is installed with `nginx -t` and the previous state restored on failure. It is skipped, not fatal, when another site already owns port 443's default server, because that site, not one of the relay's, then answers unknown names.

### Created During Onboarding

| Vhost                            | When                | Removed                      |
| -------------------------------- | ------------------- | ---------------------------- |
| `lamalibre-lamaste-panel-domain` | Provisioning step 4 | Never (primary panel access) |
| `lamalibre-lamaste-auth`         | Provisioning step 4 | Never (auth portal)          |
| `lamalibre-lamaste-tunnel`       | Provisioning step 4 | Never (tunnel endpoint)      |

### Created/Removed at Runtime

| Vhost                           | Created           | Removed                 |
| ------------------------------- | ----------------- | ----------------------- |
| `lamalibre-lamaste-app-<name>`  | POST /api/tunnels | DELETE /api/tunnels/:id |
| `lamalibre-lamaste-site-<uuid>` | POST /api/sites   | DELETE /api/sites/:id   |

`PATCH /api/tunnels/:id` removes or restores the `sites-enabled` symlink when a tunnel is disabled or enabled (the file in `sites-available` is kept), and re-renders the vhost in place when `accessMode` or `maxBodySizeMb` changes. `PATCH /api/sites/:id` re-renders a site vhost when `spaMode`, `autheliaProtected` or `aliases` change.

### Rewritten at Startup

A vhost is written when its tunnel or site is created or changed, so a generator change does not reach existing vhosts by itself. At startup, once onboarding is complete, the panel (`lib/vhost-reconcile.js`) renders installed vhosts again and rewrites each one whose text differs through the write-with-rollback pattern, on the certificate directory the installed file names (a wildcard certificate stays a wildcard certificate). A rewrite never links a vhost that is not linked now; a disabled tunnel's vhost is unlinked:

- **Before it listens:** the domain panel vhost (`lamalibre-lamaste-panel-domain`), chisel's (`lamalibre-lamaste-tunnel`, written otherwise only at onboarding), every active domain's auth portal (`lamalibre-lamaste-auth-<domain>`, with the domain's brand as its record says — the theme and the logo switch) and every static site, from `sites.json` and the domain. Site changes take no lock, so this runs while none can arrive.
- **Once it listens**, under the tunnel lock: every agent-panel, app and plugin tunnel, from `tunnels.json` — the stored access mode (`restricted` when absent, as Gatekeeper reads it), the plugin route, the body limit only when the tunnel has one, and the user-surface locations of the bound routes it serves now. The same reconcile, limited to the tunnels a route is bound to, runs whenever whether that route is served can change: the plugin's approval, update or revert, hosting and unhosting, uninstall. After listen because a rewritten agent-panel vhost asks the panel about every request.

- **Plugins' web surfaces** (plugin-owned sites): once plugins and hostings can be read (`reconcileWebSurfaces`), each owned site's vhost brought in line the same way.

The installer's own sites — the IP panel vhost, the port-80 redirect, the 443 catch-all — are not the panel's to write; `create-lamaste`'s redeploy refreshes them when their text differs. Together that is how the vhosts of an upgraded relay start logging the path rather than the query ([Access logging and queries](#access-logging-and-queries)) — each vhost the panel can render from its state, each installer site whose refresh succeeds; any enabled vhost still without it is raised to the administrators by name — and how vhosts written before 4.3 start forwarding relay assertions (agent-panel and plugin tunnels) and start naming their own hostname to Gatekeeper and Authelia (see [above](#authorization-subrequests-name-their-own-hostname)). A rewrite never adds or removes authentication: a tunnel or site vhost whose `auth_request` disagrees with its state (a public vhost for a restricted tunnel, say) is logged and left alone until the tunnel or site is reconfigured — the agent-panel vhost, which gains the panel's `auth_request` beside its mTLS check, is the exception. Missing vhosts are logged (a site still waiting for its certificate has none yet); a failed rewrite restores the previous file and the others still run.

A tunnel vhost left as it was fails closed: Gatekeeper refuses its `/authz/check` subrequests, so the tunnel answers 403 until it is rewritten. A static site or auth portal vhost left as it was still names the client's `Host` to Authelia. A vhost left as it was also keeps nginx's combined access log, queries included (`logsQueries` in that log line). After an upgrade, check the panel's startup log for `Left tunnel vhosts as they are`, `Left site vhosts as they are` and `Failed to rewrite … vhost`, and the notification naming vhosts without the relay's access log; fix what they name (a failing `nginx -t`, a missing certificate) and restart `lamalibre-lamaste-serverd`.

## Key Files

| File                                                       | Role                                                                                              |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `packages/provisioners/server/src/tasks/nginx.js`          | Installer: self-signed cert, mTLS snippet, IP vhost, port-80 redirect                             |
| `packages/provisioners/server/src/lib/http-redirect.js`    | Installs/refreshes the port-80 redirect site (installer and redeploy)                             |
| `packages/provisioners/server/src/lib/backend-cookie.js`   | Installs/refreshes the backend cookie map (installer and redeploy), `nginx -t` with rollback      |
| `packages/provisioners/server/src/lib/request-privacy.js`  | Installs/refreshes the request-privacy file (installer and redeploy), `nginx -t` with rollback    |
| `packages/core/lib/src/request-privacy.ts`                 | The access-log directive and format, `$lamaste_request_path`, the file's text                     |
| `/etc/nginx/conf.d/lamalibre-lamaste-request-privacy.conf` | Defines `$lamaste_request_path` and the log format `lamaste_noquery`                              |
| `packages/core/lib/src/authelia-session.ts`                | The session cookie's name, the map's text (`renderBackendCookieMap`), Gatekeeper's reader         |
| `/etc/nginx/conf.d/lamalibre-lamaste-backend-cookie.conf`  | Defines `$lamaste_backend_cookie`: the browser's cookies without `authelia_session`               |
| `packages/server/daemon/src/lib/nginx.js`                  | Runtime: vhost generation, write-with-rollback, enable/disable/reload                             |
| `packages/provisioners/server/scripts/lamaste-priv`        | Root helper (`/usr/local/sbin/lamaste-priv`): site names, vhost allow-list, install/enable/remove |
| `/etc/nginx/snippets/lamalibre-lamaste-mtls.conf`          | Shared mTLS snippet                                                                               |
| `/etc/nginx/snippets/lamalibre-lamaste-authz-cache.conf`   | Gatekeeper proxy_cache zone definition                                                            |
| `/etc/nginx/sites-available/lamalibre-lamaste-*`           | Vhost configuration files                                                                         |
| `/etc/nginx/sites-enabled/lamalibre-lamaste-*`             | Symlinks to enabled vhosts                                                                        |

## Design Decisions

### Why port 9292 for IP-based access?

Port 9292 is above the privileged port range (no root needed to listen) and is unlikely to conflict with other services. It is deliberately different from port 443 to ensure the IP-based fallback always works, even if domain-based HTTPS on 443 is misconfigured.

### Why self-signed certificates for IP access?

Let's Encrypt cannot issue certificates for IP addresses. A self-signed certificate provides encryption for the connection, even though the browser shows a warning. The mTLS client certificate is the real security mechanism — it proves the caller's identity regardless of the server certificate.

### Why include the mTLS snippet instead of inline?

The mTLS configuration (two lines) is identical across panel vhosts. An nginx snippet avoids duplication and ensures that if the CA certificate path changes, it only needs to be updated in one place. This is especially important because the IP vhost is created by the installer and the domain vhost is created by the Panel Server — they must stay in sync.

### Why error pages 495/496 for certificate help?

nginx emits error 495 when no client certificate is provided and 496 when the certificate is invalid. These are nginx-specific error codes (not standard HTTP). By mapping them to a static HTML page with import instructions, visitors who forgot to import their certificate see helpful guidance instead of a cryptic "400 Bad Request".

### Why 24-hour WebSocket timeouts?

Chisel tunnel connections and some app WebSocket connections are long-lived. nginx's default `proxy_read_timeout` of 60 seconds would close these connections, causing tunnel drops. The 24-hour timeout is effectively "never timeout" for practical purposes, while still allowing nginx to reclaim resources from genuinely dead connections.

A plugin's user-surface locations are the exception: one hour, the longest the panel lets a user-surface response live. A response that outlived its user's access — an event stream left open after the user was disabled — is what the bound is there to stop; the panel also ends such a response within seconds of the change.

### Why a body limit at one location only?

Every panel route but one takes small JSON bodies, which Fastify limits itself behind nginx (1 MiB by default, less on routes that set their own). The exception is the static site upload, a multipart request of whole files: the panel's parser allows 50 MiB a file and counts no total, so the request needs a limit of its own, and nginx is where a request is refused before it is buffered and handed to the panel. Raising `client_max_body_size` for all of `/api` would let every route's request reach that size at nginx; a location for the upload route keeps the rest at 1 MiB. 64 MiB is above the file limit with room for multipart framing, so any file the panel accepts fits a request of its own — the uploaders (the panel's file browser, `lamaste-agent deploy`) split a larger selection into requests with `planSiteUploadBatches`.

### Why a root helper for nginx operations?

The Panel Server runs as the `lamaste` user, not root. Writing to `/etc/nginx/sites-available/` and reloading nginx require root privileges. Instead of running the Panel Server as root, Lamaste allows the `lamaste` user a few fixed command lines (`nginx -t`, `systemctl reload nginx`, ...) and the root-owned `lamaste-priv` helper, which accepts only the panel's own site names and only vhosts built from the allow-listed directives above. Earlier versions used sudoers rules with wildcards (`mv /tmp/nginx-* /etc/nginx/sites-available/*`); a sudoers `*` also matches spaces, so such a rule accepted extra arguments, and even an exact rule would have let the panel install any nginx configuration — which nginx's root master process would act on. Certbot is reached only through the root-owned `/usr/local/sbin/lamaste-certbot` wrapper, which validates hostnames and email and runs certbot with a fixed argument vector. See [Security Model](../01-concepts/security-model.md#privilege-boundary).
