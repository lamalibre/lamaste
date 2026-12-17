use crate::api;
use crate::config;
use crate::plugins::url_encode;
use tauri::{Emitter, Manager};

/// Truncate a response body for safe inclusion in error messages.
fn safe_error_body(body: &str) -> String {
    if body.len() <= 200 {
        body.to_string()
    } else {
        // Find last valid char boundary at or before byte 200
        let end = body.char_indices()
            .take_while(|(i, _)| *i < 200)
            .last()
            .map(|(i, c)| i + c.len_utf8())
            .unwrap_or(0);
        format!("{}...(truncated)", &body[..end])
    }
}

/// Helper: load admin config and make a GET request.
fn admin_get(path: &str) -> Result<serde_json::Value, String> {
    let cfg = config::load_admin_config()?;
    let body = api::curl_panel_admin(&cfg, "GET", path, None)?;
    serde_json::from_str(&body)
        .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&body)))
}

/// Helper: load admin config and make a POST request with JSON body.
fn admin_post(path: &str, body: Option<&str>) -> Result<serde_json::Value, String> {
    let cfg = config::load_admin_config()?;
    let resp = api::curl_panel_admin(&cfg, "POST", path, body)?;
    serde_json::from_str(&resp)
        .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
}

/// Helper: load admin config and make a PATCH request with JSON body.
fn admin_patch(path: &str, body: &str) -> Result<serde_json::Value, String> {
    let cfg = config::load_admin_config()?;
    let resp = api::curl_panel_admin(&cfg, "PATCH", path, Some(body))?;
    serde_json::from_str(&resp)
        .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
}

/// Helper: load admin config and make a PUT request with JSON body.
fn admin_put(path: &str, body: &str) -> Result<serde_json::Value, String> {
    let cfg = config::load_admin_config()?;
    let resp = api::curl_panel_admin(&cfg, "PUT", path, Some(body))?;
    serde_json::from_str(&resp)
        .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
}

/// Helper: load admin config and make a DELETE request.
fn admin_delete(path: &str, body: Option<&str>) -> Result<serde_json::Value, String> {
    let cfg = config::load_admin_config()?;
    let resp = api::curl_panel_admin(&cfg, "DELETE", path, body)?;
    serde_json::from_str(&resp)
        .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
}

/// A refusal as the commands that start plugin operations reject with it.
fn refusal(message: String) -> serde_json::Value {
    serde_json::json!({ "error": message })
}

/// Helper: a request that starts a plugin operation (hosting, removing a
/// hosting, uninstalling, updating, approving an update). A refusal keeps
/// what the panel said beyond its message, for the panel UI to explain it:
/// the command rejects with `{ error, code?, reasons?, operationId? }` —
/// `code` `agent_not_eligible` (with the agent's `reasons`),
/// `push_install_refused` or `hooks_not_approved`.
fn admin_operation(method: &str, path: &str, body: Option<&str>) -> Result<serde_json::Value, serde_json::Value> {
    let cfg = config::load_admin_config().map_err(refusal)?;
    let resp = api::curl_panel_admin_response(&cfg, method, path, body).map_err(refusal)?;
    let value: serde_json::Value = serde_json::from_str(&resp).map_err(|e| {
        refusal(format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
    })?;
    let Some(error) = api::panel_error_text(&value) else {
        return Ok(value);
    };
    let mut answer = serde_json::Map::new();
    answer.insert("error".to_string(), serde_json::Value::String(error));
    if let Some(code) = value.get("code").filter(|c| c.is_string()) {
        answer.insert("code".to_string(), code.clone());
    }
    if let Some(reasons) = value.get("reasons").filter(|r| r.is_array()) {
        answer.insert("reasons".to_string(), reasons.clone());
    }
    if let Some(id) = value.get("operationId").filter(|i| i.is_string()) {
        answer.insert("operationId".to_string(), id.clone());
    }
    // `peer_dependents`: the plugins whose calls and events would stop.
    if let Some(consumers) = value.get("consumers").filter(|c| c.is_array()) {
        answer.insert("consumers".to_string(), consumers.clone());
    }
    Err(serde_json::Value::Object(answer))
}

/// `?force=true&purge=true&breakPeers=true` for removing a plugin's hosting,
/// with only the flags that are set: `force` lets failing pre-teardown hooks
/// pass, `purge` deletes the data and service account of an agent half
/// Lamaste installed, `breakPeers` removes a plugin other plugins' peer
/// edges consume (their calls and events into it stop).
fn removal_query(force: Option<bool>, purge: Option<bool>, break_peers: Option<bool>) -> String {
    let mut query = serde_json::Map::new();
    if force.unwrap_or(false) {
        query.insert("force".to_string(), serde_json::Value::Bool(true));
    }
    if purge.unwrap_or(false) {
        query.insert("purge".to_string(), serde_json::Value::Bool(true));
    }
    if break_peers.unwrap_or(false) {
        query.insert("breakPeers".to_string(), serde_json::Value::Bool(true));
    }
    query_string(&serde_json::Value::Object(query))
}

/// Validate that a label is safe for use in filesystem paths.
/// Rejects path separators, `..' components, and control characters.
fn validate_label(label: &str) -> Result<(), String> {
    if label.is_empty() {
        return Err("Label must not be empty".to_string());
    }
    if label.contains('/') || label.contains('\\') || label.contains('\0') || label.contains("..") {
        return Err("Label contains invalid characters".to_string());
    }
    Ok(())
}

/// Validate that a server ID is safe for use in filesystem paths (UUID format).
fn validate_server_id(id: &str) -> Result<(), String> {
    if id.is_empty() {
        return Err("Server ID must not be empty".to_string());
    }
    if id.contains('/') || id.contains('\\') || id.contains('\0') || id.contains("..") {
        return Err("Server ID contains invalid characters".to_string());
    }
    Ok(())
}

// ===========================================================================
// 2FA
// ===========================================================================

#[tauri::command]
pub async fn admin_2fa_status() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/settings/2fa"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_2fa_setup() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_post("/api/settings/2fa/setup", None))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_2fa_confirm(code: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let body = serde_json::json!({ "code": code }).to_string();
        admin_post("/api/settings/2fa/confirm", Some(&body))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_2fa_verify(code: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let cfg = config::load_admin_config()?;
        let json_body = serde_json::json!({ "code": code }).to_string();
        let (body, headers) = api::curl_panel_admin_with_headers(
            &cfg, "POST", "/api/settings/2fa/verify", Some(&json_body),
        )?;

        // Extract Set-Cookie header for 2FA session
        for line in headers.lines() {
            if let Some(cookie_part) = line.strip_prefix("Set-Cookie:").or_else(|| line.strip_prefix("set-cookie:")) {
                let cookie_part = cookie_part.trim();
                if cookie_part.starts_with("lamaste_2fa_session=") {
                    // Extract just the cookie value (before ;)
                    let value = cookie_part
                        .split(';')
                        .next()
                        .unwrap_or("")
                        .strip_prefix("lamaste_2fa_session=")
                        .unwrap_or("");
                    if !value.is_empty() {
                        if let Ok(server_id) = config::get_active_server_id() {
                            // Store for 12 hours (matching server session duration)
                            api::store_2fa_session(&server_id, value, 12 * 3600);
                        }
                    }
                }
            }
        }

        let result: serde_json::Value = serde_json::from_str(&body)
            .map_err(|e| format!("Failed to parse response: {} — body: {}", e, safe_error_body(&body)))?;
        Ok(result)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_2fa_disable(code: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let body = serde_json::json!({ "code": code }).to_string();
        admin_post("/api/settings/2fa/disable", Some(&body))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Users
// ===========================================================================

#[tauri::command]
pub async fn admin_get_users() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/users"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

/// Create a user. Rejects with the panel's refusal (`code`
/// `domains_required` on a relay with two domains and none named).
#[tauri::command]
pub async fn admin_create_user(data: serde_json::Value) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", "/api/users".to_string(), Some(data.to_string())).await
}

#[tauri::command]
pub async fn admin_update_user(username: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/users/{}", url_encode(&username));
        admin_put(&path, &data.to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

/// `/api/users/<username>`, for a name the panel could have given a user
/// (a lowercase letter or digit, then lowercase letters, digits, `_` and
/// `-`; 2–32 characters).
fn user_path(username: &str) -> Result<String, serde_json::Value> {
    let valid = (2..=32).contains(&username.len())
        && username.bytes().enumerate().all(|(i, b)| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || (i > 0 && (b == b'_' || b == b'-'))
        });
    if !valid {
        return Err(refusal(format!("\"{}\" is not a username", username)));
    }
    Ok(format!("/api/users/{}", url_encode(username)))
}

/// Disable (`true`) or enable a user: Authelia's `disabled` flag, and with
/// it every plugin audience and the user surface. Rejects with the panel's
/// refusal (`code` `last_admin` for the last enabled administrator).
async fn set_user_disabled(username: &str, disabled: bool) -> Result<serde_json::Value, serde_json::Value> {
    let path = user_path(username)?;
    let body = serde_json::json!({ "disabled": disabled }).to_string();
    admin_refusable_task("PUT", path, Some(body)).await
}

#[tauri::command]
pub async fn admin_disable_user(username: String) -> Result<serde_json::Value, serde_json::Value> {
    set_user_disabled(&username, true).await
}

#[tauri::command]
pub async fn admin_enable_user(username: String) -> Result<serde_json::Value, serde_json::Value> {
    set_user_disabled(&username, false).await
}

/// `/api/users/<username>[?erase=true]`.
fn delete_user_path(username: &str, erase: bool) -> Result<String, serde_json::Value> {
    let path = user_path(username)?;
    Ok(if erase { format!("{}?erase=true", path) } else { path })
}

/// Delete a user: the directory keeps a tombstone, and `erase` scrubs it at
/// once. Answered with `{ ok, userId, principalCleared, erased?, warnings? }`.
#[tauri::command]
pub async fn admin_delete_user(
    username: String,
    erase: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = delete_user_path(&username, erase.unwrap_or(false))?;
    admin_refusable_task("DELETE", path, None).await
}

#[tauri::command]
pub async fn admin_reset_totp(username: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/users/{}/reset-totp", url_encode(&username));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// User directory (every user it knows, removed and erased ones too)
// ===========================================================================

/// Whether `id` is a UUID in its canonical form: 36 characters, hyphens at
/// 8, 13, 18 and 23, lowercase hexadecimal digits elsewhere — what the panel
/// gives directory users and tunnels.
fn is_canonical_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_digit() || (b'a'..=b'f').contains(&b),
        })
}

/// `/api/identity/directory/<userId>/erase`, for a directory user id.
fn erase_user_path(user_id: &str) -> Result<String, serde_json::Value> {
    if !is_canonical_uuid(user_id) {
        return Err(refusal(format!("\"{}\" is not a directory user id", user_id)));
    }
    Ok(format!("/api/identity/directory/{}/erase", user_id))
}

#[tauri::command]
pub async fn admin_get_user_directory() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/identity/directory"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

/// Erase a removed user by their directory id. Rejects with the panel's
/// refusal (`code` `user_not_removed`, `already_erased`,
/// `gatekeeper_unavailable`, `user_not_found`).
#[tauri::command]
pub async fn admin_erase_directory_user(user_id: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", erase_user_path(&user_id)?, None).await
}

// ===========================================================================
// Invitations
// ===========================================================================

/// `/api/invitations`, with the filters given, each checked before the
/// panel is asked: a plugin's name, the inviter's directory id, a kind.
fn invitations_path(
    plugin: Option<&str>,
    inviter: Option<&str>,
    kind: Option<&str>,
) -> Result<String, serde_json::Value> {
    let mut query = Vec::new();
    if let Some(name) = plugin {
        crate::local_plugins::validate_plugin_name(name).map_err(refusal)?;
        query.push(format!("plugin={}", url_encode(name)));
    }
    if let Some(user_id) = inviter {
        if !is_canonical_uuid(user_id) {
            return Err(refusal(format!("\"{}\" is not a directory user id", user_id)));
        }
        query.push(format!("inviter={}", user_id));
    }
    match kind {
        None => {}
        Some(k @ ("admin" | "delegated")) => query.push(format!("kind={}", k)),
        Some(_) => return Err(refusal("An invitation is of kind admin or delegated".to_string())),
    }
    Ok(if query.is_empty() {
        "/api/invitations".to_string()
    } else {
        format!("/api/invitations?{}", query.join("&"))
    })
}

/// Every invitation, both kinds, optionally of one plugin, one inviter
/// (their directory id) or one kind. Never a token: none is stored.
#[tauri::command]
pub async fn admin_get_invitations(
    plugin: Option<String>,
    inviter: Option<String>,
    kind: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = invitations_path(plugin.as_deref(), inviter.as_deref(), kind.as_deref())?;
    admin_refusable_task("GET", path, None).await
}

/// The body of `disable-invitees`, for a directory id.
fn disable_invitees_body(inviter_user_id: &str, transitive: bool) -> Result<String, serde_json::Value> {
    if !is_canonical_uuid(inviter_user_id) {
        return Err(refusal(format!("\"{}\" is not a directory user id", inviter_user_id)));
    }
    Ok(serde_json::json!({ "inviterUserId": inviter_user_id, "transitive": transitive }).to_string())
}

/// Disable everyone a user invited by delegated invitation — with
/// `transitive`, everyone those invited too.
#[tauri::command]
pub async fn admin_disable_invitees(
    inviter_user_id: String,
    transitive: bool,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = disable_invitees_body(&inviter_user_id, transitive)?;
    admin_refusable_task("POST", "/api/invitations/disable-invitees".to_string(), Some(body)).await
}

/// Invite a user. Rejects with the panel's refusal, as `admin_create_user`.
#[tauri::command]
pub async fn admin_create_invitation(data: serde_json::Value) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", "/api/invitations".to_string(), Some(data.to_string())).await
}

// ===========================================================================
// Domains (the multi-domain relay)
// ===========================================================================

/// `/api/domains/<name><rest>` — the panel decides what a domain name is
/// and answers a refusal for one it does not have.
fn domain_path(name: &str, rest: &str) -> String {
    format!("/api/domains/{}{}", url_encode(name), rest)
}

/// `/api/domains/<name>/members/<user>` — `user` a directory id or a username.
fn domain_member_path(name: &str, user: &str) -> String {
    domain_path(name, &format!("/members/{}", url_encode(user)))
}

#[tauri::command]
pub async fn admin_get_domains() -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", "/api/domains".to_string(), None).await
}

/// Add a domain, pending until activated. Rejects with the panel's refusal
/// (`code` `domain_overlap`, `invalid_domain`).
#[tauri::command]
pub async fn admin_add_domain(name: String) -> Result<serde_json::Value, serde_json::Value> {
    let body = serde_json::json!({ "name": name }).to_string();
    admin_refusable_task("POST", "/api/domains".to_string(), Some(body)).await
}

#[tauri::command]
pub async fn admin_verify_domain_dns(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", domain_path(&name, "/verify-dns"), None).await
}

#[tauri::command]
pub async fn admin_activate_domain(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", domain_path(&name, "/activate"), None).await
}

/// Remove a domain. Rejects with the panel's refusal (`code`
/// `primary_domain`, or `domain_in_use` with `usedBy`).
#[tauri::command]
pub async fn admin_remove_domain(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", domain_path(&name, ""), None).await
}

#[tauri::command]
pub async fn admin_get_domain_members(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", domain_path(&name, "/members"), None).await
}

#[tauri::command]
pub async fn admin_add_domain_member(
    name: String,
    user: String,
    kind: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = domain_member_body(kind.as_deref())?;
    admin_refusable_task("PUT", domain_member_path(&name, &user), Some(body)).await
}

/// The body of a membership PUT: the kind when named — `member` or
/// `external`, anything else refused before the panel is asked.
fn domain_member_body(kind: Option<&str>) -> Result<String, serde_json::Value> {
    let body = match kind {
        None => serde_json::json!({}),
        Some(k @ ("member" | "external")) => serde_json::json!({ "kind": k }),
        Some(_) => return Err(refusal("A membership is of kind member or external".to_string())),
    };
    Ok(body.to_string())
}

#[tauri::command]
pub async fn admin_remove_domain_member(
    name: String,
    user: String,
) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", domain_member_path(&name, &user), None).await
}

/// The language of every page on the domain (one of core `PAGE_LANGUAGES`), or
/// `None` to clear it. The panel validates it. Rejects with the panel's
/// refusal (`code` `invalid_language`, `domain_not_found`).
#[tauri::command]
pub async fn admin_set_domain_language(
    name: String,
    language: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = serde_json::json!({ "language": language }).to_string();
    admin_refusable_task("PUT", domain_path(&name, "/language"), Some(body)).await
}

// --- Trusted publisher scopes ---

/// `/api/settings/trusted-scopes[/<scope>]`; the scope is encoded, and the
/// panel validates it.
fn trusted_scopes_path(scope: Option<&str>) -> String {
    match scope {
        None => "/api/settings/trusted-scopes".to_string(),
        Some(s) => format!("/api/settings/trusted-scopes/{}", url_encode(s)),
    }
}

/// The relay's trusted publisher scopes: `builtIn`, `additional`, `effective`.
#[tauri::command]
pub async fn admin_get_trusted_scopes() -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", trusted_scopes_path(None), None).await
}

/// Trust one more npm scope. Rejects with the panel's refusal (`code`
/// `invalid_scope`, `builtin_scope`, `scope_already_trusted`,
/// `registry_credential_required`, `registry_lacks_scope`, …).
#[tauri::command]
pub async fn admin_add_trusted_scope(scope: String) -> Result<serde_json::Value, serde_json::Value> {
    let body = serde_json::json!({ "scope": scope }).to_string();
    admin_refusable_task("POST", trusted_scopes_path(None), Some(body)).await
}

/// Stop trusting a scope. Rejects with the panel's refusal (`scope_in_use`
/// with the `plugins` and `policies` that use it, `scope_not_trusted`, …).
#[tauri::command]
pub async fn admin_remove_trusted_scope(
    scope: String,
) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", trusted_scopes_path(Some(&scope)), None).await
}

// --- Calls and events between app plugins: applied shelves ---

/// `/api/peers/shelves/<id>`, for an id a shelf could have: a DNS label.
fn peer_shelf_path(shelf_id: &str) -> Result<String, serde_json::Value> {
    let valid = !shelf_id.is_empty()
        && shelf_id.len() <= 63
        && shelf_id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !shelf_id.starts_with('-')
        && !shelf_id.ends_with('-');
    if !valid {
        return Err(refusal("A shelf id is a DNS label".to_string()));
    }
    Ok(format!("/api/peers/shelves/{}", shelf_id))
}

/// Every plugin's provides and consumes, every applied shelf with its edges
/// (`effective` or `pending` with the reason), and each consumer's channel.
#[tauri::command]
pub async fn admin_get_peers() -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", "/api/peers".to_string(), None).await
}

/// Apply a shelf's scope graph to the relay (replacing that shelf's edges).
/// Rejects with the panel's refusal (`code` `not_declared`, `major_mismatch`,
/// `cycle`).
#[tauri::command]
pub async fn admin_apply_peer_shelf(
    shelf_id: String,
    scopes: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = peer_shelf_path(&shelf_id)?;
    let body = serde_json::json!({ "scopes": scopes }).to_string();
    admin_refusable_task("PUT", path, Some(body)).await
}

/// Remove a shelf's edges from the relay.
#[tauri::command]
pub async fn admin_remove_peer_shelf(shelf_id: String) -> Result<serde_json::Value, serde_json::Value> {
    let path = peer_shelf_path(&shelf_id)?;
    admin_refusable_task("DELETE", path, None).await
}

// --- A domain's brand on its auth pages ---

/// `/api/domains/<name>/branding<rest>`.
fn domain_branding_path(name: &str, rest: &str) -> String {
    domain_path(name, &format!("/branding{}", rest))
}

/// `/api/domains/<name>/branding/<kind>` for the two assets a brand carries.
fn domain_branding_asset_path(name: &str, kind: &str) -> Result<String, serde_json::Value> {
    match kind {
        "logo" | "favicon" => Ok(domain_branding_path(name, &format!("/{}", kind))),
        _ => Err(refusal("A brand asset is the logo or the favicon".to_string())),
    }
}

/// The brand without its blobs (`branding: null` for none). Rejects with
/// the panel's refusal (`code` `unknown_domain`).
#[tauri::command]
pub async fn admin_get_domain_branding(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", domain_branding_path(&name, ""), None).await
}

/// Set the brand's fields (`{ name, tagline?, theme?, accent?, supportEmail?,
/// supportUrl?, ifRevision? }`). Rejects with the panel's refusal (`code`
/// `invalid_branding` with `errors` by field, `revision_mismatch` with `revision`).
#[tauri::command]
pub async fn admin_update_domain_branding(
    name: String,
    fields: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    if !fields.is_object() {
        return Err(refusal("A brand is a JSON object of its fields".to_string()));
    }
    let path = domain_branding_path(&name, "");
    tokio::task::spawn_blocking(move || {
        let body = fields.to_string();
        admin_refusable("PUT", &path, Some(&body))
    })
    .await
    .map_err(|e| refusal(format!("Task failed: {}", e)))?
}

/// Remove the brand: back to the stock sign-in page.
#[tauri::command]
pub async fn admin_remove_domain_branding(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", domain_branding_path(&name, ""), None).await
}

/// Set the logo or the favicon from base64 `data` (the body reaches curl on
/// stdin, never an argument — up to 512 KiB of PNG). Rejects with the
/// panel's refusal (`code` `invalid_image` with `reason`, `asset_too_large`,
/// `no_branding`, `revision_mismatch`).
#[tauri::command]
pub async fn admin_set_domain_branding_asset(
    name: String,
    kind: String,
    data: String,
    if_revision: Option<u64>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = domain_branding_asset_path(&name, &kind)?;
    tokio::task::spawn_blocking(move || {
        let mut body = serde_json::Map::new();
        body.insert("data".to_string(), serde_json::Value::String(data));
        if let Some(revision) = if_revision {
            body.insert("ifRevision".to_string(), serde_json::json!(revision));
        }
        let body = serde_json::Value::Object(body).to_string();
        admin_refusable("PUT", &path, Some(&body))
    })
    .await
    .map_err(|e| refusal(format!("Task failed: {}", e)))?
}

/// Remove the logo or the favicon.
#[tauri::command]
pub async fn admin_remove_domain_branding_asset(
    name: String,
    kind: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = domain_branding_asset_path(&name, &kind)?;
    admin_refusable_task("DELETE", path, None).await
}

/// The rendered stylesheet and the English title and footer, for a preview.
/// Rejects with the panel's refusal (`code` `no_branding`, `authelia_unavailable`).
#[tauri::command]
pub async fn admin_get_domain_branding_preview(
    name: String,
) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", domain_branding_path(&name, "/preview"), None).await
}

// --- Mail: the relay's transport and a domain's override (mail-design.md §3.5) ---

/// `/api/settings/mail<rest>` for the relay (`domain` `None`), else
/// `/api/domains/<name>/mail<rest>`.
fn mail_path(domain: Option<&str>, rest: &str) -> String {
    match domain {
        None => format!("/api/settings/mail{}", rest),
        Some(name) => domain_path(name, &format!("/mail{}", rest)),
    }
}

/// A JSON object body, or a refusal naming what it should have been. Bodies
/// of the mail commands may carry a password or a client secret: they reach
/// curl on stdin (never an argument), and nothing here logs them or puts
/// them into an error.
fn mail_object_body(input: serde_json::Value, what: &str) -> Result<String, serde_json::Value> {
    if !input.is_object() {
        return Err(refusal(format!("{} is a JSON object", what)));
    }
    Ok(input.to_string())
}

/// The relay's transport (`domain` `None`) or a domain's override:
/// `{ transport }`, `transport` null when none. Never a secret.
#[tauri::command]
pub async fn admin_get_mail(domain: Option<String>) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", mail_path(domain.as_deref(), ""), None).await
}

/// Set an `smtp` transport, checked before it is stored (`password` omitted
/// keeps the stored one). Rejects with the panel's refusal (`code`
/// `mail_check_failed` with `reason`, `invalid_ca_pem`, `password_required`,
/// `mail_sender_host_taken`).
#[tauri::command]
pub async fn admin_set_mail_smtp(
    domain: Option<String>,
    input: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = mail_object_body(input, "An SMTP transport")?;
    admin_refusable_task("PUT", mail_path(domain.as_deref(), ""), Some(body)).await
}

/// Start Google's consent for a `gmail-api` transport: `{ authorizeUrl,
/// expiresAt }`. The body carries the OAuth client secret.
#[tauri::command]
pub async fn admin_start_mail_google_consent(
    domain: Option<String>,
    input: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = mail_object_body(input, "A Google consent request")?;
    admin_refusable_task("POST", mail_path(domain.as_deref(), "/google/start"), Some(body)).await
}

/// Change the sender, its name or the daily limit (`PATCH`).
#[tauri::command]
pub async fn admin_update_mail(
    domain: Option<String>,
    input: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = mail_object_body(input, "A mail change")?;
    admin_refusable_task("PATCH", mail_path(domain.as_deref(), ""), Some(body)).await
}

/// A domain's sender over the relay's transport (`PUT …/mail/sender`).
#[tauri::command]
pub async fn admin_set_domain_mail_sender(
    name: String,
    input: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = mail_object_body(input, "A sender")?;
    admin_refusable_task("PUT", mail_path(Some(&name), "/sender"), Some(body)).await
}

/// End a provider's limit refusal early.
#[tauri::command]
pub async fn admin_resume_mail(domain: Option<String>) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", mail_path(domain.as_deref(), "/resume"), None).await
}

/// Remove the transport or override (a Google grant revoked, best effort).
#[tauri::command]
pub async fn admin_clear_mail(domain: Option<String>) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", mail_path(domain.as_deref(), ""), None).await
}

/// Send a test mail to `to`: `{ mail: { status, error? } }`.
#[tauri::command]
pub async fn admin_send_test_mail(
    domain: Option<String>,
    to: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let body = serde_json::json!({ "to": to }).to_string();
    admin_refusable_task("POST", mail_path(domain.as_deref(), "/test"), Some(body)).await
}

/// Move a plugin to another active domain. Rejects with the panel's refusal
/// (409 while one of its surfaces is served).
#[tauri::command]
pub async fn admin_set_plugin_domain(
    name: String,
    domain: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = web_surface_path(&name, "domain")?;
    let body = serde_json::json!({ "domain": domain }).to_string();
    admin_refusable_task("PUT", path, Some(body)).await
}

/// Revoke a pending invitation, delete one that ended, mark one being
/// accepted (`action` says which). Rejects with the panel's refusal.
#[tauri::command]
pub async fn admin_revoke_invitation(id: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", format!("/api/invitations/{}", url_encode(&id)), None).await
}

/// The body of a reissue: `{ "mail": … }` when the administrator chose,
/// else `{}` — the panel then mails as on creation (not for an invitation
/// granting `admins` or a `feria-*` group).
fn reissue_body(mail: Option<bool>) -> String {
    match mail {
        Some(mail) => serde_json::json!({ "mail": mail }).to_string(),
        None => "{}".to_string(),
    }
}

/// A new link for a pending invitation (the old one stops working), mailed
/// as `mail` says (omitted: as on creation); the link is answered once.
/// Rejects with the panel's refusal (`code` `not_found`,
/// `invitation_not_pending`, `username_taken`, `reissue_rate`).
#[tauri::command]
pub async fn admin_reissue_invitation(
    id: String,
    mail: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = format!("/api/invitations/{}/reissue", url_encode(&id));
    admin_refusable_task("POST", path, Some(reissue_body(mail))).await
}

// ===========================================================================
// Sites
// ===========================================================================

#[tauri::command]
pub async fn admin_get_sites() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/sites"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_site(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/sites", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_site(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/sites/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_site(id: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/sites/{}", url_encode(&id));
        admin_patch(&path, &data.to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_site_files(site_id: String, path: Option<String>) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let query = match path.as_deref() {
            Some(p) if p != "." => format!("?path={}", url_encode(p)),
            _ => String::new(),
        };
        let api_path = format!("/api/sites/{}/files{}", url_encode(&site_id), query);
        admin_get(&api_path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_upload_site_files(
    site_id: String,
    path: Option<String>,
    file_paths: Vec<String>,
) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let cfg = config::load_admin_config()?;
        let api_path = format!("/api/sites/{}/files", url_encode(&site_id));
        let query = match path.as_deref() {
            Some(p) if p != "." => Some(format!("path={}", url_encode(p))),
            _ => None,
        };
        let body = api::curl_panel_admin_multipart(
            &cfg,
            &api_path,
            &file_paths,
            query.as_deref(),
        )?;
        serde_json::from_str(&body)
            .map_err(|e| format!("Failed to parse response: {} — body: {}", e, body))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_site_file(site_id: String, file_path: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let api_path = format!("/api/sites/{}/files", url_encode(&site_id));
        let body = serde_json::json!({ "path": file_path }).to_string();
        admin_delete(&api_path, Some(&body))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_verify_site_dns(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/sites/{}/verify-dns", url_encode(&id));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Certificates
// ===========================================================================

#[tauri::command]
pub async fn admin_get_certs() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/certs"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_renew_cert(domain: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/certs/{}/renew", url_encode(&domain));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_rotate_mtls() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_post("/api/certs/mtls/rotate", None))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_download_mtls() -> Result<String, String> {
    tokio::task::spawn_blocking(|| {
        let cfg = config::load_admin_config()?;
        let dest = config::agent_dir().join("admin-client.p12");
        api::curl_panel_admin_binary(&cfg, "/api/certs/mtls/download", &dest)?;
        Ok(dest.to_string_lossy().to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_auth_mode() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/certs/admin/auth-mode"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_auto_renew_status() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/certs/auto-renew-status"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_agent_certs() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/certs/agent"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_generate_agent_cert(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/certs/agent", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_revoke_agent_cert(label: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/certs/agent/{}", url_encode(&label));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_enrollment_token(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/certs/agent/enroll", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_revoke_enrollment_token(label: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/certs/agent/enroll/{}", url_encode(&label));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_agent_capabilities(label: String, capabilities: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/certs/agent/{}/capabilities", url_encode(&label));
        let body = serde_json::json!({ "capabilities": capabilities }).to_string();
        admin_patch(&path, &body)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_agent_allowed_sites(label: String, allowed_sites: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/certs/agent/{}/allowed-sites", url_encode(&label));
        let body = serde_json::json!({ "allowedSites": allowed_sites }).to_string();
        admin_patch(&path, &body)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_download_agent_cert(label: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        validate_label(&label)?;
        let cfg = config::load_admin_config()?;
        let dest = config::agent_dir().join(format!("{}.p12", label));
        let path = format!("/api/certs/agent/{}/download", url_encode(&label));
        api::curl_panel_admin_binary(&cfg, &path, &dest)?;
        Ok(dest.to_string_lossy().to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Services + System
// ===========================================================================

#[tauri::command]
pub async fn admin_get_services() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/services"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_service_action(name: String, action: String) -> Result<serde_json::Value, String> {
    if !matches!(action.as_str(), "start" | "stop" | "restart") {
        return Err("Action must be 'start', 'stop', or 'restart'".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/services/{}/{}", url_encode(&name), url_encode(&action));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_system_stats() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/system/stats"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Tickets
// ===========================================================================

#[tauri::command]
pub async fn admin_get_ticket_scopes() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tickets/scopes"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_ticket_scope(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/tickets/scopes", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_ticket_scope(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tickets/scopes/{}", url_encode(&name));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_ticket_instances() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tickets/instances"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_ticket_instance(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tickets/instances/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_ticket_assignments() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tickets/assignments"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_ticket_assignment(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/tickets/assignments", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_ticket_assignment(agent_label: String, instance_scope: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tickets/assignments/{}/{}", url_encode(&agent_label), url_encode(&instance_scope));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_tickets() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tickets"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_revoke_ticket(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tickets/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_ticket_sessions() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tickets/sessions"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_kill_ticket_session(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tickets/sessions/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Plugins
// ===========================================================================

#[tauri::command]
pub async fn admin_get_plugins() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/plugins"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_install_plugin(package_name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let body = serde_json::json!({ "packageName": package_name }).to_string();
        admin_post("/api/plugins/install", Some(&body))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_enable_plugin(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/enable", url_encode(&name));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_disable_plugin(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/disable", url_encode(&name));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_uninstall_plugin(
    name: String,
    force: Option<bool>,
    purge: Option<bool>,
    break_peers: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}{}", url_encode(&name), removal_query(force, purge, break_peers));
        admin_operation("DELETE", &path, None)
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

// --- Hosting an agent-hosted plugin's agent half on an agent ---

#[tauri::command]
pub async fn admin_get_plugin_hosting(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hosting", url_encode(&name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_plugin_hosting_eligibility(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hosting/eligibility", url_encode(&name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_set_plugin_hosting(
    name: String,
    agent_label: String,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hosting", url_encode(&name));
        let body = serde_json::json!({ "agentLabel": agent_label }).to_string();
        admin_operation("POST", &path, Some(&body))
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

#[tauri::command]
pub async fn admin_clear_plugin_hosting(
    name: String,
    force: Option<bool>,
    purge: Option<bool>,
    break_peers: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        let path = format!(
            "/api/plugins/{}/hosting{}",
            url_encode(&name),
            removal_query(force, purge, break_peers)
        );
        admin_operation("DELETE", &path, None)
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

#[tauri::command]
pub async fn admin_get_plugin_operations(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/operations", url_encode(&name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_plugin_operation(name: String, id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/operations/{}", url_encode(&name), url_encode(&id));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Retained data: what agents keep of agent halves removed without purge ---

/// `/api/plugins/<name>/retained-data?agentLabel=<label>[&forget=true]`.
fn retained_data_path(name: &str, agent_label: &str, forget: bool) -> String {
    let mut query = serde_json::Map::new();
    query.insert("agentLabel".to_string(), serde_json::Value::String(agent_label.to_string()));
    if forget {
        query.insert("forget".to_string(), serde_json::Value::Bool(true));
    }
    format!(
        "/api/plugins/{}/retained-data{}",
        url_encode(name),
        query_string(&serde_json::Value::Object(query))
    )
}

#[tauri::command]
pub async fn admin_get_plugin_retained_data(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/retained-data", url_encode(&name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

/// Purge what agent `agent_label` keeps of the plugin's agent half — an
/// operation, push-gated as `uninstall`; a refusal keeps its `code`.
#[tauri::command]
pub async fn admin_purge_plugin_retained_data(
    name: String,
    agent_label: String,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        admin_operation("DELETE", &retained_data_path(&name, &agent_label, false), None)
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

/// Drop only the relay's record of what agent `agent_label` keeps; the
/// agent is not touched. A refusal keeps its `code` (`retained_data_in_use`).
#[tauri::command]
pub async fn admin_forget_plugin_retained_data(
    name: String,
    agent_label: String,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        admin_operation("DELETE", &retained_data_path(&name, &agent_label, true), None)
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

// --- Lifecycle hooks: review, approval, auto-approve; updating in place ---

#[tauri::command]
pub async fn admin_get_plugin_hooks(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hooks", url_encode(&name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

/// The body of `POST /api/plugins/:name/hooks/approve`: the digest that was
/// shown (`null` for an update with no relay hooks or agent half) and, for a
/// pending update, its version — left out when there is none, as the panel
/// takes no `null` version.
fn approve_hooks_body(digest: Option<String>, version: Option<String>) -> serde_json::Value {
    let mut body = serde_json::Map::new();
    body.insert("digest".to_string(), serde_json::json!(digest));
    if let Some(version) = version {
        body.insert("version".to_string(), serde_json::json!(version));
    }
    serde_json::Value::Object(body)
}

#[tauri::command]
pub async fn admin_approve_plugin_hooks(
    name: String,
    digest: Option<String>,
    version: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hooks/approve", url_encode(&name));
        let body = approve_hooks_body(digest, version).to_string();
        // Approving a pending update starts it.
        admin_operation("POST", &path, Some(&body))
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

#[tauri::command]
pub async fn admin_set_plugin_hooks_auto_approve(name: String, enabled: bool) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hooks/auto-approve", url_encode(&name));
        let body = serde_json::json!({ "enabled": enabled }).to_string();
        admin_put(&path, &body)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_plugin(
    name: String,
    version: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/update", url_encode(&name));
        let body = match version {
            Some(v) => serde_json::json!({ "version": v }),
            None => serde_json::json!({}),
        }
        .to_string();
        admin_operation("POST", &path, Some(&body))
    })
    .await.map_err(|e| refusal(format!("Task failed: {}", e)))?
}

#[tauri::command]
pub async fn admin_discard_plugin_update(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/update", url_encode(&name));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Settings of an agent-hosted plugin (kept by its agent half) ---

/// A refused panel request as the settings commands reject with it: the
/// panel's message (`error`, with what a failed validation found), the HTTP
/// `status`, and what the panel UI acts on — `code`, `reasons`,
/// `operationId`, `errors` (a message per setting, or `_` — or a brand's
/// list of `{ field, message }`), a refused image's `reason`, the current
/// `revision` (`revision_mismatch`) and the `hosting` (`hosting_offline`).
/// Built from the panel's answer only, never from the request, so a secret
/// of the change cannot end up in it (the panel's messages hold no value).
fn panel_refusal(status: u16, body: &str) -> serde_json::Value {
    let value = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .filter(|v| v.is_object());
    let error = value
        .as_ref()
        .and_then(api::panel_error_text)
        .unwrap_or_else(|| {
            let text = body.trim();
            if text.is_empty() {
                format!("Request failed with status {}", status)
            } else {
                format!("Request failed with status {}: {}", status, safe_error_body(text))
            }
        });
    let mut answer = serde_json::Map::new();
    answer.insert("error".to_string(), serde_json::Value::String(error));
    answer.insert("status".to_string(), serde_json::Value::from(status));
    if let Some(value) = value {
        for key in REFUSAL_FIELDS {
            if let Some(field) = value.get(key).filter(|f| refusal_field_kept(key, f)) {
                answer.insert(key.to_string(), field.clone());
            }
        }
    }
    serde_json::Value::Object(answer)
}

/// What `panel_refusal` passes on beyond the message and the status.
const REFUSAL_FIELDS: [&str; 8] =
    ["code", "reasons", "operationId", "errors", "reason", "revision", "hosting", "consumers"];

/// Whether a field of a refusal has the shape the panel UI reads it in.
fn refusal_field_kept(key: &str, field: &serde_json::Value) -> bool {
    match key {
        "code" | "operationId" | "reason" => field.is_string(),
        "reasons" | "consumers" => field.is_array(),
        // A settings refusal's map, or a brand refusal's list by field.
        "errors" => field.is_object() || field.is_array(),
        "revision" => field.is_u64(),
        "hosting" => field.is_object() || field.is_null(),
        _ => false,
    }
}

/// Helper: a panel request whose refusal the panel UI answers by what the
/// panel sent with it. Resolves with the panel's JSON body on a 2xx status;
/// rejects with `panel_refusal` otherwise, or with `{ error }` when the
/// request did not complete.
fn admin_refusable(
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Result<serde_json::Value, serde_json::Value> {
    let cfg = config::load_admin_config().map_err(refusal)?;
    let (status, resp) = api::curl_panel_admin_status(&cfg, method, path, body).map_err(refusal)?;
    if !(200..300).contains(&status) {
        return Err(panel_refusal(status, &resp));
    }
    serde_json::from_str(&resp).map_err(|e| {
        refusal(format!("Failed to parse response: {} — body: {}", e, safe_error_body(&resp)))
    })
}

/// `admin_refusable` on a blocking thread, for the commands that await it.
async fn admin_refusable_task(
    method: &'static str,
    path: String,
    body: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    tokio::task::spawn_blocking(move || admin_refusable(method, &path, body.as_deref()))
        .await
        .map_err(|e| refusal(format!("Task failed: {}", e)))?
}

/// `/api/plugins/<name>/<rest>`, for a name the panel could have given a plugin.
fn plugin_api_path(name: &str, rest: &str) -> Result<String, serde_json::Value> {
    crate::local_plugins::validate_plugin_name(name).map_err(refusal)?;
    Ok(format!("/api/plugins/{}/{}", url_encode(name), rest))
}

/// `/api/plugins/<name>/settings`, for a name the panel could have given a plugin.
fn plugin_settings_path(name: &str) -> Result<String, serde_json::Value> {
    plugin_api_path(name, "settings")
}

/// The settings of a plugin whose manifest declares them: the fields, each
/// non-secret field's effective value, a secret only as `{ set, setAt }`,
/// and the hosting. Rejects with the panel's refusal (`code` `no_settings`).
#[tauri::command]
pub async fn admin_get_plugin_settings(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", plugin_settings_path(&name)?, None).await
}

/// A partial change `{ revision, values?, secrets? }`, answered with the new
/// settings. The body carries secrets: it reaches curl on stdin (never an
/// argument), and nothing here logs it or puts it into an error. Rejects
/// with the panel's refusal — `code` (`revision_mismatch` with `revision`,
/// `hosting_offline` with `hosting`, …) and `errors` per setting.
#[tauri::command]
pub async fn admin_update_plugin_settings(
    name: String,
    data: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = plugin_settings_path(&name)?;
    if !data.is_object() {
        return Err(refusal(
            "A settings change is a JSON object: { revision, values?, secrets? }".to_string(),
        ));
    }
    tokio::task::spawn_blocking(move || {
        let body = data.to_string();
        drop(data);
        admin_refusable("PUT", &path, Some(&body))
    })
    .await
    .map_err(|e| refusal(format!("Task failed: {}", e)))?
}

// --- People of an agent-hosted plugin that declares identity ---

/// A read of the plugin's people (`identity`, `audience`, `entitlements`).
/// Rejects with the panel's refusal (`code` `no_identity` for a plugin that
/// declares none, `gatekeeper_unavailable`).
async fn plugin_people_get(name: String, rest: &'static str) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", plugin_api_path(&name, rest)?, None).await
}

/// The identity block the plugin declares, its approval and readiness, the
/// feed's state, its audience in numbers and the erasures pending.
#[tauri::command]
pub async fn admin_get_plugin_identity(name: String) -> Result<serde_json::Value, serde_json::Value> {
    plugin_people_get(name, "identity").await
}

/// The plugin's audience — members and tombstones, in seq order.
#[tauri::command]
pub async fn admin_get_plugin_audience(name: String) -> Result<serde_json::Value, serde_json::Value> {
    plugin_people_get(name, "audience").await
}

/// The OIDC clients the plugin declares (metadata, never a secret), each
/// user-facing one with its grants.
#[tauri::command]
pub async fn admin_get_plugin_oidc_clients(name: String) -> Result<serde_json::Value, serde_json::Value> {
    plugin_people_get(name, "oidc-clients").await
}

/// The policy of the plugin's delegated invitations, whether it can be
/// invited into now, and its inviting roles.
#[tauri::command]
pub async fn admin_get_plugin_invitation_policy(name: String) -> Result<serde_json::Value, serde_json::Value> {
    plugin_people_get(name, "invitation-policy").await
}

/// Set the whole policy (`{ enabled, emailDomains, maxOpenPerInviter?,
/// maxJoined?, lifetimeDays? }`). Rejects with the panel's refusal (`code`
/// `invalid_policy`, `invitations_unavailable`).
#[tauri::command]
pub async fn admin_set_plugin_invitation_policy(
    name: String,
    policy: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = plugin_api_path(&name, "invitation-policy")?;
    admin_refusable_task("PUT", path, Some(policy.to_string())).await
}

/// The role grants on the plugin, and how many of its grants carry no roles.
#[tauri::command]
pub async fn admin_get_plugin_entitlements(name: String) -> Result<serde_json::Value, serde_json::Value> {
    plugin_people_get(name, "entitlements").await
}

/// Give a user or a Lamaste group exactly these roles on the plugin:
/// `{ principalType, principalId, roles }`. Rejects with the panel's refusal
/// (`code` `unknown_roles`, `user_not_found`, `group_not_found`,
/// `gatekeeper_unavailable`).
#[tauri::command]
pub async fn admin_set_plugin_entitlement(
    name: String,
    data: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = plugin_api_path(&name, "entitlements")?;
    if !data.is_object() {
        return Err(refusal(
            "An entitlement is a JSON object: { principalType, principalId, roles }".to_string(),
        ));
    }
    admin_refusable_task("PUT", path, Some(data.to_string())).await
}

/// `/api/plugins/<name>/entitlements?principalType=…&principalId=…`.
fn entitlement_path(
    name: &str,
    principal_type: &str,
    principal_id: &str,
) -> Result<String, serde_json::Value> {
    Ok(format!(
        "{}?principalType={}&principalId={}",
        plugin_api_path(name, "entitlements")?,
        url_encode(principal_type),
        url_encode(principal_id)
    ))
}

/// Revoke every role grant the principal holds on the plugin (`code`
/// `entitlement_not_found` when there is none).
#[tauri::command]
pub async fn admin_remove_plugin_entitlement(
    name: String,
    principal_type: String,
    principal_id: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = entitlement_path(&name, &principal_type, &principal_id)?;
    admin_refusable_task("DELETE", path, None).await
}

/// Sync the plugin's audience to its agent half now; `reconcile` replays
/// everything and counts what was out of step. Answered with
/// `{ ok, result, sync }` — `ok` false when the sync was skipped or failed.
#[tauri::command]
pub async fn admin_sync_plugin_identity(
    name: String,
    reconcile: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = plugin_api_path(&name, "identity/sync")?;
    let body = serde_json::json!({ "reconcile": reconcile.unwrap_or(false) }).to_string();
    admin_refusable_task("POST", path, Some(body)).await
}

// --- Web surface of an agent-hosted plugin ---
//
// Refusals carry the panel's `code`: `no_web_surface`, `no_identity`,
// `exists`, `bound_to_tunnel`, `hostname_taken`, `not_bound`,
// `shared_tunnel`, `tunnel_disabled`, `not_hosted`, `not_approved`,
// `web_tree`, `gatekeeper`, `not_found`.

/// The longest plugin name the panel accepts in a path.
const PLUGIN_NAME_MAX: usize = 100;

/// `/api/plugins/<name>/<rest>` for the web-surface routes, whose plugin
/// name the panel caps at `PLUGIN_NAME_MAX` characters.
fn web_surface_path(name: &str, rest: &str) -> Result<String, serde_json::Value> {
    if name.len() > PLUGIN_NAME_MAX {
        return Err(refusal(format!(
            "A plugin name is at most {} characters",
            PLUGIN_NAME_MAX
        )));
    }
    plugin_api_path(name, rest)
}

/// `subdomain`, when it is a DNS label: 1–63 lowercase letters, digits and
/// inner hyphens.
fn dns_label(subdomain: &str) -> Result<&str, serde_json::Value> {
    let bytes = subdomain.as_bytes();
    let valid = (1..=63).contains(&bytes.len())
        && bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && bytes.first() != Some(&b'-')
        && bytes.last() != Some(&b'-');
    if !valid {
        return Err(refusal(format!("\"{}\" is not a DNS label", subdomain)));
    }
    Ok(subdomain)
}

/// `access_mode`, when it is one a web surface's site can have.
fn web_surface_access_mode(access_mode: &str) -> Result<&str, serde_json::Value> {
    match access_mode {
        "authenticated" | "restricted" => Ok(access_mode),
        _ => Err(refusal(format!(
            "\"{}\" is not an access mode (authenticated or restricted)",
            access_mode
        ))),
    }
}

/// `id`, when it has the shape of a tunnel id the panel accepts in a move:
/// 1–64 ASCII letters, digits and hyphens.
fn move_tunnel_id(id: &str) -> Result<&str, serde_json::Value> {
    let valid = (1..=64).contains(&id.len())
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if !valid {
        return Err(refusal(format!("\"{}\" is not a tunnel id", id)));
    }
    Ok(id)
}

/// The body of a create: `{ subdomain?, accessMode? }`, each left out when
/// not given so the panel falls back to what the plugin declares.
fn create_web_surface_body(
    subdomain: Option<&str>,
    access_mode: Option<&str>,
) -> Result<String, serde_json::Value> {
    let mut body = serde_json::Map::new();
    if let Some(subdomain) = subdomain {
        body.insert("subdomain".to_string(), dns_label(subdomain)?.into());
    }
    if let Some(access_mode) = access_mode {
        body.insert("accessMode".to_string(), web_surface_access_mode(access_mode)?.into());
    }
    Ok(serde_json::Value::Object(body).to_string())
}

/// What the plugin's installed version declares as its web surface, the
/// site it owns, whether that site is served (and why not), its trees, the
/// tunnel still bound as its user surface, and the subdomain on offer.
/// Answered with `{ webSurface }`.
#[tauri::command]
pub async fn admin_get_plugin_web_surface(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", web_surface_path(&name, "web-surface")?, None).await
}

/// Create the plugin's site on `subdomain` (default: the declared one) with
/// `access_mode` (default: the declared one). Answered with `{ webSurface }`.
#[tauri::command]
pub async fn admin_create_plugin_web_surface(
    name: String,
    subdomain: Option<String>,
    access_mode: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = web_surface_path(&name, "web-surface")?;
    let body = create_web_surface_body(subdomain.as_deref(), access_mode.as_deref())?;
    admin_refusable_task("POST", path, Some(body)).await
}

/// Hand the host of tunnel `tunnel_id` — bound as the plugin's user surface
/// and to nothing else — to its web surface; the tunnel stays, disabled and
/// unbound. Answered with `{ webSurface }`.
#[tauri::command]
pub async fn admin_move_plugin_web_surface(
    name: String,
    tunnel_id: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = web_surface_path(&name, "web-surface/move")?;
    let body = serde_json::json!({ "tunnelId": move_tunnel_id(&tunnel_id)? }).to_string();
    admin_refusable_task("POST", path, Some(body)).await
}

/// Delete the plugin's site, its trees and the grants on it. Answered with
/// `{ ok: true }`.
#[tauri::command]
pub async fn admin_delete_plugin_web_surface(name: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", web_surface_path(&name, "web-surface")?, None).await
}

// --- Audit log and panel notifications ---

/// `?key=value&…` from a JSON object of query values (strings, numbers, booleans).
fn query_string(query: &serde_json::Value) -> String {
    let mut parts = Vec::new();
    if let Some(map) = query.as_object() {
        for (key, value) in map {
            let text = match value {
                serde_json::Value::String(s) if !s.is_empty() => s.clone(),
                serde_json::Value::Number(n) => n.to_string(),
                serde_json::Value::Bool(b) => b.to_string(),
                _ => continue,
            };
            parts.push(format!("{}={}", url_encode(key), url_encode(&text)));
        }
    }
    if parts.is_empty() { String::new() } else { format!("?{}", parts.join("&")) }
}

#[tauri::command]
pub async fn admin_get_audit_log(query: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_get(&format!("/api/audit{}", query_string(&query))))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_notifications(query: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        admin_get(&format!("/api/notifications{}", query_string(&query)))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_mark_notifications_read(target: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        admin_post("/api/notifications/read", Some(&target.to_string()))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_rotate_plugin_hosting_secret(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/{}/hosting/rotate-secret", url_encode(&name));
        admin_post(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_fetch_plugin_bundle(name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let cfg = config::load_admin_config()?;
        let path = format!("/api/{}/panel.js", url_encode(&name));
        api::curl_panel_admin(&cfg, "GET", &path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_push_install_config() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/plugins/push-install/config"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_push_install_config(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_patch("/api/plugins/push-install/config", &data.to_string()))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_push_install_policies() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/plugins/push-install/policies"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_push_install_policy(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/plugins/push-install/policies", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_push_install_policy(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/push-install/policies/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_enable_push_install(label: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/push-install/enable/{}", url_encode(&label));
        admin_post(&path, Some(&data.to_string()))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_disable_push_install(label: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/push-install/enable/{}", url_encode(&label));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_push_install_command(label: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/push-install/{}", url_encode(&label));
        admin_post(&path, Some(&data.to_string()))
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_push_install_sessions() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/plugins/push-install/sessions"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// System Update
// ===========================================================================

#[tauri::command]
pub async fn admin_trigger_panel_update(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/system/update", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Storage
// ===========================================================================

#[tauri::command]
pub async fn admin_register_storage_server(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/storage/servers", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_storage_servers() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/storage/servers"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_storage_server(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        validate_server_id(&id)?;
        let path = format!("/api/storage/servers/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_storage_binding(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/storage/bindings", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_storage_bindings() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/storage/bindings"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_storage_binding(plugin_name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/storage/bindings/{}", url_encode(&plugin_name));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_storage_binding(plugin_name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/storage/bindings/{}", url_encode(&plugin_name));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Identity
// ===========================================================================

#[tauri::command]
pub async fn admin_get_identity_self() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/identity/self"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_identity_users() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/identity/users"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_identity_user(username: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/identity/users/{}", url_encode(&username));
        admin_get(&path)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_identity_groups() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/identity/groups"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Plugins: Push Install Policy Update
// ===========================================================================

#[tauri::command]
pub async fn admin_update_push_install_policy(id: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/plugins/push-install/policies/{}", url_encode(&id));
        admin_patch(&path, &data.to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

// ===========================================================================
// Tunnels
// ===========================================================================

#[tauri::command]
pub async fn admin_get_tunnels() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tunnels"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_tunnel(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/tunnels", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_tunnel(id: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tunnels/{}", url_encode(&id));
        admin_patch(&path, &data.to_string())
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_tunnel(id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/tunnels/{}", url_encode(&id));
        admin_delete(&path, None)
    })
    .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_get_tunnel_agent_config() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/tunnels/agent-config"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

/// `route`, when it is a plugin route as the panel binds a user surface for
/// one: lowercase letters, digits and inner hyphens, at most 64 characters.
fn plugin_route(route: &str) -> Result<&str, serde_json::Value> {
    let bytes = route.as_bytes();
    let valid = !bytes.is_empty()
        && bytes.len() <= 64
        && bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && bytes.first() != Some(&b'-')
        && bytes.last() != Some(&b'-');
    if !valid {
        return Err(refusal(format!("\"{}\" is not a plugin route", route)));
    }
    Ok(route)
}

/// `/api/tunnels/<id>/user-surface`, followed by `/<route>` when one is given.
fn user_surface_path(id: &str, route: Option<&str>) -> Result<String, serde_json::Value> {
    if !is_canonical_uuid(id) {
        return Err(refusal(format!("\"{}\" is not a tunnel id", id)));
    }
    let path = format!("/api/tunnels/{}/user-surface", id);
    match route {
        None => Ok(path),
        Some(route) => Ok(format!("{}/{}", path, plugin_route(route)?)),
    }
}

/// Serve plugin `route`'s user surface on the tunnel's host. Answered with
/// `{ ok, changed, tunnel }` (the tunnel with its `userSurfaceStatus`);
/// rejects with the panel's refusal (`code` `user_surface_conflict` when
/// another host serves the route).
#[tauri::command]
pub async fn admin_bind_tunnel_user_surface(
    id: String,
    route: String,
    cross_agent: Option<bool>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = user_surface_path(&id, None)?;
    admin_refusable_task("PUT", path, Some(bind_user_surface_body(&route, cross_agent)?)).await
}

/// `{ route, crossAgent? }` — `crossAgent` only when it is `true`: serving a
/// route whose plugin another agent hosts is the administrator's explicit
/// decision, never a default.
fn bind_user_surface_body(route: &str, cross_agent: Option<bool>) -> Result<String, serde_json::Value> {
    let mut body = serde_json::json!({ "route": plugin_route(route)? });
    if cross_agent == Some(true) {
        body["crossAgent"] = serde_json::Value::Bool(true);
    }
    Ok(body.to_string())
}

/// Stop serving plugin `route`'s user surface on the tunnel's host.
#[tauri::command]
pub async fn admin_unbind_tunnel_user_surface(
    id: String,
    route: String,
) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", user_surface_path(&id, Some(&route))?, None).await
}

// ===========================================================================
// Native apps (native-apps-design.md): native clients of application hosts,
// their grants, and the plugins a web surface's site joins
// ===========================================================================

/// The longest native client slug (`lamaste-native-<slug>`).
const NATIVE_SLUG_MAX: usize = 40;

/// `/api/native-apps/<client id>[<rest>]`, for an id of the form
/// `lamaste-native-<slug>` (slug: 1–40 lowercase letters, digits and inner
/// hyphens).
fn native_app_path(client_id: &str, rest: &str) -> Result<String, serde_json::Value> {
    let slug = client_id.strip_prefix("lamaste-native-").unwrap_or("");
    let bytes = slug.as_bytes();
    let valid = (1..=NATIVE_SLUG_MAX).contains(&bytes.len())
        && bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && bytes.first() != Some(&b'-')
        && bytes.last() != Some(&b'-');
    if !valid {
        return Err(refusal(format!("\"{}\" is not a native client id", client_id)));
    }
    Ok(format!("/api/native-apps/{}{}", client_id, rest))
}

/// A grant's status filter: `live`, `ended` or `all`.
fn grant_status(status: Option<&str>) -> Result<Option<&str>, serde_json::Value> {
    match status {
        None | Some("") => Ok(None),
        Some(s @ ("live" | "ended" | "all")) => Ok(Some(s)),
        Some(other) => Err(refusal(format!("\"{}\" is not a grant status", other))),
    }
}

/// `/api/native-apps/<id>/grants`, with a person's directory id and a status when given.
fn native_grants_path(
    client_id: &str,
    user_id: Option<&str>,
    status: Option<&str>,
) -> Result<String, serde_json::Value> {
    let mut path = native_app_path(client_id, "/grants")?;
    let mut sep = '?';
    if let Some(user_id) = user_id.filter(|u| !u.is_empty()) {
        if !is_canonical_uuid(user_id) {
            return Err(refusal(format!("\"{}\" is not a directory user id", user_id)));
        }
        path.push_str(&format!("{}userId={}", sep, user_id));
        sep = '&';
    }
    if let Some(status) = grant_status(status)? {
        path.push_str(&format!("{}status={}", sep, status));
    }
    Ok(path)
}

/// A JSON object, as the panel's create and change bodies are.
fn object_body(data: &serde_json::Value) -> Result<String, serde_json::Value> {
    if !data.is_object() {
        return Err(refusal("The request body must be an object".to_string()));
    }
    Ok(data.to_string())
}

/// Every native client, its host resolved. Answered with `{ clients }`.
#[tauri::command]
pub async fn admin_list_native_apps() -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("GET", "/api/native-apps".to_string(), None).await
}

/// Register a native client for an application host. Answered with
/// `{ client, warnings? }`.
#[tauri::command]
pub async fn admin_create_native_app(data: serde_json::Value) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("POST", "/api/native-apps".to_string(), Some(object_body(&data)?)).await
}

/// Change a native client (enable or disable it with `{ enabled }`).
/// Answered with `{ client, warnings? }`.
#[tauri::command]
pub async fn admin_update_native_app(
    client_id: String,
    data: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = native_app_path(&client_id, "")?;
    admin_refusable_task("PATCH", path, Some(object_body(&data)?)).await
}

/// Delete a native client; its grants end.
#[tauri::command]
pub async fn admin_delete_native_app(client_id: String) -> Result<serde_json::Value, serde_json::Value> {
    admin_refusable_task("DELETE", native_app_path(&client_id, "")?, None).await
}

/// A native client's grants, per person and device. Answered with `{ grants }`.
#[tauri::command]
pub async fn admin_list_native_grants(
    client_id: String,
    user_id: Option<String>,
    status: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = native_grants_path(&client_id, user_id.as_deref(), status.as_deref())?;
    admin_refusable_task("GET", path, None).await
}

/// End one grant (one person on one device).
#[tauri::command]
pub async fn admin_revoke_native_grant(
    client_id: String,
    grant_id: String,
) -> Result<serde_json::Value, serde_json::Value> {
    if !is_canonical_uuid(&grant_id) {
        return Err(refusal(format!("\"{}\" is not a grant id", grant_id)));
    }
    let path = native_app_path(&client_id, &format!("/grants/{}", grant_id))?;
    admin_refusable_task("DELETE", path, None).await
}

/// End every grant a person holds with one native client.
#[tauri::command]
pub async fn admin_revoke_user_native_grants(
    client_id: String,
    user_id: String,
) -> Result<serde_json::Value, serde_json::Value> {
    if !is_canonical_uuid(&user_id) {
        return Err(refusal(format!("\"{}\" is not a directory user id", user_id)));
    }
    let path = native_app_path(&client_id, "/grants/revoke")?;
    let body = serde_json::json!({ "userId": user_id }).to_string();
    admin_refusable_task("POST", path, Some(body)).await
}

/// A person's grants with every native client. Answered with `{ grants }`.
#[tauri::command]
pub async fn admin_get_user_native_grants(
    username: String,
    status: Option<String>,
) -> Result<serde_json::Value, serde_json::Value> {
    let mut path = format!("{}/native-grants", user_path(&username)?);
    if let Some(status) = grant_status(status.as_deref())? {
        path.push_str(&format!("?status={}", status));
    }
    admin_refusable_task("GET", path, None).await
}

/// Join plugin `route`'s user surface to the site the plugin `name` owns.
/// Answered with `{ webSurface }`.
#[tauri::command]
pub async fn admin_join_web_surface_route(
    name: String,
    route: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = web_surface_path(&name, &format!("web-surface/routes/{}", plugin_route(&route)?))?;
    admin_refusable_task("PUT", path, None).await
}

/// Take plugin `route`'s user surface off the site again. Answered with `{ webSurface }`.
#[tauri::command]
pub async fn admin_leave_web_surface_route(
    name: String,
    route: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = web_surface_path(&name, &format!("web-surface/routes/{}", plugin_route(&route)?))?;
    admin_refusable_task("DELETE", path, None).await
}

// ===========================================================================
// Log Streaming (HTTP polling fallback — WebSocket bridge is future work)
// ===========================================================================

/// Start polling service logs via HTTP and emitting them as Tauri events.
/// Spawns a background task that polls every 2 seconds.
#[tauri::command]
pub async fn admin_start_log_stream(
    app_handle: tauri::AppHandle,
    service_name: String,
) -> Result<(), String> {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    let cancel_key = format!("log-stream-{}", service_name);
    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_clone = cancel.clone();

    // Store cancel flag in app state for stop command (max 5 concurrent streams)
    {
        let state = app_handle.state::<LogStreamState>();
        let mut streams = state.0.lock().map_err(|e| format!("Lock error: {}", e))?;
        // Stop existing stream for this service
        if let Some(old_cancel) = streams.get(&cancel_key) {
            old_cancel.store(true, Ordering::Relaxed);
        } else if streams.len() >= 5 {
            return Err("Too many concurrent log streams (max 5)".to_string());
        }
        streams.insert(cancel_key, cancel_clone);
    }

    let svc = service_name.clone();
    let cancel_key_for_cleanup = format!("log-stream-{}", svc);
    tokio::task::spawn(async move {
        let mut last_lines: usize = 0;
        loop {
            if cancel.load(Ordering::Relaxed) {
                break;
            }

            // Fetch logs via admin API
            let svc_clone = svc.clone();
            let result = tokio::task::spawn_blocking(move || {
                let cfg = config::load_admin_config()?;
                let path = format!("/api/services/{}/logs", url_encode(&svc_clone));
                api::curl_panel_admin(&cfg, "GET", &path, None)
            })
            .await;

            if let Ok(Ok(body)) = result {
                if let Ok(data) = serde_json::from_str::<serde_json::Value>(&body) {
                    if let Some(lines) = data.get("lines").and_then(|l| l.as_array()) {
                        // Emit only new lines since last poll
                        let new_lines = if lines.len() > last_lines {
                            &lines[last_lines..]
                        } else if lines.len() < last_lines {
                            // Log was rotated or truncated
                            lines.as_slice()
                        } else {
                            &[]
                        };

                        for line in new_lines {
                            let payload = serde_json::json!({
                                "service": svc,
                                "message": line.get("message").and_then(|m| m.as_str()).unwrap_or(""),
                                "timestamp": line.get("timestamp").and_then(|t| t.as_str()).unwrap_or(""),
                            });
                            let _ = app_handle.emit("admin-log-line", payload);
                        }
                        last_lines = lines.len();
                    }
                }
            }

            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        }

        // Clean up entry from state when task exits
        let state = app_handle.state::<LogStreamState>();
        if let Ok(mut streams) = state.0.lock() {
            streams.remove(&cancel_key_for_cleanup);
        };
    });

    Ok(())
}

/// Stop an active log stream for a service.
#[tauri::command]
pub async fn admin_stop_log_stream(
    app_handle: tauri::AppHandle,
    service_name: String,
) -> Result<(), String> {
    let cancel_key = format!("log-stream-{}", service_name);
    let state = app_handle.state::<LogStreamState>();
    let mut streams = state.0.lock().map_err(|e| format!("Lock error: {}", e))?;
    if let Some(cancel) = streams.remove(&cancel_key) {
        cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    Ok(())
}

/// State container for active log streams.
pub struct LogStreamState(pub std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>>);

// --- User Plugin Access ---

#[tauri::command]
pub async fn admin_get_user_access_grants() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/user-access/grants"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_user_access_grant(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/user-access/grants", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_revoke_user_access_grant(grant_id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/user-access/grants/{}", url_encode(&grant_id));
        admin_delete(&path, None)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Gatekeeper Groups ---

#[tauri::command]
pub async fn admin_get_gatekeeper_groups() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/gatekeeper/groups"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_gatekeeper_group(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_post("/api/gatekeeper/groups", Some(&data.to_string())))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_gatekeeper_group(name: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/gatekeeper/groups/{}", url_encode(&name));
        admin_patch(&path, &data.to_string())
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_delete_gatekeeper_group(name: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/gatekeeper/groups/{}", url_encode(&name));
        admin_delete(&path, None)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_add_gatekeeper_group_members(name: String, data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/gatekeeper/groups/{}/members", url_encode(&name));
        admin_post(&path, Some(&data.to_string()))
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_remove_gatekeeper_group_member(name: String, username: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!("/api/gatekeeper/groups/{}/members/{}", url_encode(&name), url_encode(&username));
        admin_delete(&path, None)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Gatekeeper Grants ---

#[tauri::command]
pub async fn admin_get_gatekeeper_grants(filter: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = if let Some(f) = filter {
            let mut qs = String::from("/api/gatekeeper/grants?");
            if let Some(obj) = f.as_object() {
                for (k, v) in obj {
                    if let Some(s) = v.as_str() {
                        qs.push_str(&format!("{}={}&", url_encode(k), url_encode(s)));
                    }
                }
            }
            qs.trim_end_matches('&').to_string()
        } else {
            "/api/gatekeeper/grants".to_string()
        };
        admin_get(&path)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_create_gatekeeper_grant(
    data: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    // A refusal keeps its status and `code` (`unknown_site`, `site_not_grantable`,
    // `unknown_roles`, `username_deleted`, …) for the page to explain.
    admin_refusable_task("POST", "/api/gatekeeper/grants".to_string(), Some(data.to_string())).await
}

#[tauri::command]
pub async fn admin_revoke_gatekeeper_grant(
    grant_id: String,
) -> Result<serde_json::Value, serde_json::Value> {
    let path = format!("/api/gatekeeper/grants/{}", url_encode(&grant_id));
    admin_refusable_task("DELETE", path, None).await
}

// --- Gatekeeper Diagnostics ---

#[tauri::command]
pub async fn admin_check_gatekeeper_access(username: String, resource_type: String, resource_id: String) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let path = format!(
            "/api/gatekeeper/access/check?username={}&resourceType={}&resourceId={}",
            url_encode(&username), url_encode(&resource_type), url_encode(&resource_id)
        );
        admin_get(&path)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_bust_gatekeeper_cache() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_post("/api/gatekeeper/cache/bust", None))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Gatekeeper Settings ---

#[tauri::command]
pub async fn admin_get_gatekeeper_settings() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_get("/api/gatekeeper/settings"))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_update_gatekeeper_settings(data: serde_json::Value) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || admin_patch("/api/gatekeeper/settings", &data.to_string()))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

// --- Gatekeeper Access Log ---

#[tauri::command]
pub async fn admin_get_access_request_log(limit: Option<u32>, offset: Option<u32>) -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(move || {
        let l = limit.unwrap_or(100);
        let o = offset.unwrap_or(0);
        let path = format!("/api/gatekeeper/access-log?limit={}&offset={}", l, o);
        admin_get(&path)
    })
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn admin_clear_access_request_log() -> Result<serde_json::Value, String> {
    tokio::task::spawn_blocking(|| admin_delete("/api/gatekeeper/access-log", None))
        .await.map_err(|e| format!("Task failed: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removal_flags_go_in_the_query_only_when_set() {
        assert_eq!(removal_query(None, None, None), "");
        let all = removal_query(Some(true), Some(true), Some(true));
        assert!(all.contains("force=true") && all.contains("purge=true") && all.contains("breakPeers=true"));
        assert!(!removal_query(Some(true), None, Some(false)).contains("breakPeers"));
    }

    #[test]
    fn a_peer_shelf_id_is_a_dns_label() {
        assert_eq!(peer_shelf_path("ops-2").unwrap(), "/api/peers/shelves/ops-2");
        for bad in ["", "Ops", "-ops", "ops-", "../x", "a/b", &"a".repeat(64)] {
            assert!(peer_shelf_path(bad).is_err(), "{}", bad);
        }
    }

    #[test]
    fn a_refusal_keeps_the_dependent_consumers() {
        assert!(refusal_field_kept("consumers", &serde_json::json!([{ "consumer": "leave" }])));
        assert!(!refusal_field_kept("consumers", &serde_json::json!("leave")));
    }

    #[test]
    fn a_reissue_names_the_mail_choice_only_when_made() {
        assert_eq!(reissue_body(None), "{}");
        assert_eq!(reissue_body(Some(true)), r#"{"mail":true}"#);
        assert_eq!(reissue_body(Some(false)), r#"{"mail":false}"#);
    }

    #[test]
    fn the_invitations_filters_are_checked_before_the_panel_is_asked() {
        const ID: &str = "11111111-1111-4111-8111-111111111111";
        assert_eq!(invitations_path(None, None, None).unwrap(), "/api/invitations");
        assert_eq!(
            invitations_path(Some("corral"), Some(ID), Some("delegated")).unwrap(),
            format!("/api/invitations?plugin=corral&inviter={}&kind=delegated", ID)
        );
        assert!(invitations_path(Some("../users"), None, None).is_err());
        assert!(invitations_path(None, Some("ayse"), None).is_err());
        assert!(invitations_path(None, None, Some("other")).is_err());
    }

    #[test]
    fn disabling_invitees_names_a_directory_id() {
        const ID: &str = "11111111-1111-4111-8111-111111111111";
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&disable_invitees_body(ID, true).unwrap()).unwrap(),
            serde_json::json!({ "inviterUserId": ID, "transitive": true })
        );
        assert!(disable_invitees_body("ayse", false).is_err());
    }

    #[test]
    fn a_membership_body_names_a_known_kind_only() {
        assert_eq!(domain_member_body(None).unwrap(), "{}");
        assert_eq!(domain_member_body(Some("external")).unwrap(), r#"{"kind":"external"}"#);
        assert_eq!(domain_member_body(Some("member")).unwrap(), r#"{"kind":"member"}"#);
        assert!(domain_member_body(Some("admin")).is_err());
    }

    #[test]
    fn an_approval_names_the_digest_and_the_version_only_when_there_is_one() {
        assert_eq!(
            approve_hooks_body(Some("ab".repeat(32)), Some("1.2.0".to_string())),
            serde_json::json!({ "digest": "ab".repeat(32), "version": "1.2.0" })
        );
        // An update with no relay hooks or agent half has no digest.
        assert_eq!(
            approve_hooks_body(None, Some("1.2.0".to_string())),
            serde_json::json!({ "digest": null, "version": "1.2.0" })
        );
        // The panel takes no null version: it is left out.
        assert_eq!(
            approve_hooks_body(Some("ab".repeat(32)), None),
            serde_json::json!({ "digest": "ab".repeat(32) })
        );
    }

    #[test]
    fn a_settings_refusal_keeps_what_the_panel_ui_acts_on() {
        let body = serde_json::json!({
            "error": "Invalid settings",
            "errors": { "retries": "Must be at most 10", "_": "Something about the whole" },
            "code": "revision_mismatch",
            "revision": 7,
            "operationId": "op-1",
            "reasons": ["a reason"],
            "hosting": null,
            // Nothing else of the answer is passed on.
            "values": { "apiKey": "never-passed-on" },
        })
        .to_string();
        assert_eq!(
            panel_refusal(422, &body),
            serde_json::json!({
                "error": "Invalid settings",
                "status": 422,
                "errors": { "retries": "Must be at most 10", "_": "Something about the whole" },
                "code": "revision_mismatch",
                "revision": 7,
                "operationId": "op-1",
                "reasons": ["a reason"],
                "hosting": null,
            })
        );
        let hosting = serde_json::json!({ "agentLabel": "vm1", "state": "down", "reason": "tunnel" });
        let offline = serde_json::json!({
            "error": "Hosting agent \"vm1\" is offline",
            "code": "hosting_offline",
            "hosting": hosting,
        })
        .to_string();
        assert_eq!(panel_refusal(503, &offline)["hosting"], hosting);
    }

    #[test]
    fn a_brand_refusal_keeps_its_field_errors_and_an_image_reason() {
        let fields = serde_json::json!({
            "error": "The brand fields are not valid",
            "code": "invalid_branding",
            "errors": [{ "field": "accent", "message": "must be a colour as #rrggbb (lower case)" }],
        })
        .to_string();
        assert_eq!(
            panel_refusal(400, &fields),
            serde_json::json!({
                "error": "The brand fields are not valid",
                "status": 400,
                "code": "invalid_branding",
                "errors": [{ "field": "accent", "message": "must be a colour as #rrggbb (lower case)" }],
            })
        );
        let image = serde_json::json!({
            "error": "The logo must be a PNG (no SVG, no JPEG)",
            "code": "invalid_image",
            "reason": "not_png",
        })
        .to_string();
        assert_eq!(panel_refusal(400, &image)["reason"], "not_png");
        // A reason that is not a string is left out.
        let odd = serde_json::json!({ "error": "x", "reason": 7 }).to_string();
        assert_eq!(panel_refusal(400, &odd), serde_json::json!({ "error": "x", "status": 400 }));
    }

    #[test]
    fn a_settings_refusal_leaves_out_fields_of_the_wrong_shape() {
        let body = serde_json::json!({
            "error": "x",
            "errors": "not per setting",
            "code": 7,
            "revision": -1,
            "hosting": "vm1",
            "operationId": ["op"],
        })
        .to_string();
        assert_eq!(
            panel_refusal(409, &body),
            serde_json::json!({ "error": "x", "status": 409 })
        );
    }

    #[test]
    fn a_refusal_without_a_json_error_says_the_status() {
        assert_eq!(
            panel_refusal(502, "<html>Bad Gateway</html>"),
            serde_json::json!({
                "error": "Request failed with status 502: <html>Bad Gateway</html>",
                "status": 502,
            })
        );
        assert_eq!(
            panel_refusal(0, ""),
            serde_json::json!({ "error": "Request failed with status 0", "status": 0 })
        );
        // An object without an error message.
        assert_eq!(panel_refusal(500, "{}")["error"], "Request failed with status 500: {}");
    }

    #[test]
    fn a_settings_path_takes_only_a_plugin_name() {
        assert_eq!(plugin_settings_path("fx-2").unwrap(), "/api/plugins/fx-2/settings");
        for bad in ["", "../fx", "fx/settings", "Fx", "fx?x=1", "fx%2F", "settings"] {
            let err = plugin_settings_path(bad).unwrap_err();
            assert!(err["error"].is_string(), "{}", bad);
        }
    }

    #[test]
    fn a_user_path_takes_only_a_username() {
        assert_eq!(user_path("alice_2").unwrap(), "/api/users/alice_2");
        assert_eq!(user_path("7-up").unwrap(), "/api/users/7-up");
        for bad in ["", "a", "-alice", "_alice", "Alice", "al/ice", "..", "a.b", &"a".repeat(33)] {
            assert!(user_path(bad).unwrap_err()["error"].is_string(), "{}", bad);
        }
        assert_eq!(delete_user_path("alice", false).unwrap(), "/api/users/alice");
        assert_eq!(delete_user_path("alice", true).unwrap(), "/api/users/alice?erase=true");
    }

    #[test]
    fn an_erasure_names_a_directory_user_id() {
        let id = "0f6c2a2e-6c1d-4c58-9d0e-3f1b2a4c5d6e";
        assert_eq!(
            erase_user_path(id).unwrap(),
            format!("/api/identity/directory/{}/erase", id)
        );
        for bad in [
            "",
            "..",
            "0F6C2A2E-6C1D-4C58-9D0E-3F1B2A4C5D6E",
            "0f6c2a2e6c1d4c589d0e3f1b2a4c5d6e",
            "0f6c2a2e-6c1d-4c58-9d0e-3f1b2a4c5d6e/..",
            "0f6c2a2e-6c1d-4c58-9d0e-3f1b2a4c5d6g",
        ] {
            assert!(erase_user_path(bad).unwrap_err()["error"].is_string(), "{}", bad);
        }
    }

    #[test]
    fn an_entitlement_is_removed_by_its_principal_in_the_query() {
        assert_eq!(
            entitlement_path("fx", "user", "alice").unwrap(),
            "/api/plugins/fx/entitlements?principalType=user&principalId=alice"
        );
        // Whatever the principal says stays inside its query value.
        assert_eq!(
            entitlement_path("fx", "group", "a&b=c/..").unwrap(),
            "/api/plugins/fx/entitlements?principalType=group&principalId=a%26b%3Dc%2F.."
        );
        assert!(entitlement_path("../fx", "user", "alice").is_err());
    }

    #[test]
    fn a_user_surface_path_takes_a_tunnel_id_and_a_plugin_route() {
        let id = "8d3f1c2b-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
        assert_eq!(
            user_surface_path(id, None).unwrap(),
            format!("/api/tunnels/{}/user-surface", id)
        );
        assert_eq!(
            user_surface_path(id, Some("market-indicators")).unwrap(),
            format!("/api/tunnels/{}/user-surface/market-indicators", id)
        );
        for bad in ["", "-fx", "fx-", "Fx", "fx/x", "..", "fx%2F"] {
            assert!(user_surface_path(id, Some(bad)).is_err(), "{}", bad);
        }
        assert!(user_surface_path("not-a-uuid", None).is_err());
        assert!(user_surface_path("../tunnels", Some("fx")).is_err());
    }

    #[test]
    fn trusted_scope_paths_encode_the_scope() {
        assert_eq!(trusted_scopes_path(None), "/api/settings/trusted-scopes");
        assert_eq!(
            trusted_scopes_path(Some("@example")),
            "/api/settings/trusted-scopes/%40example"
        );
        assert_eq!(
            trusted_scopes_path(Some("@a/../b")),
            "/api/settings/trusted-scopes/%40a%2F..%2Fb"
        );
    }

    #[test]
    fn domain_paths_encode_what_they_are_given() {
        assert_eq!(domain_path("codelama.com.tr", "/activate"), "/api/domains/codelama.com.tr/activate");
        assert_eq!(domain_path("a/../b", ""), "/api/domains/a%2F..%2Fb");
        assert_eq!(domain_member_path("samplepark.tr", "onur"), "/api/domains/samplepark.tr/members/onur");
    }

    #[test]
    fn a_web_surface_path_takes_a_plugin_name_of_at_most_100_characters() {
        assert_eq!(
            web_surface_path("market-indicators", "web-surface").unwrap(),
            "/api/plugins/market-indicators/web-surface"
        );
        assert_eq!(
            web_surface_path("fx", "web-surface/move").unwrap(),
            "/api/plugins/fx/web-surface/move"
        );
        assert!(web_surface_path(&"a".repeat(100), "web-surface").is_ok());
        for bad in [String::new(), "Fx".into(), "../fx".into(), "fx/x".into(), "a".repeat(101)] {
            assert!(web_surface_path(&bad, "web-surface").unwrap_err()["error"].is_string(), "{}", bad);
        }
    }

    #[test]
    fn a_web_surface_create_body_carries_only_what_is_given() {
        assert_eq!(create_web_surface_body(None, None).unwrap(), "{}");
        let body: serde_json::Value = serde_json::from_str(
            &create_web_surface_body(Some("piyasa"), Some("restricted")).unwrap(),
        )
        .unwrap();
        assert_eq!(body, serde_json::json!({ "subdomain": "piyasa", "accessMode": "restricted" }));
        assert!(create_web_surface_body(None, Some("authenticated")).is_ok());
        assert!(create_web_surface_body(Some(&"a".repeat(63)), None).is_ok());
        for bad in ["", "-fx", "fx-", "Fx", "f.x", "fx/x", "f_x", &"a".repeat(64)] {
            assert!(create_web_surface_body(Some(bad), None).is_err(), "{}", bad);
        }
        for bad in ["", "public", "Authenticated", "restricted "] {
            assert!(create_web_surface_body(None, Some(bad)).is_err(), "{}", bad);
        }
    }

    #[test]
    fn a_web_surface_move_names_a_tunnel_id() {
        assert_eq!(
            move_tunnel_id("8d3f1c2b-1a2b-4c3d-8e4f-5a6b7c8d9e0f").unwrap(),
            "8d3f1c2b-1a2b-4c3d-8e4f-5a6b7c8d9e0f"
        );
        assert!(move_tunnel_id(&"A".repeat(64)).is_ok());
        for bad in ["", "..", "a/b", "a b", "a_b", "a\"b", &"a".repeat(65)] {
            assert!(move_tunnel_id(bad).unwrap_err()["error"].is_string(), "{}", bad);
        }
    }

    #[test]
    fn native_app_paths_take_only_native_client_ids() {
        assert_eq!(native_app_path("lamaste-native-app", "").unwrap(), "/api/native-apps/lamaste-native-app");
        assert_eq!(
            native_app_path("lamaste-native-a-1", "/grants/revoke").unwrap(),
            "/api/native-apps/lamaste-native-a-1/grants/revoke"
        );
        assert!(native_app_path(&format!("lamaste-native-{}", "a".repeat(40)), "").is_ok());
        for bad in [
            "".to_string(),
            "lamaste-native-".into(),
            "lamaste-server".into(),
            "native-app".into(),
            "lamaste-native-App".into(),
            "lamaste-native--a".into(),
            "lamaste-native-a/..".into(),
            format!("lamaste-native-{}", "a".repeat(41)),
        ] {
            assert!(native_app_path(&bad, "").unwrap_err()["error"].is_string(), "{}", bad);
        }
    }

    #[test]
    fn native_grants_paths_carry_checked_filters() {
        let uid = "8d3f1c2b-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
        assert_eq!(
            native_grants_path("lamaste-native-app", None, None).unwrap(),
            "/api/native-apps/lamaste-native-app/grants"
        );
        assert_eq!(
            native_grants_path("lamaste-native-app", Some(uid), Some("all")).unwrap(),
            format!("/api/native-apps/lamaste-native-app/grants?userId={}&status=all", uid)
        );
        assert_eq!(
            native_grants_path("lamaste-native-app", None, Some("ended")).unwrap(),
            "/api/native-apps/lamaste-native-app/grants?status=ended"
        );
        assert!(native_grants_path("lamaste-native-app", Some("x"), None).is_err());
        assert!(native_grants_path("lamaste-native-app", None, Some("dead")).is_err());
    }

    #[test]
    fn a_bind_body_names_cross_agent_only_when_asked() {
        assert_eq!(bind_user_surface_body("fx", None).unwrap(), r#"{"route":"fx"}"#);
        assert_eq!(bind_user_surface_body("fx", Some(false)).unwrap(), r#"{"route":"fx"}"#);
        let body: serde_json::Value =
            serde_json::from_str(&bind_user_surface_body("fx", Some(true)).unwrap()).unwrap();
        assert_eq!(body, serde_json::json!({ "route": "fx", "crossAgent": true }));
        assert!(bind_user_surface_body("Fx", Some(true)).is_err());
        assert!(object_body(&serde_json::json!([1])).is_err());
    }
}
