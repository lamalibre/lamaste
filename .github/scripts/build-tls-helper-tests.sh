#!/usr/bin/env bash
# The one build every job that tests the lamaste-tls helper runs before its
# tests: CI's helper job (ci.yml) and the release's test job (release.yml).
# Both call this script and build nothing else, so the release tests exactly
# what CI tested; .github/scripts/test/tls-helper-test-build.test.mjs fails
# when a job builds on its own or when a test needs a workspace this script
# does not build. (5.1.0 was tagged but never released: its release job built
# fewer workspaces than CI's, and its SDK tests found no dist.)
#
# Usage: build-tls-helper-tests.sh <the helper binary>
set -euo pipefail

binary="${1:?usage: build-tls-helper-tests.sh <the helper binary>}"
test -f "$binary"

# Without install scripts, as at every trust boundary.
npm ci --ignore-scripts --no-audit --no-fund

# The client first: core imports @lamalibre/lamaste-tls (its transport).
npm run build -w packages/tls/client -w packages/core/lib

# The binary in this platform's package (npm ci links only that package),
# then the client again with it, and the SDKs whose dispatchers run on it.
node packages/tls/client/scripts/digests.mjs install-host --binary "$binary"
npm run build -w packages/tls/client -w packages/sdks/tickets -w packages/sdks/identity
test -L "node_modules/@lamalibre/lamaste-tls-$(node -p 'process.platform + "-" + process.arch')"
