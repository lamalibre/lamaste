#!/usr/bin/env bash
# ============================================================================
# 45 — OIDC: remembered consent for a sign-in client (Single-VM)
# ============================================================================
# A plugin's authorization-code client may declare rememberConsentDays: the
# panel renders it with Authelia's consent_mode pre-configured and
# pre_configured_consent_duration <days>d. A user who consents with
# "remember" is sent straight back to the client at their next sign-in; a
# client without the option asks every time. Authelia evaluates the
# client's authorization policy — the domain's members — before it looks
# for a remembered consent (4.39.28 handleOAuth2AuthorizationConsent), so a
# user who stops being a member is refused although their consent is
# remembered. A is the relay's primary domain.
#
# A server plugin with both clients (helpers.sh,
# write_oidc_consent_fixture_plugin) is served by a stand-in registry, as in
# spec 36. One member of A.
#
# 1. Authelia holds what the panel rendered and runs with it.
# 2. The remembering client: the first authorization asks; consent with
#    pre_configure; the next authorization returns a code with no consent.
# 3. The asking client: the same user, consenting with pre_configure, is
#    asked again (the option is the client's, not the user's).
# 4. Membership ended: the remembered consent admits nothing
#    (access_denied); a member again, admitted with no consent.
# ============================================================================

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/helpers.sh"

require_commands curl jq node openssl oathtool python3

begin_test "45 — OIDC: remembered consent for a sign-in client"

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
log_pass "Onboarding is complete: A = ${DOMAIN}"

STATE_DIR="/etc/lamalibre/lamaste"
WORK_DIR="/tmp/lamalibre-lamaste-e2e-45"
STUB_PORT=4874
STUB_URL="http://127.0.0.1:${STUB_PORT}"
STUB_ADMIN_TOKEN="feria_e2eadmin_rcoidc_00000000000000000"
PLUGIN_PACKAGE="@lamalibre/e2e-rcoidc-server"
PLUGIN_NAME="e2e-rcoidc"
REMEMBER_ID="e2e-rcoidc-remember"
ASK_ID="e2e-rcoidc-ask"
REDIRECT_URI="https://e2e-rcoidc.example.test/callback"
MEM="e2e45-member"
# Test credentials for this run only, never printed
MEM_PASSWORD="E2e-$(openssl rand -hex 12)"

cleanup() {
  log_info "Cleaning up test resources..."
  api_post "plugins/${PLUGIN_NAME}/disable" > /dev/null 2>&1 || true
  api_delete "plugins/${PLUGIN_NAME}" > /dev/null 2>&1 || true
  api_delete "users/${MEM}?erase=true" > /dev/null 2>&1 || true
  sudo rm -f "${STATE_DIR}/.npmrc"
  pkill -f '[s]tub-registry.mjs' 2>/dev/null || true
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

# wait_for <seconds> <command...> — until the command succeeds (every 3 s)
wait_for() {
  local deadline=$((SECONDS + $1))
  shift
  while [ "$SECONDS" -lt "$deadline" ]; do
    if "$@"; then return 0; fi
    sleep 3
  done
  return 1
}

# portal — curl's --resolve for auth.<A> on this VM
portal() { echo "--resolve auth.${DOMAIN}:443:127.0.0.1"; }

# authorize <client id> — an authorization request for the client with the
# member's session; prints Authelia's Location
authorize() {
  local verifier challenge state
  verifier=$(openssl rand -hex 32)
  challenge=$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | openssl base64 -A | tr '+/' '-_' | tr -d '=')
  state=$(openssl rand -hex 16)
  # shellcheck disable=SC2046
  curl -sk --max-time 15 $(portal) -b "${WORK_DIR}/mem.jar" -o /dev/null -w '%{redirect_url}' -G \
    --data-urlencode "client_id=$1" --data-urlencode "redirect_uri=${REDIRECT_URI}" \
    --data-urlencode 'response_type=code' --data-urlencode 'scope=openid profile' \
    --data-urlencode "state=${state}" --data-urlencode "code_challenge=${challenge}" \
    --data-urlencode 'code_challenge_method=S256' \
    "https://auth.${DOMAIN}/api/oidc/authorization" 2>/dev/null || echo ""
}

# flow_id_of <location> — the consent flow id Authelia's consent page is sent with ("" when none)
flow_id_of() { sed -n 's/.*[?&]flow_id=\([0-9a-fA-F-]*\).*/\1/p' <<< "$1"; }

# returns_code <location> — sent back to the client's redirect URI with a code
returns_code() { [[ "$1" == "${REDIRECT_URI}?"* && "$1" == *"code="* && "$1" != *"error="* ]]; }

# consent <client id> <flow id> — the member consents, asking to remember it;
# follows the redirect Authelia answers with and prints its Location
consent() {
  local body redirect
  body=$(jq -c -n --arg f "$2" --arg c "$1" '{flow_id: $f, client_id: $c, consent: true, pre_configure: true, claims: []}')
  # shellcheck disable=SC2046
  redirect=$(curl -sk --max-time 15 $(portal) -b "${WORK_DIR}/mem.jar" -X POST -H 'Content-Type: application/json' \
    -d "$body" "https://auth.${DOMAIN}/api/oidc/consent" 2>/dev/null | jq -r '.data.redirect_uri // empty' 2>/dev/null || echo "")
  if [ -z "$redirect" ]; then
    echo ""
    return 0
  fi
  # shellcheck disable=SC2046
  curl -sk --max-time 15 $(portal) -b "${WORK_DIR}/mem.jar" -o /dev/null -w '%{redirect_url}' "$redirect" 2>/dev/null || echo ""
}

# config_json — Authelia's configuration as JSON
config_json() { sudo bash -c "${AUTHELIA_CONFIG_JSON}" 2>/dev/null || echo '{}'; }

# client_field <client id> <field> — a field of the client as Authelia holds it
client_field() {
  config_json | jq -r --arg c "$1" --arg f "$2" '(.identity_providers.oidc.clients // [])[] | select(.client_id == $c) | .[$f] // "absent"' 2>/dev/null || echo ""
}

refused() { [[ "$(authorize "${REMEMBER_ID}")" == *"error=access_denied"* ]]; }
remembered() { returns_code "$(authorize "${REMEMBER_ID}")"; }

# ===========================================================================
# 1. The user, the plugin, what Authelia holds
# ===========================================================================

log_section "A member of A and the plugin"

api_delete "users/${MEM}?erase=true" > /dev/null 2>&1 || true
RESP=$(api_post "users" "{\"username\":\"${MEM}\",\"displayname\":\"E2E Member\",\"email\":\"${MEM}@example.test\",\"password\":\"${MEM_PASSWORD}\",\"groups\":[],\"domains\":[\"${DOMAIN}\"]}")
assert_json_field "$RESP" '[.user.domains[] | "\(.name):\(.kind)"] | join(",")' "${DOMAIN}:member" "${MEM}: a member of A" || true

rm -rf "${WORK_DIR}"
mkdir -p "${WORK_DIR}"
write_oidc_consent_fixture_plugin "${WORK_DIR}/fixture"
if start_stub_registry "${WORK_DIR}" "${WORK_DIR}/fixture"; then
  log_pass "Stand-in registry is up on ${STUB_URL}"
else
  log_fail "Stand-in registry did not start: $(cat "${WORK_DIR}/stub.log" 2>/dev/null)"
  end_test
  exit $?
fi
printf '@lamalibre:registry=%s/\n//127.0.0.1:%s/:_authToken=%s\n' "${STUB_URL}" "${STUB_PORT}" "${STUB_ADMIN_TOKEN}" > "${WORK_DIR}/npmrc"
sudo install -o lamaste -g lamaste -m 0600 "${WORK_DIR}/npmrc" "${STATE_DIR}/.npmrc"
RESP=$(api_post "plugins/install" "{\"packageName\":\"${PLUGIN_PACKAGE}\"}")
assert_json_field "$RESP" '.ok' 'true' "Fixture plugin installed" || true
RESP=$(api_post "plugins/${PLUGIN_NAME}/enable")
assert_json_field "$RESP" '.status' 'enabled' "Plugin enabled" || true
local_wait_authelia "${DOMAIN}"

assert_eq "$(client_field "${REMEMBER_ID}" consent_mode)" "pre-configured" "${REMEMBER_ID}: consent_mode pre-configured" || true
assert_eq "$(client_field "${REMEMBER_ID}" pre_configured_consent_duration)" "30d" "…remembered for 30d" || true
assert_eq "$(client_field "${REMEMBER_ID}" authorization_policy)" "lamaste_client_${REMEMBER_ID}" "…its policy is still its own (A's members)" || true
assert_eq "$(client_field "${ASK_ID}" consent_mode)" "explicit" "${ASK_ID}: consent_mode explicit" || true
assert_eq "$(client_field "${ASK_ID}" pre_configured_consent_duration)" "absent" "…no duration" || true
RESP=$(api_get "plugins/${PLUGIN_NAME}/oidc-clients")
assert_json_field "$RESP" "[.clients[] | \"\(.id):\(.rememberConsentDays)\"] | sort | join(\",\")" "${ASK_ID}:null,${REMEMBER_ID}:30" "The client listing says which remembers consent" || true

SECRET_MEM=$(local_reset_totp "${MEM}")
local_wait_authelia "${DOMAIN}"
local_sign_in "${MEM}" "${MEM_PASSWORD}" "${SECRET_MEM}" "${WORK_DIR}/mem.jar" "${DOMAIN}"
assert_eq "${SIGN_IN_RESULT}" "OK OK" "${MEM} signed in at auth.A (Authelia accepted the configuration)" || true

# ===========================================================================
# 2. The remembering client
# ===========================================================================

log_section "The remembering client: asked once"

LOCATION=$(authorize "${REMEMBER_ID}")
FLOW=$(flow_id_of "${LOCATION}")
assert_not_eq "${FLOW}" "" "The first authorization asks for consent (a consent flow)" || true
LOCATION=$(consent "${REMEMBER_ID}" "${FLOW}")
if returns_code "${LOCATION}"; then log_pass "Consented with remember: a code for the client"; else log_fail "After consent: ${LOCATION}"; fi
LOCATION=$(authorize "${REMEMBER_ID}")
if returns_code "${LOCATION}"; then
  log_pass "The next authorization returns a code with no consent"
else
  log_fail "Next authorization: ${LOCATION}"
fi

# ===========================================================================
# 3. The asking client
# ===========================================================================

log_section "The asking client: asked every time"

LOCATION=$(authorize "${ASK_ID}")
FLOW=$(flow_id_of "${LOCATION}")
assert_not_eq "${FLOW}" "" "The first authorization asks" || true
LOCATION=$(consent "${ASK_ID}" "${FLOW}")
if returns_code "${LOCATION}"; then log_pass "Consented (remember asked for): a code"; else log_fail "After consent: ${LOCATION}"; fi
LOCATION=$(authorize "${ASK_ID}")
assert_not_eq "$(flow_id_of "${LOCATION}")" "" "…asked again: the client does not remember consent" || true

# ===========================================================================
# 4. Membership ended
# ===========================================================================

log_section "Membership ended: a remembered consent admits nothing"

RESP=$(api_delete "domains/${DOMAIN}/members/${MEM}")
assert_json_field "$RESP" '.removed' 'true' "${MEM} is no longer a member of A" || true
if wait_for 30 refused; then
  log_pass "${MEM}'s authorization is refused (access_denied), although the consent is remembered"
else
  log_fail "Not a member: $(authorize "${REMEMBER_ID}")"
fi
RESP=$(api_put "domains/${DOMAIN}/members/${MEM}" '{"kind":"member"}')
assert_json_field "$RESP" '.added' 'true' "${MEM} is a member of A again" || true
if wait_for 30 remembered; then
  log_pass "A member again: a code with no consent"
else
  log_fail "Member again: $(authorize "${REMEMBER_ID}")"
fi

end_test
