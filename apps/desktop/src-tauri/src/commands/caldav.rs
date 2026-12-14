// CAL-8 — the CalDAV/ICS basic-auth engine (read-only). The CAL-6b split holds:
// Rust does credentials + provider HTTP and returns RAW ICS text to JS; the
// pure `ics-mirror.ts` mapper normalizes it and the frontend mirrors it to
// Supabase. No outward write path exists (read-only is structural).
//
// Credentials live in the OS keychain ONLY, one secret per (server, username)
// — shared by all of that server's calendar rows so a password rotation is one
// write. ICS feed URLs are credentials too (Google-style "secret address"
// URLs); a feed's cloud `external_id` is just the derived key.
//
// https is enforced here (webcal:// normalizes to https://) — basic auth must
// never travel unencrypted (designer-ratified, spec AC15).

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use url::Url;

use crate::AppState;

const DAV_NS: &str = "DAV:";
const CALDAV_NS: &str = "urn:ietf:params:xml:ns:caldav";
const APPLE_ICAL_NS: &str = "http://apple.com/ns/ical/";
const MAX_REDIRECTS: usize = 5;
/// The most of one DAV/ICS response we read (MOD-578). Big shared or holiday
/// ICS feeds reach ~10 MB; a hostile server must not exhaust memory.
const MAX_DAV_BODY: usize = 32 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaldavCalendar {
    pub url: String,
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CaldavCredentials {
    server_url: String,
    username: String,
    password: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IcsFeedSecret {
    url: String,
}

// ── url + key helpers ─────────────────────────────────────────────────────────

/// Normalize user input to a secure URL: trim, `webcal://` → `https://`, add a
/// scheme when missing, then REFUSE anything that isn't https (basic auth in
/// the clear is an instant credential leak).
pub(crate) fn normalize_secure_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("caldav_url_empty".to_string());
    }
    let lowered = trimmed.to_ascii_lowercase();
    let candidate = if let Some(rest) = lowered
        .starts_with("webcal://")
        .then(|| &trimmed["webcal://".len()..])
    {
        format!("https://{rest}")
    } else if lowered.starts_with("http://") {
        return Err("caldav_insecure_url:https_required".to_string());
    } else if lowered.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.contains("://") {
        return Err("caldav_insecure_url:https_required".to_string());
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&candidate).map_err(|e| format!("caldav_url_invalid:{e}"))?;
    if url.scheme() != "https" {
        return Err("caldav_insecure_url:https_required".to_string());
    }
    Ok(url)
}

/// Deterministic keychain key suffix for a (server, username) pair — 96 bits
/// of the SHA-256, base64url. Reconnect recomputes the same key, so a password
/// rotation is a single overwrite shared by every calendar row of the server.
pub(crate) fn caldav_credential_key(server_url: &str, username: &str) -> String {
    let digest = Sha256::digest(format!("{server_url}|{username}").as_bytes());
    URL_SAFE_NO_PAD.encode(&digest[..12])
}

/// Deterministic feed id for an ICS URL (same construction, `ics` scoped).
pub(crate) fn ics_feed_key(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    URL_SAFE_NO_PAD.encode(&digest[..12])
}

/// Same host, or the same registrable domain (eTLD+1, from the Public Suffix
/// List): allows `pXX-caldav.icloud.com` ↔ `caldav.icloud.com` while refusing
/// an unrelated host. The PSL matters: a last-two-labels guess reads
/// `mail.example.co.uk` and `attacker.co.uk` as one domain (MOD-551).
/// IP literals and hosts with no registrable domain match only exactly.
pub(crate) fn same_registrable_domain(a: &str, b: &str) -> bool {
    let norm = |h: &str| h.trim().trim_end_matches('.').to_ascii_lowercase();
    let (a, b) = (norm(a), norm(b));
    if a.is_empty() || b.is_empty() {
        return false;
    }
    if a == b {
        return true;
    }
    let is_ip = |h: &str| h.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok();
    if is_ip(&a) || is_ip(&b) {
        return false;
    }
    match (psl::domain_str(&a), psl::domain_str(&b)) {
        (Some(x), Some(y)) => x == y,
        _ => false,
    }
}

/// MOD-551: the CalDAV password is looked up by the account's server URL, but
/// the calendar URL it is sent to comes from the cloud account row
/// (`external_id`), which anyone holding the session can rewrite. Refuse to
/// load the credential unless the calendar lives on the server's own
/// registrable domain.
pub(crate) fn calendar_bound_to_server(server: &Url, calendar: &Url) -> Result<(), String> {
    let bound = server
        .host_str()
        .zip(calendar.host_str())
        .is_some_and(|(s, c)| same_registrable_domain(s, c));
    if bound {
        Ok(())
    } else {
        Err("caldav_calendar_host_mismatch:reconnect_account".to_string())
    }
}

/// Basic-auth credentials bound to the server the person typed (or the
/// account's stored server). MOD-578: the trust anchor is fixed here, once,
/// so a redirect hop or a principal / home href an unrelated host hands back
/// can never become the reference a later request is judged against.
pub(crate) struct DavAuth<'a> {
    host: &'a str,
    username: &'a str,
    password: &'a str,
}

impl<'a> DavAuth<'a> {
    pub(crate) fn for_server(
        server: &'a Url,
        username: &'a str,
        password: &'a str,
    ) -> Result<Self, String> {
        let host = server
            .host_str()
            .ok_or_else(|| "caldav_url_invalid:no_host".to_string())?;
        Ok(Self {
            host,
            username,
            password,
        })
    }

    /// Whether a request to `url` may carry these credentials.
    pub(crate) fn trusts(&self, url: &Url) -> bool {
        url.host_str()
            .is_some_and(|h| same_registrable_domain(h, self.host))
    }
}

/// Discovery stops, with a clear reason, when the server points it at a URL
/// off its own domain (rather than failing later as a confusing auth error).
pub(crate) fn ensure_trusted(auth: &DavAuth, url: &Url) -> Result<(), String> {
    if auth.trusts(url) {
        Ok(())
    } else {
        Err("caldav_discovery_off_domain:check_server_url".to_string())
    }
}

/// Only calendars on the server's own domain are offered: sync would refuse
/// the others anyway (`calendar_bound_to_server`).
pub(crate) fn keep_trusted_calendars(
    auth: &DavAuth,
    calendars: Vec<CaldavCalendar>,
) -> Vec<CaldavCalendar> {
    calendars
        .into_iter()
        .filter(|c| Url::parse(&c.url).is_ok_and(|u| auth.trusts(&u)))
        .collect()
}

fn keychain_account(provider: &str, user_id: &str, key: &str) -> String {
    // Mirrors calendar.rs's OAuth format: calendar_{provider}_{user}_{id}.
    format!("calendar_{provider}_{user_id}_{key}")
}

fn current_user_id(state: &AppState) -> String {
    state
        .session
        .lock()
        .ok()
        .and_then(|v| v.as_ref().map(|s| s.user.id.clone()))
        .unwrap_or_else(|| "local".to_string())
}

/// ISO **UTC** instant → iCalendar UTC basic format (20260703T100000Z) for the
/// calendar-query time-range. The input MUST be UTC (trailing `Z`) — the sync
/// window is always `Date.toISOString()`. A non-UTC/offset-bearing string is
/// rejected rather than silently asserted as UTC (which would shift the filter
/// bounds), matching the mapper's drop-never-shift posture.
pub(crate) fn caldav_time(iso: &str) -> Result<String, String> {
    let trimmed = iso.trim();
    if !trimmed.ends_with('Z') {
        return Err(format!("caldav_time_not_utc:{iso}"));
    }
    // Drop any fractional seconds ("...00.000Z"), then keep digits + 'T'.
    let without_frac = trimmed.split('.').next().unwrap_or(trimmed);
    let compact: String = without_frac
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == 'T')
        .collect();
    if compact.len() != 15 || !compact.contains('T') {
        return Err(format!("caldav_time_invalid:{iso}"));
    }
    Ok(format!("{compact}Z"))
}

// ── credentials ───────────────────────────────────────────────────────────────

fn save_caldav_credentials(
    state: &AppState,
    server_url: &str,
    username: &str,
    password: &str,
) -> Result<String, String> {
    let key = caldav_credential_key(server_url, username);
    let secret = serde_json::to_string(&CaldavCredentials {
        server_url: server_url.to_string(),
        username: username.to_string(),
        password: password.to_string(),
    })
    .map_err(|e| format!("caldav_credentials_serialize_failed:{e}"))?;
    crate::keychain::set_secret(
        &state.config.keychain_service,
        &keychain_account("caldav", &current_user_id(state), &key),
        &secret,
    )
    .map_err(|e| format!("caldav_credentials_save_failed:{e}"))?;
    Ok(key)
}

fn load_caldav_credentials(
    state: &AppState,
    server_url: &str,
    username: &str,
) -> Result<CaldavCredentials, String> {
    let key = caldav_credential_key(server_url, username);
    let raw = crate::keychain::get_secret(
        &state.config.keychain_service,
        &keychain_account("caldav", &current_user_id(state), &key),
    )
    .ok()
    .flatten()
    .ok_or_else(|| "caldav_missing_credentials:reconnect_account".to_string())?;
    serde_json::from_str::<CaldavCredentials>(&raw)
        .map_err(|_| "caldav_missing_credentials:reconnect_account".to_string())
}

// ── DAV plumbing ──────────────────────────────────────────────────────────────

struct DavResponse {
    status: u16,
    body: String,
    final_url: Url,
}

/// One DAV request with manual redirect handling (≤5 hops). reqwest strips
/// Authorization on cross-host redirects by design, but iCloud's discovery
/// legitimately hops to partitioned `pXX-caldav.icloud.com` hosts — so we
/// follow Location ourselves and re-send basic auth to each https hop that
/// `auth` trusts. `None` (ICS feeds) sends no Authorization at all.
async fn dav_request(
    client: &reqwest::Client,
    method: &str,
    url: Url,
    auth: Option<&DavAuth<'_>>,
    depth: Option<&str>,
    body: Option<String>,
) -> Result<DavResponse, String> {
    let mut current = url;
    for _ in 0..=MAX_REDIRECTS {
        if current.scheme() != "https" {
            return Err("caldav_insecure_url:https_required".to_string());
        }
        let m = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|e| format!("caldav_bad_method:{e}"))?;
        let mut req = client
            .request(m, current.clone())
            .header("Content-Type", "application/xml; charset=utf-8");
        // Only forward Basic auth to the trusted server's registrable domain
        // (iCloud legitimately hops caldav.icloud.com → pXX-caldav.icloud.com).
        // A redirect to an UNRELATED host (open-redirect, MITM, compromised
        // endpoint) must NOT receive the password — this is exactly why
        // reqwest strips Authorization cross-host by default.
        if let Some(a) = auth.filter(|a| a.trusts(&current)) {
            if !a.username.is_empty() || !a.password.is_empty() {
                req = req.basic_auth(a.username, Some(a.password));
            }
        }
        if let Some(d) = depth {
            req = req.header("Depth", d);
        }
        if let Some(ref b) = body {
            req = req.body(b.clone());
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("caldav_request_failed:{e}"))?;
        let status = resp.status().as_u16();
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let location = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "caldav_redirect_without_location".to_string())?;
            current = current
                .join(location)
                .map_err(|e| format!("caldav_redirect_invalid:{e}"))?;
            continue;
        }
        let final_url = resp.url().clone();
        let text = read_capped(resp, MAX_DAV_BODY).await?;
        return Ok(DavResponse {
            status,
            body: text,
            final_url,
        });
    }
    Err("caldav_too_many_redirects".to_string())
}

pub(crate) fn declared_len_ok(len: Option<u64>, cap: usize) -> Result<(), String> {
    match len {
        Some(n) if n > cap as u64 => Err(format!("caldav_response_too_large:{n}")),
        _ => Ok(()),
    }
}

pub(crate) fn push_capped(buf: &mut Vec<u8>, chunk: &[u8], cap: usize) -> Result<(), String> {
    if buf.len() + chunk.len() > cap {
        return Err(format!("caldav_response_too_large:over_{cap}"));
    }
    buf.extend_from_slice(chunk);
    Ok(())
}

/// Read a body chunk by chunk, refusing past `cap` (MOD-578). UTF-8 lossy,
/// as `Response::text` is without reqwest's `charset` feature.
async fn read_capped(mut resp: reqwest::Response, cap: usize) -> Result<String, String> {
    declared_len_ok(resp.content_length(), cap)?;
    let mut buf = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("caldav_body_read_failed:{e}"))?
    {
        push_capped(&mut buf, &chunk, cap)?;
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn is_auth_failure(status: u16) -> bool {
    status == 401 || status == 403
}

// ── multistatus parsing (roxmltree) ───────────────────────────────────────────

fn is_tag(node: roxmltree::Node, ns: &str, name: &str) -> bool {
    node.is_element() && node.tag_name().name() == name && node.tag_name().namespace() == Some(ns)
}

fn descendant_text(scope: roxmltree::Node, ns: &str, name: &str) -> Option<String> {
    scope
        .descendants()
        .find(|n| is_tag(*n, ns, name))
        .and_then(|n| n.text())
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

/// The FULL text of an element, concatenating every text/CDATA child —
/// `Node::text()` returns only the first, which would truncate an ICS body a
/// server split across adjacent CDATA sections (e.g. an ICS containing `]]>`).
fn descendant_full_text(scope: roxmltree::Node, ns: &str, name: &str) -> Option<String> {
    let node = scope.descendants().find(|n| is_tag(*n, ns, name))?;
    let mut buf = String::new();
    for child in node.descendants() {
        if let Some(t) = child.text() {
            buf.push_str(t);
        }
    }
    let trimmed = buf.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

/// `<current-user-principal><href>…` (or `<principal-URL>`) from a PROPFIND.
pub(crate) fn parse_principal_href(xml: &str) -> Option<String> {
    let doc = roxmltree::Document::parse(xml).ok()?;
    for holder in ["current-user-principal", "principal-URL"] {
        if let Some(node) = doc.descendants().find(|n| is_tag(*n, DAV_NS, holder)) {
            if let Some(href) = descendant_text(node, DAV_NS, "href") {
                return Some(href);
            }
        }
    }
    None
}

/// `<calendar-home-set><href>…` from a principal PROPFIND.
pub(crate) fn parse_calendar_home_href(xml: &str) -> Option<String> {
    let doc = roxmltree::Document::parse(xml).ok()?;
    let node = doc
        .descendants()
        .find(|n| is_tag(*n, CALDAV_NS, "calendar-home-set"))?;
    descendant_text(node, DAV_NS, "href")
}

/// Event calendars from a Depth-1 PROPFIND of the calendar home: resourcetype
/// must include `<calendar>`; when a supported-calendar-component-set is
/// present it must include VEVENT (a tasks-only collection is skipped).
pub(crate) fn parse_calendar_list(xml: &str, base: &Url) -> Vec<CaldavCalendar> {
    let Ok(doc) = roxmltree::Document::parse(xml) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for response in doc.descendants().filter(|n| is_tag(*n, DAV_NS, "response")) {
        let Some(href) = descendant_text(response, DAV_NS, "href") else {
            continue;
        };
        let is_calendar = response
            .descendants()
            .filter(|n| is_tag(*n, DAV_NS, "resourcetype"))
            .any(|rt| rt.children().any(|c| is_tag(c, CALDAV_NS, "calendar")));
        if !is_calendar {
            continue;
        }
        let comp_set: Vec<String> = response
            .descendants()
            .filter(|n| is_tag(*n, CALDAV_NS, "supported-calendar-component-set"))
            .flat_map(|s| s.children())
            .filter(|c| is_tag(*c, CALDAV_NS, "comp"))
            .filter_map(|c| c.attribute("name").map(|v| v.to_uppercase()))
            .collect();
        if !comp_set.is_empty() && !comp_set.iter().any(|c| c == "VEVENT") {
            continue;
        }
        let Ok(url) = base.join(&href) else { continue };
        let name = descendant_text(response, DAV_NS, "displayname")
            .unwrap_or_else(|| "Calendar".to_string());
        let color = descendant_text(response, APPLE_ICAL_NS, "calendar-color")
            .map(|c| if c.len() == 9 && c.starts_with('#') { c[..7].to_string() } else { c });
        out.push(CaldavCalendar {
            url: url.to_string(),
            name,
            color,
        });
    }
    out
}

/// `(href, etag, ics)` triples from a calendar-query REPORT multistatus.
pub(crate) fn parse_calendar_data(xml: &str, base: &Url) -> Vec<(String, String, String)> {
    let Ok(doc) = roxmltree::Document::parse(xml) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for response in doc.descendants().filter(|n| is_tag(*n, DAV_NS, "response")) {
        let href = descendant_text(response, DAV_NS, "href").unwrap_or_default();
        let Some(ics) = descendant_full_text(response, CALDAV_NS, "calendar-data") else {
            continue;
        };
        let etag = descendant_text(response, DAV_NS, "getetag").unwrap_or_default();
        let url = base
            .join(&href)
            .map(|u| u.to_string())
            .unwrap_or(href);
        out.push((url, etag, ics));
    }
    out
}

// ── discovery ─────────────────────────────────────────────────────────────────

const PROPFIND_PRINCIPAL: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>"#;

const PROPFIND_HOME: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>"#;

const PROPFIND_CALENDARS: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
  <d:prop>
    <d:resourcetype/>
    <d:displayname/>
    <c:supported-calendar-component-set/>
    <a:calendar-color/>
  </d:prop>
</d:propfind>"#;

fn dav_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("caldav_client_failed:{e}"))
}

async fn discover(
    client: &reqwest::Client,
    server: &Url,
    auth: &DavAuth<'_>,
) -> Result<Vec<CaldavCalendar>, String> {
    // 1. Principal — try /.well-known/caldav first, then the pasted URL itself.
    let mut principal: Option<(Url, String)> = None;
    let mut auth_failed = false;
    let mut off_domain = false;
    let well_known = server
        .join("/.well-known/caldav")
        .map_err(|e| format!("caldav_url_invalid:{e}"))?;
    for candidate in [well_known, server.clone()] {
        match dav_request(
            client,
            "PROPFIND",
            candidate,
            Some(auth),
            Some("0"),
            Some(PROPFIND_PRINCIPAL.to_string()),
        )
        .await
        {
            Ok(resp) => {
                // MOD-578: an answer from a host we were redirected OFF the
                // server's domain is not the server speaking; never build on it.
                if !auth.trusts(&resp.final_url) {
                    off_domain = true;
                    continue;
                }
                if is_auth_failure(resp.status) {
                    auth_failed = true;
                    continue;
                }
                if let Some(href) = parse_principal_href(&resp.body) {
                    principal = Some((resp.final_url, href));
                    break;
                }
            }
            Err(_) => continue,
        }
    }
    let Some((principal_base, principal_href)) = principal else {
        // The pasted URL may already BE the calendar home (Nextcloud full path)
        // — fall through to listing it directly before giving up.
        let listed = list_calendars_at(client, server.clone(), auth).await?;
        if !listed.is_empty() {
            return Ok(listed);
        }
        return Err(if auth_failed {
            "caldav_auth_failed:check_username_password".to_string()
        } else if off_domain {
            "caldav_discovery_off_domain:check_server_url".to_string()
        } else {
            "caldav_discovery_failed:no_principal".to_string()
        });
    };
    let principal_url = principal_base
        .join(&principal_href)
        .map_err(|e| format!("caldav_url_invalid:{e}"))?;
    ensure_trusted(auth, &principal_url)?;

    // 2. Calendar home.
    let home_resp = dav_request(
        client,
        "PROPFIND",
        principal_url.clone(),
        Some(auth),
        Some("0"),
        Some(PROPFIND_HOME.to_string()),
    )
    .await?;
    if is_auth_failure(home_resp.status) {
        return Err("caldav_auth_failed:check_username_password".to_string());
    }
    let home_href = parse_calendar_home_href(&home_resp.body)
        .ok_or_else(|| "caldav_discovery_failed:no_calendar_home".to_string())?;
    let home_url = home_resp
        .final_url
        .join(&home_href)
        .map_err(|e| format!("caldav_url_invalid:{e}"))?;
    ensure_trusted(auth, &home_url)?;

    // 3. The calendars.
    list_calendars_at(client, home_url, auth).await
}

async fn list_calendars_at(
    client: &reqwest::Client,
    home: Url,
    auth: &DavAuth<'_>,
) -> Result<Vec<CaldavCalendar>, String> {
    let resp = dav_request(
        client,
        "PROPFIND",
        home,
        Some(auth),
        Some("1"),
        Some(PROPFIND_CALENDARS.to_string()),
    )
    .await?;
    if is_auth_failure(resp.status) {
        return Err("caldav_auth_failed:check_username_password".to_string());
    }
    if !(200..300).contains(&resp.status) && resp.status != 207 {
        return Err(format!("caldav_calendars_failed:{}", resp.status));
    }
    Ok(keep_trusted_calendars(
        auth,
        parse_calendar_list(&resp.body, &resp.final_url),
    ))
}

// ── commands ──────────────────────────────────────────────────────────────────

/// Probe a server with the given credentials and list its event calendars.
/// Saves NOTHING — the connect dialog calls save_credentials on Connect.
#[tauri::command]
pub async fn calendar_caldav_discover(
    server_url: String,
    username: String,
    password: String,
) -> Result<Vec<CaldavCalendar>, String> {
    let server = normalize_secure_url(&server_url)?;
    let client = dav_client()?;
    let auth = DavAuth::for_server(&server, &username, &password)?;
    discover(&client, &server, &auth).await
}

/// Persist basic-auth credentials for a (server, username) in the OS keychain.
/// Returns the derived credential key (informational; sync re-derives it).
#[tauri::command]
pub async fn calendar_caldav_save_credentials(
    state: State<'_, AppState>,
    server_url: String,
    username: String,
    password: String,
) -> Result<String, String> {
    let server = normalize_secure_url(&server_url)?;
    save_caldav_credentials(&state, server.as_str(), &username, &password)
}

#[tauri::command]
pub async fn calendar_caldav_delete_credentials(
    state: State<'_, AppState>,
    server_url: String,
    username: String,
) -> Result<(), String> {
    let server = normalize_secure_url(&server_url)?;
    let key = caldav_credential_key(server.as_str(), &username);
    crate::keychain::delete_secret(
        &state.config.keychain_service,
        &keychain_account("caldav", &current_user_id(&state), &key),
    )
    .map_err(|e| format!("caldav_credentials_delete_failed:{e}"))
}

/// Fetch one calendar's raw VEVENT resources within a window (calendar-query
/// REPORT). Returns `[{ ics, url, etag, calendarId }]` for `ics-mirror.ts`.
#[tauri::command]
pub async fn calendar_caldav_events_sync(
    state: State<'_, AppState>,
    server_url: String,
    username: String,
    calendar_url: String,
    time_min: String,
    time_max: String,
) -> Result<Vec<serde_json::Value>, String> {
    let server = normalize_secure_url(&server_url)?;
    let calendar = normalize_secure_url(&calendar_url)?;
    calendar_bound_to_server(&server, &calendar)?;
    let creds = load_caldav_credentials(&state, server.as_str(), &username)?;
    let body = format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="{}" end="{}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>"#,
        caldav_time(&time_min)?,
        caldav_time(&time_max)?
    );
    let client = dav_client()?;
    let auth = DavAuth::for_server(&server, &creds.username, &creds.password)?;
    let resp = dav_request(
        &client,
        "REPORT",
        calendar.clone(),
        Some(&auth),
        Some("1"),
        Some(body),
    )
    .await?;
    if is_auth_failure(resp.status) {
        return Err("caldav_auth_failed:reconnect_account".to_string());
    }
    if !(200..300).contains(&resp.status) && resp.status != 207 {
        return Err(format!("caldav_report_failed:{}", resp.status));
    }
    Ok(parse_calendar_data(&resp.body, &resp.final_url)
        .into_iter()
        .map(|(url, etag, ics)| {
            serde_json::json!({
                "ics": ics,
                "url": url,
                "etag": etag,
                "calendarId": calendar.as_str(),
            })
        })
        .collect())
}

/// Persist an ICS feed URL (a credential — secret-address feeds) and return
/// the feed id that becomes the cloud account row's `external_id`.
#[tauri::command]
pub async fn calendar_ics_save_feed(
    state: State<'_, AppState>,
    url: String,
) -> Result<String, String> {
    let feed = normalize_secure_url(&url)?;
    let key = ics_feed_key(feed.as_str());
    let secret = serde_json::to_string(&IcsFeedSecret {
        url: feed.to_string(),
    })
    .map_err(|e| format!("ics_feed_serialize_failed:{e}"))?;
    crate::keychain::set_secret(
        &state.config.keychain_service,
        &keychain_account("ics", &current_user_id(&state), &key),
        &secret,
    )
    .map_err(|e| format!("ics_feed_save_failed:{e}"))?;
    Ok(key)
}

#[tauri::command]
pub async fn calendar_ics_delete_feed(
    state: State<'_, AppState>,
    feed_id: String,
) -> Result<(), String> {
    crate::keychain::delete_secret(
        &state.config.keychain_service,
        &keychain_account("ics", &current_user_id(&state), &feed_id),
    )
    .map_err(|e| format!("ics_feed_delete_failed:{e}"))
}

/// Fetch a stored ICS feed whole. Returns `[{ ics }]` for `ics-mirror.ts`
/// (the mapper window-filters; feeds have no server-side time-range).
#[tauri::command]
pub async fn calendar_ics_fetch(
    state: State<'_, AppState>,
    feed_id: String,
) -> Result<Vec<serde_json::Value>, String> {
    let raw = crate::keychain::get_secret(
        &state.config.keychain_service,
        &keychain_account("ics", &current_user_id(&state), &feed_id),
    )
    .ok()
    .flatten()
    .ok_or_else(|| "ics_feed_missing:reconnect_feed".to_string())?;
    let secret = serde_json::from_str::<IcsFeedSecret>(&raw)
        .map_err(|_| "ics_feed_missing:reconnect_feed".to_string())?;
    let feed = normalize_secure_url(&secret.url)?;
    let client = dav_client()?;
    let resp = dav_request(&client, "GET", feed, None, None, None).await?;
    if !(200..300).contains(&resp.status) {
        return Err(format!("ics_fetch_failed:{}", resp.status));
    }
    Ok(vec![serde_json::json!({ "ics": resp.body })])
}

// ── tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
#[path = "caldav_tests.rs"]
mod tests;
