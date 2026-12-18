/**
 * lamaste-priv's vhost allow-list and site-name rules. nginx opens the files
 * a vhost names as root, so every vhost the helper accepts must be unable to
 * name a file outside the paths Lamaste serves. The generators' side (every
 * vhost the panel writes is accepted) is tested in
 * packages/server/daemon/test/nginx-vhosts.test.js.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const priv = require(fileURLToPath(new URL('../scripts/lamaste-priv', import.meta.url)));
const { validateVhost, assertSiteName } = priv;

const server = (inner) => `server {\n listen 443 ssl;\n server_name a.example.com;\n${inner}\n}\n`;
const location = (inner) => server(` location / {\n${inner}\n }`);

const refused = {
  'access_log to a file': server(' access_log /etc/cron.d/x;'),
  'access_log to a file in a location': location('  access_log /etc/cron.d/x;'),
  'access_log off at server level': server(' access_log off;'),
  'access_log off with a format': location('  access_log off combined;'),
  'proxy_hide_header at server level': server(' proxy_hide_header WWW-Authenticate;'),
  'proxy_hide_header with two names': location('  proxy_hide_header WWW-Authenticate X-A;'),
  'proxy_hide_header naming a variable': location('  proxy_hide_header $x;'),
  'proxy_request_buffering at server level': server(' proxy_request_buffering off;'),
  'proxy_request_buffering with another value': location('  proxy_request_buffering $x;'),
  'client_body_timeout with a variable': location('  client_body_timeout $x;'),
  'client_body_timeout with two values': location('  client_body_timeout 30s 40s;'),
  'log_format at http level': "log_format x '$request';\n" + server(''),
  error_log: server(' error_log /etc/cron.d/x;'),
  'include of an arbitrary file': server(' include /etc/shadow;'),
  'include traversing out of snippets': server(
    ' include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf/../../../shadow;',
  ),
  'quoted directive name': server(' "access_log" /tmp/x;'),
  'single-quoted include': server(" 'include' /etc/shadow;"),
  'include inside map': 'map $a $b {\n include /etc/shadow;\n}\n',
  'block inside map': 'map $a $b {\n default { }\n}\n',
  'ssl key outside letsencrypt': server(' ssl_certificate_key /etc/shadow;'),
  'ssl key traversal': server(
    ' ssl_certificate_key /etc/letsencrypt/live/../../shadow/privkey.pem;',
  ),
  'root outside the web root': server(' root /etc;'),
  'root traversal': server(' root /var/www/lamaste/../../../etc;'),
  'alias with a variable': location('  alias /var/www/lamaste/$1;'),
  'proxy_pass to a unix socket': location('  proxy_pass http://unix:/run/docker.sock:;'),
  'proxy_pass off-host': location('  proxy_pass http://10.0.0.1:80;'),
  client_body_temp_path: server(' client_body_temp_path /etc/sudoers.d;'),
  proxy_cache_path: 'proxy_cache_path /etc/x keys_zone=z:1m;\n' + server(''),
  'listen on port 80': 'server {\n listen 80;\n server_name a.example.com;\n}\n',
  // The installer's HTTPS catch-all owns port 443's default server.
  'listen 443 as the default server': server('').replace(
    'listen 443 ssl;',
    'listen 443 ssl default_server;',
  ),
  'listen 443 as the default server, IPv6': server('').replace(
    'listen 443 ssl;',
    'listen [::]:443 ssl default_server;',
  ),
  ssl_reject_handshake: server(' ssl_reject_handshake on;'),
  'listen on IPv6': server('').replace('listen 443 ssl;', 'listen [::]:443 ssl;'),
  'listen on a unix socket': 'server {\n listen unix:/etc/x;\n}\n',
  backslash: server(String.raw` add_header X a\;access_log;`),
  'dollar-brace variable': server(' add_header X ${x};'),
  load_module: 'load_module /tmp/x.so;\n',
  'http block': 'http {\n}\n',
  'if at server level': server(' if ($a) { return 403; }'),
  'proxy_pass inside if': location('  if ($a) { proxy_pass http://127.0.0.1:1; }'),
  'include inside location': location('  include /etc/shadow;'),
  'unknown module directive': location('  perl Foo::handler;'),
  'unterminated string': server(' add_header X "abc'),
  'missing closing brace': 'server {\n listen 443 ssl;\n',
  'extra closing brace': server('') + '}\n',
  'non-ASCII token': server(' add_header X é;'),
  'quote inside a word': server(' add_header X a"b;'),
  ssl_stapling_file: server(' ssl_stapling_file /etc/shadow;'),
  'no directives': '# only a comment\n',
  'server-level auth_request naming a file': server(' auth_request /etc/shadow x;'),
  'server-level auth_request to a URL': server(' auth_request http://10.0.0.1/;'),
  'named location with odd characters': server(' location @a.b { return 404; }'),
  'named location as a non-final try_files argument': location('  try_files @x $uri;'),
  'try_files to a named location with a path': location('  try_files $uri @x/../y;'),
  'types at server level': server(' types { text/html html; }'),
  'include inside types': location('  types { include /etc/nginx/mime.types; }'),
  'block inside types': location('  types { text/html { } }'),
  'types entry without a media type': location('  types { html htm; }'),
  'types entry with a dotted extension': location('  types { text/html .html; }'),
  'types entry with no extension': location('  types { text/html; }'),
  'default_type naming a file': location('  default_type /etc/shadow;'),
  'default_type at server level': server(' default_type application/json;'),
  'sub_filter with one argument': location('  sub_filter \'data-theme="light"\';'),
  'sub_filter with three arguments': location("  sub_filter 'a' 'b' 'c';"),
  'sub_filter with an empty string': location("  sub_filter '' 'b';"),
  'sub_filter with an argument over 512 bytes': location(`  sub_filter 'a' '${'b'.repeat(513)}';`),
  'sub_filter with a newline inside an argument': location("  sub_filter 'a\nb' 'c';"),
  'sub_filter with a variable in the string': location("  sub_filter '$host' 'x';"),
  'sub_filter with a variable in the replacement': location(
    "  sub_filter '</head>' '$http_cookie';",
  ),
  'sub_filter with a backslash escape': location(String.raw`  sub_filter '</head>' '\x3c';`),
  'sub_filter at server level': server(" sub_filter 'a' 'b';"),
  'sub_filter_once with an unknown value': location('  sub_filter_once maybe;'),
  sub_filter_types: location('  sub_filter_types text/css;'),
  sub_filter_last_modified: location('  sub_filter_last_modified on;'),
  'single-quoted string followed by a character': location("  sub_filter 'a'b 'c';"),
  'access_log syslog in a location': location('  access_log syslog:server=127.0.0.1;'),
  'the relay access log to another file': server(
    ' access_log /var/log/nginx/other.log lamaste_noquery;',
  ),
  'the relay access log in another format': server(
    ' access_log /var/log/nginx/access.log combined;',
  ),
  'the relay access log in the default format': server(' access_log /var/log/nginx/access.log;'),
  'the relay access log with a buffer': server(
    ' access_log /var/log/nginx/access.log lamaste_noquery buffer=32k;',
  ),
  'the relay access log with a condition': server(
    ' access_log /var/log/nginx/access.log lamaste_noquery if=$x;',
  ),
  'the relay access log through a traversal': server(
    ' access_log /var/log/nginx/../nginx/access.log lamaste_noquery;',
  ),
  'the relay access log in a location': location(
    '  access_log /var/log/nginx/access.log lamaste_noquery;',
  ),
  'the relay access log at http level':
    'access_log /var/log/nginx/access.log lamaste_noquery;\n' + server(''),
  'log_format in a server': server(" log_format lamaste_noquery '$request';"),
  'log_format in a location': location("  log_format lamaste_noquery '$request';"),
};

for (const [name, text] of Object.entries(refused)) {
  test(`refuses a vhost with ${name}`, () => {
    assert.throws(() => validateVhost(text));
  });
}

/** The variables of create-lamaste's http-level files are never a vhost's to set. */
const settingRootVariable = {
  'a map onto $lamaste_request_path':
    'map $request_uri $lamaste_request_path {\n default $request_uri;\n}\n' + server(''),
  'a map onto $lamaste_backend_cookie':
    'map $http_cookie $lamaste_backend_cookie {\n default $http_cookie;\n}\n' + server(''),
  'a map onto a $lamaste_ variable in another case':
    'map $request_uri $LAMASTE_request_path {\n default $request_uri;\n}\n' + server(''),
  'auth_request_set of $lamaste_request_path': location(
    '  auth_request_set $lamaste_request_path $upstream_http_x;',
  ),
  'auth_request_set of any $lamaste_ variable': location(
    '  auth_request_set $lamaste_anything $upstream_http_x;',
  ),
  'a named capture in a location': server(
    ' location ~ ^/(?<lamaste_request_path>.*)$ {\n  return 204;\n }',
  ),
  'a Python-style named capture in a location': server(
    ' location ~ ^/(?P<lamaste_request_path>.*)$ {\n  return 204;\n }',
  ),
  'a quoted named capture in an if': location(
    '  if ($request_uri ~ "^(?\'lamaste_request_path\'[^?]*)" ) {\n   return 204;\n  }',
  ),
  'a named capture in a rewrite': location('  rewrite ^/(?<lamaste_request_path>.*)$ /x last;'),
  'a named capture in a map key':
    'map $request_uri $other {\n "~^(?<lamaste_request_path>[^?]*)" $1;\n}\n' + server(''),
};

for (const [name, text] of Object.entries(settingRootVariable)) {
  test(`refuses a vhost with ${name}`, () => {
    assert.throws(() => validateVhost(text), /a vhost may not set a \$lamaste_ variable/);
  });
}

test('accepts a minimal TLS proxy vhost, comments with any text included', () => {
  validateVhost(
    `# Managed by Lamaste — généré\nserver {\n listen 443 ssl;\n server_name a.example.com;\n` +
      ` ssl_certificate /etc/letsencrypt/live/a.example.com/fullchain.pem;\n` +
      ` ssl_certificate_key /etc/letsencrypt/live/a.example.com/privkey.pem;\n` +
      ` location / {\n  proxy_set_header Host $host;\n  proxy_pass http://127.0.0.1:20010;\n }\n}\n`,
  );
});

test('accepts access_log off in a location — and nothing else of it', () => {
  validateVhost(location('  access_log off;\n  proxy_pass http://127.0.0.1:3100;'));
});

test('a vhost may read the root-defined $lamaste_ variables and set its own others', () => {
  validateVhost(
    'map $request_uri $site_path {\n "~^(?<site_part>[^?]*)" $site_part;\n}\n' +
      location(
        '  auth_request_set $user_surface_refusal $upstream_http_x_lamalibre_refusal;\n' +
          '  proxy_set_header X-Original-URL https://a.example.com$lamaste_request_path;\n' +
          '  proxy_set_header Cookie $lamaste_backend_cookie;\n' +
          '  proxy_pass http://127.0.0.1:3100;',
      ),
  );
});

test('accepts the relay access log at server level — that file, that format, nothing more', () => {
  validateVhost(
    server(
      ' access_log /var/log/nginx/access.log lamaste_noquery;\n' +
        ' location / {\n  access_log off;\n  proxy_pass http://127.0.0.1:3100;\n }',
    ),
  );
});

test('accepts the content types of a web surface in a location', () => {
  validateVhost(
    location(
      '  types {\n   text/javascript js mjs;\n   application/manifest+json webmanifest;\n   image/svg+xml svg;\n  }',
    ),
  );
});

test('accepts a user surface’s JSON refusal: a media type and a fixed body', () => {
  validateVhost(
    location(
      '  internal;\n  default_type application/json;\n' +
        '  if ($user_surface_refusal = not_a_member) {\n   return 403 \'{"error":"not_a_member"}\';\n  }\n' +
        '  return 403 \'{"error":"forbidden"}\';',
    ),
  );
});

test('accepts a native app’s locations: no access log, an alias under the web root, a bearer refusal', () => {
  validateVhost(
    server(
      ' location = /.well-known/apple-app-site-association {\n  auth_request off;\n' +
        '  alias /var/www/lamaste/native/app.example.com/apple-app-site-association;\n' +
        '  default_type application/json;\n }\n' +
        ' location = /oauth/callback {\n  auth_request off;\n  access_log off;\n' +
        '  if ($request_method !~ ^(GET|HEAD)$) {\n   return 405;\n  }\n' +
        '  alias /var/www/lamaste/native/app.example.com/redirect.html;\n  default_type text/html;\n }\n' +
        ' location = /internal/lamaste/user-surface-invalid-token {\n  internal;\n' +
        '  add_header WWW-Authenticate \'Bearer error="invalid_token"\' always;\n' +
        '  return 401 \'{"error":"invalid_token"}\';\n }\n' +
        ' location = /internal/lamaste/user-surface-401 {\n' +
        '  if ($user_surface_refusal = invalid_token) {\n   rewrite ^ /internal/lamaste/user-surface-invalid-token last;\n  }\n }',
    ),
  );
});

test('accepts a host’s Protected Resource Metadata and the bearer refusal that names it (RFC 9728)', () => {
  const metadata =
    ' location = /.well-known/oauth-protected-resource {\n  auth_request off;\n' +
    '  alias /var/www/lamaste/native/app.example.com/oauth-protected-resource.json;\n' +
    '  default_type application/json;\n' +
    '  add_header Cache-Control "max-age=300" always;\n' +
    '  add_header X-Content-Type-Options "nosniff" always;\n }\n';
  // A desktop-only host: the document alone
  validateVhost(server(metadata));
  validateVhost(
    server(
      metadata +
        ' location = /internal/lamaste/user-surface-invalid-token {\n  internal;\n' +
        '  add_header WWW-Authenticate \'Bearer error="invalid_token", resource_metadata="https://app.example.com/.well-known/oauth-protected-resource"\' always;\n' +
        '  return 401 \'{"error":"invalid_token"}\';\n }',
    ),
  );
  // The document is a file under the web root, never anywhere else
  assert.throws(() =>
    validateVhost(
      server(
        ' location = /.well-known/oauth-protected-resource {\n  auth_request off;\n' +
          '  alias /etc/lamalibre/lamaste/native-apps.json;\n }',
      ),
    ),
  );
  assert.throws(() =>
    validateVhost(
      server(
        ' location = /.well-known/oauth-protected-resource {\n' +
          '  alias /var/www/lamaste/native/../../../../etc/shadow;\n }',
      ),
    ),
  );
});

test('accepts an unbuffered request in a location: a user surface streams its requests to the panel', () => {
  validateVhost(
    location(
      '  proxy_request_buffering off;\n  client_body_timeout 30s;\n  proxy_pass http://127.0.0.1:3100;',
    ),
  );
});

test('accepts the backend guard of a host with a native client: no Authorization, no challenge back', () => {
  validateVhost(
    location(
      '  proxy_set_header Authorization "";\n  proxy_hide_header WWW-Authenticate;\n' +
        '  proxy_pass http://127.0.0.1:8080;',
    ),
  );
});

test('accepts the auth portal’s brand overrides and index rewrite: single-quoted strings carrying double quotes', () => {
  validateVhost(
    server(
      ' location = /favicon.ico {\n  root /var/www/lamaste/auth/codelama.com.tr;\n  try_files $uri @authelia;\n' +
        '  add_header X-Content-Type-Options nosniff;\n  add_header Cache-Control "public, max-age=0, must-revalidate";\n }\n' +
        ' location = /brand.css {\n  root /var/www/lamaste/auth/codelama.com.tr;\n  try_files $uri =404;\n }\n' +
        ' location @authelia {\n  proxy_pass http://127.0.0.1:9091;\n  proxy_set_header Host auth.codelama.com.tr;\n }\n' +
        ' location / {\n  proxy_pass http://127.0.0.1:9091;\n  proxy_set_header Accept-Encoding "";\n  sub_filter_once off;\n' +
        `  sub_filter 'data-theme="light"' 'data-theme="dark"';\n` +
        `  sub_filter 'data-logooverride="true"' 'data-logooverride="false"';\n` +
        `  sub_filter '</head>' '<link rel="stylesheet" href="/brand.css"></head>';\n` +
        `  sub_filter 'a' '${'b'.repeat(512)}';\n }`,
    ),
  );
  // As nginx reads them: a single-quoted string may carry double quotes and a
  // double-quoted one single quotes; a bare word may not carry either.
  validateVhost(location(`  sub_filter "it's" 'say "hi"';`));
  assert.throws(() => validateVhost(location("  sub_filter it's x;")));
});

test('accepts a domain’s page language: the forced locale regex, its lang and its noscript sentence as character references', () => {
  // The exact lines the auth vhost of a Turkish domain carries
  // (packages/core/docs/page-language-design.md §3).
  validateVhost(
    server(
      ' location ~ "^/locales/[^/]{1,64}/(consent|portal|settings)[.]json$" {\n' +
        '  root /var/www/lamaste/auth/alpha.example;\n' +
        '  try_files /locales/forced/$1.json $uri @authelia;\n' +
        '  add_header X-Content-Type-Options nosniff;\n' +
        '  add_header Cache-Control "public, max-age=0, must-revalidate";\n }\n' +
        ' location @authelia {\n  proxy_pass http://127.0.0.1:9091;\n }\n' +
        ' location / {\n  proxy_pass http://127.0.0.1:9091;\n  sub_filter_once off;\n' +
        `  sub_filter '<html lang="' '<html lang="tr" data-authelia-lang="';\n` +
        "  sub_filter 'You need to enable JavaScript to run this app.' 'Bu uygulama i&#231;in taray&#305;c&#305;n&#305;zda JavaScript etkin olmal&#305;d&#305;r.';\n" +
        `  sub_filter '</head>' '<link rel="stylesheet" href="/brand.css"></head>';\n }`,
    ),
  );
  // The sentence itself, the regex with a backslash, or a variable: refused.
  assert.throws(
    () =>
      validateVhost(
        location(
          "  sub_filter 'You need to enable JavaScript to run this app.' 'Bu uygulama için tarayıcınızda JavaScript etkin olmalıdır.';",
        ),
      ),
    /non-ASCII/,
  );
  assert.throws(
    () =>
      validateVhost(
        server(
          String.raw` location ~ "^/locales/[^/]{1,64}/(portal)\.json$" {` +
            '\n  try_files /locales/forced/$1.json @authelia;\n }',
        ),
      ),
    /backslash/,
  );
  assert.throws(() =>
    validateVhost(location("  sub_filter '<html lang=\"' '<html lang=\"$http_accept_language\"';")),
  );
});

test('accepts a plugin site’s "not available" page: error_page to an internal location, a stock fallback', () => {
  const headers =
    "  add_header Content-Security-Policy \"default-src 'none'; style-src 'sha256-Kz6ppXnTABsRnLPVRiGb0XXMUiW1rl80bXFSpeRQrbA='; img-src https://auth.beta.example; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\" always;\n" +
    '  add_header Cache-Control "no-store" always;\n' +
    '  add_header X-Content-Type-Options "nosniff" always;\n' +
    `  add_header Clear-Site-Data '"storage"' always;\n`;
  validateVhost(
    server(
      ' error_page 503 /internal/lamaste/unavailable;\n' +
        ' location / {\n  if ($http_service_worker) {\n   return 404;\n  }\n' +
        '  add_header Cache-Control no-store always;\n  return 503;\n }\n' +
        ' location = /internal/lamaste/unavailable {\n  internal;\n' +
        '  root /var/www/lamaste/auth/beta.example;\n' +
        `  try_files /unavailable/index.html @unavailable;\n${headers} }\n` +
        ` location @unavailable {\n  root /var/www/lamaste/unavailable;\n  try_files /index.html =503;\n${headers} }`,
    ),
  );
  // A named location with a hyphen, a root outside the web root: refused.
  assert.throws(() =>
    validateVhost(location('  try_files /unavailable/index.html @lamaste-unavailable;')),
  );
  assert.throws(() => validateVhost(server(' location @unavailable {\n  root /etc/nginx;\n }')));
});

test('site names: only the vhosts the panel writes', () => {
  for (const name of [
    'lamalibre-lamaste-panel-domain',
    'lamalibre-lamaste-tunnel',
    // Named by full hostname since the multi-domain relay.
    'lamalibre-lamaste-auth-samplepark.tr',
    'lamalibre-lamaste-auth-codelama.com.tr',
    'lamalibre-lamaste-app-gitlab.samplepark.tr',
    'lamalibre-lamaste-app-feria.codelama.com.tr',
    'lamalibre-lamaste-agent-panel-agent-r730.samplepark.tr',
    'lamalibre-lamaste-site-3f1d2c3a-1b2c-4d5e-8f90-123456789abc',
  ]) {
    assert.doesNotThrow(() => assertSiteName(name, 'write'), name);
  }
  for (const name of [
    '../x',
    'default',
    'lamalibre-lamaste-http-redirect',
    'lamalibre-lamaste-panel-ip',
    'lamalibre-lamaste-app-a/../../x',
    'lamalibre-lamaste-app-',
    'lamalibre-lamaste-app-Feria.codelama.com.tr',
    'lamalibre-lamaste-app-feria.codelama.com.tr.',
    'lamalibre-lamaste-app-feria..codelama.com.tr',
    'lamalibre-lamaste-auth-',
    'lamalibre-lamaste-site-not-a-uuid',
    `lamalibre-lamaste-app-${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.tr`,
    // The names before the multi-domain relay: never written again …
    'lamalibre-lamaste-auth',
    'lamalibre-lamaste-app-gitlab',
    'lamalibre-lamaste-agent-panel-agent-r730',
  ]) {
    assert.throws(() => assertSiteName(name, 'write'), name);
  }
});

test("the installer's catch-alls are not the panel's to write, disable or remove", () => {
  for (const name of ['lamalibre-lamaste-https-default', 'lamalibre-lamaste-http-redirect']) {
    for (const action of [
      'write',
      'backup',
      'restore',
      'discard-backup',
      'enable',
      'disable',
      'remove',
    ]) {
      assert.throws(() => assertSiteName(name, action), `${action} ${name}`);
    }
  }
});

test('the names before the multi-domain relay may still be renamed away: linked, unlinked, backed up, removed', () => {
  for (const name of [
    'lamalibre-lamaste-auth',
    'lamalibre-lamaste-app-gitlab',
    'lamalibre-lamaste-agent-panel-agent-r730',
  ]) {
    for (const action of ['enable', 'disable', 'backup', 'restore', 'discard-backup', 'remove']) {
      assert.doesNotThrow(() => assertSiteName(name, action), `${action} ${name}`);
    }
    assert.throws(() => assertSiteName(name, 'write'), name);
  }
});

test('the IP vhost may only be switched on and off', () => {
  assert.doesNotThrow(() => assertSiteName('lamalibre-lamaste-panel-ip', 'enable'));
  assert.doesNotThrow(() => assertSiteName('lamalibre-lamaste-panel-ip', 'disable'));
  assert.throws(() => assertSiteName('lamalibre-lamaste-panel-ip', 'remove'));
});

test('hooks: plugin routes are validated before anything runs', () => {
  for (const ok of ['fx', 'market-indicators', 'a1', 'x'.repeat(100)]) {
    assert.doesNotThrow(() => priv.assertHookRoute(ok), ok);
  }
  for (const bad of [
    '',
    'FX',
    '-fx',
    'fx-',
    'f/x',
    '../etc',
    'fx.sock',
    'fx@1',
    'x'.repeat(101),
    'fx\n',
  ]) {
    assert.throws(() => priv.assertHookRoute(bad), priv.UsageError, JSON.stringify(bad));
  }
});

test('hooks: refused unless run as root', () => {
  if (process.getuid?.() === 0) return;
  assert.throws(() => priv.main(['hooks', 'install', 'fx', 'none']), /must run as root/);
});

test('authelia-user: the action and the username are validated before anything runs', () => {
  for (const action of ['purge-second-factors', 'has-oidc-identifier', 'verify-totp']) {
    assert.deepEqual(priv.parseAutheliaUserArgs([action, 'ayse']), { action, username: 'ayse' });
    assert.deepEqual(priv.parseAutheliaUserArgs([action, '0_x-1']), {
      action,
      username: '0_x-1',
    });
  }
  for (const bad of [
    [],
    ['purge-second-factors'],
    ['purge-second-factors', 'ayse', 'extra'],
    ['delete', 'ayse'],
    ['identifiers', 'ayse'],
    ['purge-second-factors', '-all'],
    ['purge-second-factors', '--config=/tmp/x'],
    ['has-oidc-identifier', 'Ayse'],
    ['has-oidc-identifier', 'a'],
    ['has-oidc-identifier', 'x'.repeat(33)],
    ['has-oidc-identifier', 'ay se'],
    ['has-oidc-identifier', 'ayse\n'],
    ['has-oidc-identifier', '../ayse'],
  ]) {
    assert.throws(() => priv.parseAutheliaUserArgs(bad), priv.UsageError, JSON.stringify(bad));
  }
});

test('authelia-user: refused unless run as root', () => {
  if (process.getuid?.() === 0) return;
  assert.throws(
    () => priv.main(['authelia-user', 'purge-second-factors', 'ayse']),
    /must run as root/,
  );
});

// RFC 6238 Appendix B: the secret "12345678901234567890" (ASCII), SHA-1, 8 digits.
const RFC6238_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** A line of `authelia storage user totp export uri` as Authelia 4.39.28 prints it. */
function totpUri({
  issuer = 'Lamaste',
  username,
  secret,
  algorithm = 'SHA1',
  digits = 6,
  period = 30,
}) {
  const query = new URLSearchParams({
    algorithm,
    digits: String(digits),
    issuer,
    period: String(period),
    secret,
  });
  return `otpauth://totp/${encodeURIComponent(issuer)}:${username}?${query}`;
}

test('authelia-user verify-totp: Authelia’s URI export parsed, the user’s line found', () => {
  const text = [
    totpUri({ username: 'ayse', secret: RFC6238_SECRET }),
    totpUri({
      issuer: 'auth.example.com',
      username: 'mehmet',
      secret: 'JBSWY3DPEHPK3PXP',
      digits: 8,
    }),
    totpUri({ username: 'ayse-2', secret: 'JBSWY3DPEHPK3PXP' }),
    '',
    '',
    "Successfully exported 3 TOTP configurations as TOTP URI's and printed them to the console",
  ].join('\n');
  const ayse = priv.totpConfigFor(text, 'ayse');
  assert.equal(ayse.username, 'ayse');
  assert.equal(ayse.digits, 6);
  assert.equal(ayse.period, 30);
  assert.equal(ayse.algorithm, 'sha1');
  assert.equal(ayse.secret.toString('ascii'), '12345678901234567890');
  assert.equal(priv.totpConfigFor(text, 'mehmet').digits, 8);
  // A username that is another's prefix or suffix is not that user.
  assert.equal(priv.totpConfigFor(text, 'ayse-2').username, 'ayse-2');
  assert.equal(priv.totpConfigFor(text, 'yse'), null);
  assert.equal(priv.totpConfigFor(text, 'nobody'), null);
  // Lines that are not a TOTP URI of a known algorithm, digits and period.
  for (const line of [
    'otpauth://hotp/Lamaste:ayse?secret=GEZDGNBV&issuer=Lamaste&algorithm=SHA1&digits=6&period=30',
    totpUri({ username: 'ayse', secret: RFC6238_SECRET, algorithm: 'MD5' }),
    totpUri({ username: 'ayse', secret: RFC6238_SECRET, digits: 7 }),
    totpUri({ username: 'ayse', secret: RFC6238_SECRET, period: 0 }),
    totpUri({ username: 'ayse', secret: 'not base32!' }),
    'otpauth://totp/Other:ayse?secret=GEZDGNBV&issuer=Lamaste&algorithm=SHA1&digits=6&period=30',
  ]) {
    assert.equal(priv.parseTotpUri(line), null, line);
  }
});

test('authelia-user verify-totp: RFC 6238’s vectors, one step either side, nothing else', () => {
  const config = priv.parseTotpUri(
    totpUri({ username: 'ayse', secret: RFC6238_SECRET, digits: 8 }),
  );
  // RFC 6238 Appendix B, SHA-1: T = 59 s → 94287082, T = 1111111109 s → 07081804.
  assert.equal(priv.matchTotpStep(config, '94287082', 59_000), 1);
  assert.equal(priv.matchTotpStep(config, '07081804', 1_111_111_109_000), 37037036);
  // The neighbouring steps are accepted, two away are not.
  assert.equal(priv.matchTotpStep(config, '07081804', 1_111_111_109_000 + 30_000), 37037036);
  assert.equal(priv.matchTotpStep(config, '07081804', 1_111_111_109_000 - 30_000), 37037036);
  assert.equal(priv.matchTotpStep(config, '07081804', 1_111_111_109_000 + 60_000), null);
  // A code of the wrong length or shape never matches.
  for (const code of ['0708180', '070818045', '0708180a', '', ' 7081804']) {
    assert.equal(priv.matchTotpStep(config, code, 1_111_111_109_000), null, code);
  }
  // Six digits: the last six of the eight.
  const six = priv.parseTotpUri(totpUri({ username: 'ayse', secret: RFC6238_SECRET }));
  assert.equal(priv.matchTotpStep(six, '287082', 59_000), 1);
});

test('authelia-user verify-totp: refused unless run as root', () => {
  if (process.getuid?.() === 0) return;
  assert.throws(() => priv.main(['authelia-user', 'verify-totp', 'ayse']), /must run as root/);
});

test('authelia-user has-oidc-identifier: a username in Authelia’s identifiers export, plain or quoted', () => {
  const exported = [
    '---',
    '# yaml-language-server: $schema=https://www.authelia.com/schemas/v4.39/json-schema/export.identifiers.json',
    'identifiers:',
    '  - service: openid',
    '    sector_id: ""',
    '    username: ayse',
    '    identifier: 3b1f0c2e-1d4a-4f6b-9a8c-7e5d4c3b2a10',
    '  - username: "123"',
    '    service: openid',
    '    sector_id: example.com',
    '    identifier: 9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    '  - service: openid',
    "    sector_id: ''",
    "    username: 'true'",
    '    identifier: 0f1e2d3c-4b5a-4968-8776-655443322110',
  ].join('\n');
  assert.equal(priv.exportNamesUsername(exported, 'ayse'), true);
  assert.equal(priv.exportNamesUsername(exported, '123'), true);
  assert.equal(priv.exportNamesUsername(exported, 'true'), true);
  for (const absent of ['ays', 'ayse2', 'openid', 'mehmet', '3b1f0c2e']) {
    assert.equal(priv.exportNamesUsername(exported, absent), false, absent);
  }
  assert.equal(priv.exportNamesUsername('identifiers: []\n', 'ayse'), false);
});

// ---------------------------------------------------------------------------
// self-update: where the installer comes from
// ---------------------------------------------------------------------------

const registryCases = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../core/lib/test/fixtures/lamalibre-registry-cases.json', import.meta.url),
    ),
    'utf8',
  ),
);

test("self-update's registry rule matches core's case table", () => {
  assert.equal(priv.LAMALIBRE_REGISTRY_URL, registryCases.default);
  for (const c of registryCases.cases) {
    if (c.refused) {
      assert.throws(() => priv.chooseLamalibreRegistry(c.configured), JSON.stringify(c.configured));
    } else {
      assert.equal(
        priv.chooseLamalibreRegistry(c.configured),
        c.registry,
        JSON.stringify(c.configured),
      );
    }
  }
});

test("lamaste-priv's registry is core's LAMALIBRE_REGISTRY_URL", async () => {
  const core = await import('@lamalibre/lamaste');
  assert.equal(priv.LAMALIBRE_REGISTRY_URL, core.LAMALIBRE_REGISTRY_URL);
});

test('self-update runs npx with @lamalibre routed to the registry, the version pinned', () => {
  const argv = priv.selfUpdateArgs('4.14.0', 'https://feria.codelama.com.tr/', 'u1');
  const npx = argv.indexOf('/usr/bin/npx');
  assert.ok(npx > 0);
  assert.deepEqual(argv.slice(npx), [
    '/usr/bin/npx',
    '--yes',
    '--@lamalibre:registry=https://feria.codelama.com.tr/',
    '@lamalibre/create-lamaste@4.14.0',
    '--yes',
  ]);
  assert.deepEqual(argv.slice(0, 2), ['--unit', 'u1']);
});

// ---------------------------------------------------------------------------
// authelia-reload — whether Authelia reloaded users.yml (core server/authelia-reload.ts)
// ---------------------------------------------------------------------------

const reloadLineCases = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../core/lib/test/fixtures/authelia-reload-line-cases.json', import.meta.url),
    ),
    'utf8',
  ),
);
const pinnedReloadLines = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        '../../../core/lib/test/fixtures/authelia-4.39.28-users-reload.json',
        import.meta.url,
      ),
    ),
    'utf8',
  ),
).logged;

test('authelia-reload: the action, the offset and the wait are validated before anything is read', () => {
  assert.deepEqual(priv.parseAutheliaReloadArgs(['offset']), { action: 'offset' });
  assert.deepEqual(priv.parseAutheliaReloadArgs(['wait', '0', '1']), {
    action: 'wait',
    offset: 0,
    timeoutMs: 1,
  });
  assert.deepEqual(priv.parseAutheliaReloadArgs(['wait', '123456789', '10000']), {
    action: 'wait',
    offset: 123456789,
    timeoutMs: 10000,
  });
  for (const bad of [
    [],
    ['offset', 'x'],
    ['offset', '/var/log/authelia/authelia.log'],
    ['wait'],
    ['wait', '0'],
    ['wait', '0', '100', 'extra'],
    ['wait', '-1', '100'],
    ['wait', '01', '100'],
    ['wait', '0x10', '100'],
    ['wait', '1e3', '100'],
    ['wait', '1.5', '100'],
    ['wait', ' 1', '100'],
    ['wait', '1\n', '100'],
    ['wait', '99999999999999999', '100'],
    ['wait', '0', '0'],
    ['wait', '0', '-1'],
    ['wait', '0', '10001'],
    ['wait', '0', '010'],
    ['wait', '0', '1.5'],
    ['wait', '/etc/shadow', '100'],
    ['wait', '0', '100', '/etc/shadow'],
    ['tail', '0', '100'],
  ]) {
    assert.throws(() => priv.parseAutheliaReloadArgs(bad), priv.UsageError, JSON.stringify(bad));
  }
  assert.equal(priv.AUTHELIA_RELOAD_WAIT_MAX_MS, 10000);
});

test('authelia-reload: refused unless run as root', () => {
  if (process.getuid?.() === 0) return;
  assert.throws(() => priv.main(['authelia-reload', 'offset']), /must run as root/);
  assert.throws(() => priv.main(['authelia-reload', 'wait', '0', '100']), /must run as root/);
});

test("authelia-reload: the log's lines read as core's case table says — whole lines only", () => {
  for (const c of reloadLineCases.cases) {
    assert.equal(priv.classifyAutheliaLogLine(c.line), c.is, c.why);
  }
  assert.equal(priv.classifyAutheliaLogLine(pinnedReloadLines.reloaded), 'reloaded');
  assert.equal(priv.classifyAutheliaLogLine(pinnedReloadLines.failed), 'failed');
});

test("authelia-reload: the log's path and the patterns are core's", async () => {
  const core = await import('@lamalibre/lamaste/server');
  assert.equal(priv.AUTHELIA_LOG_FILE, core.AUTHELIA_LOG_FILE);
  assert.equal(priv.AUTHELIA_LOG_FILE, '/var/log/authelia/authelia.log');
  assert.equal(priv.AUTHELIA_RELOAD_WAIT_MAX_MS, core.AUTHELIA_RELOAD_WAIT_MAX_MS);
  assert.equal(
    priv.AUTHELIA_USERS_RELOADED_LINE_RE.source,
    core.AUTHELIA_USERS_RELOADED_LINE_RE.source,
  );
  assert.equal(
    priv.AUTHELIA_USERS_RELOAD_FAILED_LINE_RE.source,
    core.AUTHELIA_USERS_RELOAD_FAILED_LINE_RE.source,
  );
});

/** A log file in a fresh directory, and a clock the test moves (each sleep runs `onSleep` first). */
function reloadLog(initial = '') {
  const dir = mkdtempSync(join(tmpdir(), 'lamaste-priv-reload-'));
  const file = join(dir, 'authelia.log');
  writeFileSync(file, initial);
  let t = 0;
  const sleeps = [];
  const clock = {
    now: () => t,
    sleep: (ms) => {
      sleeps.push(ms);
      clock.onSleep?.(sleeps.length);
      t += ms;
    },
    onSleep: null,
  };
  return { dir, file, clock, sleeps, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const OTHER_LINE =
  'time="2026-12-18T10:54:09+03:00" level=error msg="Unsuccessful 1FA authentication attempt by user \'\'" error="user not found" method=POST path=/api/firstfactor remote_ip=10.13.37.3\n';

test('authelia-reload wait: a reload past the offset — not one before it — answers reloaded, just past its line', () => {
  const before = `${pinnedReloadLines.reloaded}\n${OTHER_LINE}`;
  const log = reloadLog(before);
  try {
    const offset = Buffer.byteLength(before);
    appendFileSync(log.file, OTHER_LINE + pinnedReloadLines.reloaded + '\n' + OTHER_LINE);
    const result = priv.waitForAutheliaReloadIn(log.file, offset, 1000, log.clock);
    assert.deepEqual(result, {
      outcome: 'reloaded',
      offset: offset + Buffer.byteLength(OTHER_LINE + pinnedReloadLines.reloaded + '\n'),
    });
    assert.deepEqual(Object.keys(result).sort(), ['offset', 'outcome']);
    assert.equal(log.sleeps.length, 0);
  } finally {
    log.done();
  }
});

test('authelia-reload wait: only a reload before the offset — times out at the bound, never past it', () => {
  const before = `${pinnedReloadLines.reloaded}\n`;
  const log = reloadLog(before);
  try {
    const result = priv.waitForAutheliaReloadIn(
      log.file,
      Buffer.byteLength(before),
      250,
      log.clock,
    );
    assert.deepEqual(result, { outcome: 'timeout', offset: Buffer.byteLength(before) });
    assert.equal(
      log.sleeps.reduce((a, b) => a + b, 0),
      250,
    );
  } finally {
    log.done();
  }
});

test('authelia-reload wait: a failed reload past the offset is failed — never a success', () => {
  const log = reloadLog(OTHER_LINE);
  try {
    log.clock.onSleep = (n) => {
      if (n === 2) {
        appendFileSync(log.file, `${pinnedReloadLines.failed}\n${pinnedReloadLines.reloaded}\n`);
      }
    };
    const result = priv.waitForAutheliaReloadIn(
      log.file,
      Buffer.byteLength(OTHER_LINE),
      1000,
      log.clock,
    );
    assert.equal(result.outcome, 'failed');
    assert.equal(
      result.offset,
      Buffer.byteLength(OTHER_LINE) + Buffer.byteLength(`${pinnedReloadLines.failed}\n`),
    );
  } finally {
    log.done();
  }
});

test('authelia-reload wait: a line is matched only once it is whole', () => {
  const log = reloadLog('');
  try {
    const line = `${pinnedReloadLines.reloaded}\n`;
    appendFileSync(log.file, line.slice(0, 40));
    log.clock.onSleep = (n) => {
      if (n === 3) appendFileSync(log.file, line.slice(40, -1));
      if (n === 5) appendFileSync(log.file, '\n');
    };
    assert.deepEqual(priv.waitForAutheliaReloadIn(log.file, 0, 1000, log.clock), {
      outcome: 'reloaded',
      offset: Buffer.byteLength(line),
    });
    assert.equal(log.sleeps.length, 5);
  } finally {
    log.done();
  }
});

test('authelia-reload wait: a part line at the offset is no reload line', () => {
  // The offset falls inside a reload line: its tail is not a whole line.
  const line = `${pinnedReloadLines.reloaded}\n`;
  const log = reloadLog(line);
  try {
    assert.deepEqual(priv.waitForAutheliaReloadIn(log.file, 10, 100, log.clock), {
      outcome: 'timeout',
      offset: Buffer.byteLength(line),
    });
  } finally {
    log.done();
  }
});

test('authelia-reload wait: a log shorter than the offset was truncated — read from its start', () => {
  const log = reloadLog(`${OTHER_LINE}${pinnedReloadLines.reloaded}\n`);
  try {
    // logrotate copytruncate: the file is emptied, then Authelia writes on.
    truncateSync(log.file, 0);
    appendFileSync(log.file, `${pinnedReloadLines.reloaded}\n`);
    assert.deepEqual(priv.waitForAutheliaReloadIn(log.file, 100000, 1000, log.clock), {
      outcome: 'reloaded',
      offset: Buffer.byteLength(`${pinnedReloadLines.reloaded}\n`),
    });
  } finally {
    log.done();
  }
});

test('authelia-reload wait: truncated while waiting — read again from its start', () => {
  const start = OTHER_LINE.repeat(4);
  const log = reloadLog(start);
  try {
    log.clock.onSleep = (n) => {
      if (n === 2) {
        truncateSync(log.file, 0);
        appendFileSync(log.file, `${OTHER_LINE}${pinnedReloadLines.reloaded}\n`);
      }
    };
    assert.deepEqual(
      priv.waitForAutheliaReloadIn(log.file, Buffer.byteLength(start), 1000, log.clock),
      {
        outcome: 'reloaded',
        offset: Buffer.byteLength(`${OTHER_LINE}${pinnedReloadLines.reloaded}\n`),
      },
    );
  } finally {
    log.done();
  }
});

test('authelia-reload wait: no log yet — waits for it; a link in its place is refused', () => {
  const log = reloadLog('');
  try {
    rmSync(log.file);
    log.clock.onSleep = (n) => {
      if (n === 2) writeFileSync(log.file, `${pinnedReloadLines.reloaded}\n`);
    };
    assert.equal(priv.waitForAutheliaReloadIn(log.file, 0, 1000, log.clock).outcome, 'reloaded');
    const target = join(log.dir, 'other');
    writeFileSync(target, `${pinnedReloadLines.reloaded}\n`);
    rmSync(log.file);
    symlinkSync(target, log.file);
    assert.throws(() => priv.waitForAutheliaReloadIn(log.file, 0, 100, log.clock), /ELOOP/);
  } finally {
    log.done();
  }
});

test('authelia-reload: a FIFO in the place of the log is refused at once, never waited on', () => {
  const log = reloadLog('');
  try {
    rmSync(log.file);
    execFileSync('mkfifo', [log.file]);
    assert.throws(() => priv.logSize(log.file), /not a regular file/);
    assert.throws(
      () => priv.waitForAutheliaReloadIn(log.file, 0, 100, log.clock),
      /not a regular file/,
    );
  } finally {
    log.done();
  }
});

test('authelia-reload: a log with a second link, or writable by others, is refused', () => {
  const log = reloadLog(`${pinnedReloadLines.reloaded}\n`);
  try {
    linkSync(log.file, join(log.dir, 'other'));
    assert.throws(() => priv.logSize(log.file), /other links/);
    assert.throws(() => priv.waitForAutheliaReloadIn(log.file, 0, 100, log.clock), /other links/);
    rmSync(join(log.dir, 'other'));
    assert.equal(priv.logSize(log.file), Buffer.byteLength(`${pinnedReloadLines.reloaded}\n`));
    chmodSync(log.file, 0o664);
    assert.throws(() => priv.logSize(log.file), /writable by others/);
  } finally {
    log.done();
  }
});

test('authelia-reload wait: the bound holds while reading a long log', () => {
  const log = reloadLog('');
  try {
    appendFileSync(log.file, OTHER_LINE.repeat(20000));
    const size = Buffer.byteLength(OTHER_LINE) * 20000;
    // Each look at the clock costs 10 ms: the bound of 25 ms passes within a few chunks.
    let t = 0;
    const clock = { now: () => (t += 10), sleep: () => {} };
    const result = priv.waitForAutheliaReloadIn(log.file, 0, 25, clock);
    assert.equal(result.outcome, 'timeout');
    assert.ok(result.offset > 0 && result.offset < size, `read ${result.offset} of ${size}`);
  } finally {
    log.done();
  }
});

test('authelia-reload wait: a part line longer than a read is dropped, the next whole line still read', () => {
  const log = reloadLog('');
  try {
    appendFileSync(log.file, `${'x'.repeat(600 * 1024)}\n${pinnedReloadLines.reloaded}\n`);
    const result = priv.waitForAutheliaReloadIn(log.file, 0, 1000, log.clock);
    assert.equal(result.outcome, 'reloaded');
    assert.equal(
      result.offset,
      600 * 1024 + 1 + Buffer.byteLength(`${pinnedReloadLines.reloaded}\n`),
    );
  } finally {
    log.done();
  }
});
