#!/usr/bin/env bash
# ============================================================================
# 46 — Users: a change is answered once Authelia has loaded it (Single-VM)
# ============================================================================
# Authelia 4.39.28 reloads users.yml when the file is replaced, but drops a
# change that lands within half a second of its previous reload. The panel
# answers a change of users only once Authelia's log shows the file
# reloaded after its write (lamaste-priv authelia-reload), so a person told
# "created" can sign in at once. Before 5.0.0 the second of two users
# created back to back met "user not found" at an immediate sign-in.
#
# 1. The root helper's verb: an offset is a number; a wait answers one
#    word and an offset — never a line of the log — and with nothing to wait
#    for times out at its bound; anything but an offset and a bounded wait
#    is refused, the log's path never an argument.
# 2. Two users created back to back, the second signing in at once — three
#    rounds: every first factor OK (Authelia is given a minute to answer:
#    the claim is OK rather than "user not found", not how fast).
# 3. Disabling a user is in force when answered: their first factor, at
#    once, is refused.
# 4. No change of this run was left unconfirmed (no
#    authelia.reload.unconfirmed in the audit).
# ============================================================================

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/helpers.sh"

require_commands curl jq openssl

begin_test "46 — Users: a change is answered once Authelia has loaded it"

# ---------------------------------------------------------------------------
log_section "Pre-flight: check onboarding is complete"
# ---------------------------------------------------------------------------

ONBOARDING=$(api_get "onboarding/status" 2>/dev/null || echo '{}')
if [ "$(echo "$ONBOARDING" | jq -r '.status' 2>/dev/null || echo unknown)" != "COMPLETED" ]; then
  log_skip "Onboarding not completed — skipping"
  end_test
  exit $?
fi
DOMAIN=$(echo "$ONBOARDING" | jq -r '.domain // empty')
log_pass "Onboarding is complete: ${DOMAIN}"

PRIV=/usr/local/sbin/lamaste-priv
AUTH_RESOLVE="--resolve auth.${DOMAIN}:443:127.0.0.1"
RUN=$(openssl rand -hex 3)
# Test credentials for this run only, never printed
PASSWORD="E2e-$(openssl rand -hex 12)"
CREATED=()

cleanup() {
  log_info "Cleaning up test resources..."
  local u
  for u in "${CREATED[@]}"; do
    api_delete "users/${u}?erase=true" > /dev/null 2>&1 || true
  done
}
trap cleanup EXIT

# first_factor <username> — Authelia's first factor: OK, KO, or "none"
first_factor() {
  local body
  body=$(jq -c -n --arg u "$1" --arg p "$PASSWORD" --arg t "https://${DOMAIN}/" '{username: $u, password: $p, keepMeLoggedIn: false, targetURL: $t}')
  # shellcheck disable=SC2086 # AUTH_RESOLVE is two words on purpose
  curl -sk --max-time 60 ${AUTH_RESOLVE} -X POST -H 'Content-Type: application/json' -d "$body" \
    "https://auth.${DOMAIN}/api/firstfactor" 2>/dev/null | jq -r '.status // "none"' 2>/dev/null || echo "none"
}

# create_user <username> — POST /api/users; prints the status. Runs in a
# command substitution: the caller records the username for the cleanup.
create_user() {
  local body
  body=$(jq -c -n --arg u "$1" --arg p "$PASSWORD" '{username: $u, displayname: $u, email: ($u + "@example.com"), password: $p, groups: []}')
  api_post_status "users" "$body"
}

unconfirmed_count() {
  api_get "audit?action=authelia.reload.unconfirmed&limit=200" 2>/dev/null | jq -r '.entries | length' 2>/dev/null || echo "error"
}
UNCONFIRMED_BEFORE=$(unconfirmed_count)

# ---------------------------------------------------------------------------
log_section "1. The root helper's authelia-reload verb"
# ---------------------------------------------------------------------------

OFFSET=$("$PRIV" authelia-reload offset 2>/dev/null || echo "error")
if [[ "$OFFSET" =~ ^[0-9]+$ ]]; then
  log_pass "offset answers the log's size (${OFFSET})"
else
  log_fail "offset did not answer a number (${OFFSET})"
fi

# From the log's end. The identity tick may touch users.yml in between, so
# a reload is a valid answer too; anything else is not.
NOW=$("$PRIV" authelia-reload offset 2>/dev/null || echo "error")
START=$SECONDS
WAITED=$("$PRIV" authelia-reload wait "$NOW" 2000 2>/dev/null || echo "error")
if [[ "$WAITED" =~ ^(timeout|reloaded)\ [0-9]+$ ]]; then
  log_pass "a wait answers one word and an offset (${WAITED%% *})"
else
  log_fail "a wait answered something else than a word and an offset"
fi
if [ "${WAITED%% *}" = "timeout" ]; then
  assert_eq "$((SECONDS - START < 10))" "1" "a wait with no reload after its offset times out at its bound" || true
fi

for args in "wait -1 100" "wait 0 0" "wait 0 10001" "wait 01 100" "wait 0 100 /etc/shadow" "offset /var/log/authelia/authelia.log" "tail 0 100"; do
  # shellcheck disable=SC2086 # the arguments are split on purpose
  if "$PRIV" authelia-reload $args > /dev/null 2>&1; then
    log_fail "authelia-reload ${args} was accepted"
  else
    log_pass "authelia-reload ${args} is refused"
  fi
done

# ---------------------------------------------------------------------------
log_section "2. Two users created back to back: the second signs in at once"
# ---------------------------------------------------------------------------

for round in 1 2 3; do
  FIRST="e2e46-${RUN}-a${round}"
  SECOND="e2e46-${RUN}-b${round}"
  CREATED+=("$FIRST" "$SECOND")
  S1=$(create_user "$FIRST")
  S2=$(create_user "$SECOND")
  R2=$(first_factor "$SECOND")
  R1=$(first_factor "$FIRST")
  assert_eq "${S1} ${S2}" "201 201" "round ${round}: both users created" || true
  assert_eq "$R2" "OK" "round ${round}: the second user signs in right after the answer" || true
  assert_eq "$R1" "OK" "round ${round}: the first user signs in" || true
done

# ---------------------------------------------------------------------------
log_section "3. A disable is in force when answered"
# ---------------------------------------------------------------------------

TARGET="e2e46-${RUN}-b3"
DISABLE=$(api_put "users/${TARGET}" '{"disabled": true}' 2>/dev/null || echo '{}')
assert_eq "$(echo "$DISABLE" | jq -r '.user.disabled // empty')" "true" "the user is disabled" || true
assert_eq "$(echo "$DISABLE" | jq -r '[.warnings[]? | select(.code == "authelia_reload_unconfirmed")] | length')" "0" "the disable is answered without an unconfirmed reload" || true
assert_not_eq "$(first_factor "$TARGET")" "OK" "the disabled user's first factor, at once, is refused" || true

# ---------------------------------------------------------------------------
log_section "4. Nothing of this run was left unconfirmed"
# ---------------------------------------------------------------------------

assert_eq "$(unconfirmed_count)" "$UNCONFIRMED_BEFORE" "no authelia.reload.unconfirmed audited during the run" || true

end_test
