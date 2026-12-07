//! Tests for `caldav.rs` (split out to keep it under the size ratchet).

use super::*;

#[test]
fn https_guard_refuses_http_and_normalizes_webcal() {
    assert!(normalize_secure_url("http://nas.local/dav").is_err());
    assert!(normalize_secure_url("ftp://x.example").is_err());
    assert_eq!(
        normalize_secure_url("webcal://example.com/team.ics")
            .unwrap()
            .as_str(),
        "https://example.com/team.ics"
    );
    assert_eq!(
        normalize_secure_url("caldav.fastmail.com")
            .unwrap()
            .as_str(),
        "https://caldav.fastmail.com/"
    );
    assert_eq!(
        normalize_secure_url(" https://cloud.example/remote.php/dav ")
            .unwrap()
            .as_str(),
        "https://cloud.example/remote.php/dav"
    );
}

#[test]
fn credential_keys_are_stable_and_scoped() {
    let a = caldav_credential_key("https://caldav.fastmail.com/", "me@fastmail.com");
    let b = caldav_credential_key("https://caldav.fastmail.com/", "me@fastmail.com");
    let c = caldav_credential_key("https://caldav.fastmail.com/", "other@fastmail.com");
    assert_eq!(a, b);
    assert_ne!(a, c);
    assert!(!a.contains('/') && !a.contains('+'));
}

#[test]
fn caldav_time_converts_iso_to_basic_utc() {
    assert_eq!(
        caldav_time("2026-07-03T10:00:00.000Z").unwrap(),
        "20260703T100000Z"
    );
    assert_eq!(
        caldav_time("2026-12-31T23:59:59Z").unwrap(),
        "20261231T235959Z"
    );
    assert!(caldav_time("not-a-time").is_err());
    // Non-UTC / offset-bearing input is REJECTED, never asserted as UTC.
    assert!(caldav_time("2026-07-03T10:00:00.000+02:00").is_err());
    assert!(caldav_time("2026-07-03T10:00:00").is_err());
}

#[test]
fn registrable_domain_allows_icloud_partitions_refuses_strangers() {
    assert!(same_registrable_domain(
        "caldav.icloud.com",
        "caldav.icloud.com"
    ));
    assert!(same_registrable_domain(
        "p42-caldav.icloud.com",
        "caldav.icloud.com"
    ));
    assert!(same_registrable_domain(
        "CALDAV.ICLOUD.COM",
        "caldav.icloud.com"
    ));
    assert!(!same_registrable_domain(
        "attacker.example",
        "caldav.icloud.com"
    ));
    assert!(!same_registrable_domain(
        "icloud.com.evil.example",
        "caldav.icloud.com"
    ));
    // Multi-label public suffixes: siblings under co.uk / github.io are
    // different owners (the old last-two-labels guess let these through).
    assert!(!same_registrable_domain(
        "attacker.co.uk",
        "mail.example.co.uk"
    ));
    assert!(same_registrable_domain(
        "dav.example.co.uk",
        "mail.example.co.uk"
    ));
    assert!(!same_registrable_domain(
        "evil.github.io",
        "victim.github.io"
    ));
    // IP literals match only exactly (no "same /16" by label tail).
    assert!(same_registrable_domain("192.168.1.10", "192.168.1.10"));
    assert!(!same_registrable_domain("10.0.1.10", "192.168.1.10"));
    assert!(same_registrable_domain("nas.local", "nas.local"));
    assert!(!same_registrable_domain("", ""));
}

#[test]
fn caldav_password_only_goes_to_the_servers_own_domain() {
    let url = |s: &str| normalize_secure_url(s).unwrap();
    // Legit: iCloud partitions, Fastmail, a self-hosted server.
    assert!(calendar_bound_to_server(
        &url("https://caldav.icloud.com/"),
        &url("https://p42-caldav.icloud.com/123/calendars/home/")
    )
    .is_ok());
    assert!(calendar_bound_to_server(
        &url("https://caldav.fastmail.com/"),
        &url("https://caldav.fastmail.com/dav/calendars/user/me@fastmail.com/default/")
    )
    .is_ok());
    assert!(calendar_bound_to_server(
        &url("https://cloud.example.org/remote.php/dav"),
        &url("https://cloud.example.org/remote.php/dav/calendars/me/personal/")
    )
    .is_ok());
    // MOD-551: a cloud row rewritten to an attacker's calendar URL never
    // receives the keychain password.
    let err = calendar_bound_to_server(
        &url("https://caldav.icloud.com/"),
        &url("https://attacker.example/collect"),
    )
    .unwrap_err();
    assert!(err.starts_with("caldav_calendar_host_mismatch"));
    assert!(calendar_bound_to_server(
        &url("https://dav.example.co.uk/"),
        &url("https://attacker.co.uk/x")
    )
    .is_err());
}

#[test]
fn auth_stays_on_the_typed_servers_domain_across_hops() {
    let url = |s: &str| normalize_secure_url(s).unwrap();
    let server = url("https://caldav.icloud.com/");
    let auth = DavAuth::for_server(&server, "me@icloud.com", "pw").unwrap();
    // iCloud's partition hosts are the same registrable domain.
    assert!(auth.trusts(&url("https://p42-caldav.icloud.com/123/principal/")));
    assert!(auth.trusts(&server));
    // MOD-578: a redirect hop (or a principal / home href it hands back)
    // on an unrelated host never becomes the new reference: every later
    // request is still judged against the typed server.
    let hop = url("https://attacker.example/principal/");
    assert!(!auth.trusts(&hop));
    assert!(!auth.trusts(&hop.join("/calendars/home/").unwrap()));
    assert!(!auth.trusts(&url("https://icloud.com.evil.example/")));
    assert!(ensure_trusted(&auth, &hop)
        .unwrap_err()
        .starts_with("caldav_discovery_off_domain"));
    assert!(ensure_trusted(&auth, &url("https://p7-caldav.icloud.com/x/")).is_ok());
}

#[test]
fn calendars_off_the_servers_domain_are_dropped() {
    let url = |s: &str| normalize_secure_url(s).unwrap();
    let server = url("https://caldav.fastmail.com/");
    let auth = DavAuth::for_server(&server, "me", "pw").unwrap();
    let cal = |u: &str| CaldavCalendar {
        url: u.to_string(),
        name: "x".to_string(),
        color: None,
    };
    let kept = keep_trusted_calendars(
        &auth,
        vec![
            cal("https://caldav.fastmail.com/dav/calendars/user/me/default/"),
            cal("https://attacker.example/collect/"),
            cal("not a url"),
        ],
    );
    assert_eq!(kept.len(), 1);
    assert!(kept[0].url.starts_with("https://caldav.fastmail.com/"));
}

#[test]
fn response_bodies_are_capped() {
    assert!(declared_len_ok(None, 10).is_ok());
    assert!(declared_len_ok(Some(10), 10).is_ok());
    assert!(declared_len_ok(Some(11), 10)
        .unwrap_err()
        .starts_with("caldav_response_too_large"));
    let mut buf = Vec::new();
    assert!(push_capped(&mut buf, b"12345", 10).is_ok());
    assert!(push_capped(&mut buf, b"67890", 10).is_ok());
    assert_eq!(buf.len(), 10);
    // A server that lies about (or omits) Content-Length is stopped by
    // the running total, before the chunk is kept.
    assert!(push_capped(&mut buf, b"x", 10)
        .unwrap_err()
        .starts_with("caldav_response_too_large"));
    assert_eq!(buf.len(), 10);
    assert_eq!(MAX_DAV_BODY, 32 * 1024 * 1024);
}

#[test]
fn concatenates_multi_node_calendar_data() {
    // calendar-data split across a text node, a CDATA section, and another
    // text node (how a server encodes a body that contains "]]>"): the
    // first-text-node-only reader would truncate to "BEGIN:VCALENDAR".
    let xml = "<?xml version=\"1.0\"?>\
<d:multistatus xmlns:d=\"DAV:\" xmlns:cal=\"urn:ietf:params:xml:ns:caldav\">\
<d:response><d:href>/c/e.ics</d:href><d:propstat><d:prop>\
<cal:calendar-data>BEGIN:VCALENDAR\n<![CDATA[DESCRIPTION:awkward chunk]]>\nEND:VCALENDAR</cal:calendar-data>\
</d:prop></d:propstat></d:response></d:multistatus>";
    let base = Url::parse("https://x.example/").unwrap();
    let rows = parse_calendar_data(xml, &base);
    assert_eq!(rows.len(), 1);
    // Every chunk is present (not truncated at the first text node).
    assert!(rows[0].2.contains("BEGIN:VCALENDAR"));
    assert!(rows[0].2.contains("DESCRIPTION:awkward"));
    assert!(rows[0].2.contains("END:VCALENDAR"));
}

#[test]
fn parses_principal_and_home_hrefs() {
    let principal = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop>
<d:current-user-principal><d:href>/principals/users/maciej/</d:href></d:current-user-principal>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>"#;
    assert_eq!(
        parse_principal_href(principal).as_deref(),
        Some("/principals/users/maciej/")
    );

    let home = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
<d:response><d:href>/principals/users/maciej/</d:href><d:propstat><d:prop>
<cal:calendar-home-set><d:href>/calendars/maciej/</d:href></cal:calendar-home-set>
</d:prop></d:propstat></d:response></d:multistatus>"#;
    assert_eq!(
        parse_calendar_home_href(home).as_deref(),
        Some("/calendars/maciej/")
    );
}

#[test]
fn parses_calendar_list_filtering_non_event_collections() {
    // Nextcloud/iCloud-shaped: one VEVENT calendar with an Apple color, one
    // VTODO-only collection, one plain (non-calendar) collection.
    let xml = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:ical="http://apple.com/ns/ical/">
  <d:response>
<d:href>/calendars/maciej/work/</d:href>
<d:propstat><d:prop>
  <d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:displayname>Work</d:displayname>
  <cal:supported-calendar-component-set><cal:comp name="VEVENT"/></cal:supported-calendar-component-set>
  <ical:calendar-color>#FF2968FF</ical:calendar-color>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
  </d:response>
  <d:response>
<d:href>/calendars/maciej/tasks/</d:href>
<d:propstat><d:prop>
  <d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:displayname>Tasks</d:displayname>
  <cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
  </d:response>
  <d:response>
<d:href>/calendars/maciej/</d:href>
<d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
<d:status>HTTP/1.1 200 OK</d:status></d:propstat>
  </d:response>
</d:multistatus>"#;
    let base = Url::parse("https://caldav.example.com/").unwrap();
    let calendars = parse_calendar_list(xml, &base);
    assert_eq!(calendars.len(), 1);
    assert_eq!(calendars[0].name, "Work");
    assert_eq!(
        calendars[0].url,
        "https://caldav.example.com/calendars/maciej/work/"
    );
    assert_eq!(calendars[0].color.as_deref(), Some("#FF2968"));
}

#[test]
fn accepts_calendars_without_component_set_advertisement() {
    // Some hosting-provider servers omit supported-calendar-component-set.
    let xml = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
  <d:response><d:href>/cal/personal/</d:href><d:propstat><d:prop>
<d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
<d:displayname>Personal</d:displayname>
  </d:prop></d:propstat></d:response>
</d:multistatus>"#;
    let base = Url::parse("https://webmail.example.com/").unwrap();
    let calendars = parse_calendar_list(xml, &base);
    assert_eq!(calendars.len(), 1);
    assert_eq!(calendars[0].name, "Personal");
}

#[test]
fn parses_calendar_data_report() {
    let xml = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
  <d:response>
<d:href>/calendars/maciej/work/evt-1.ics</d:href>
<d:propstat><d:prop>
  <d:getetag>"abc123"</d:getetag>
  <cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:evt-1
DTSTART:20260706T090000Z
DTEND:20260706T093000Z
SUMMARY:Standup
END:VEVENT
END:VCALENDAR</cal:calendar-data>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
  </d:response>
</d:multistatus>"#;
    let base = Url::parse("https://caldav.example.com/calendars/maciej/work/").unwrap();
    let rows = parse_calendar_data(xml, &base);
    assert_eq!(rows.len(), 1);
    let (url, etag, ics) = &rows[0];
    assert_eq!(
        url,
        "https://caldav.example.com/calendars/maciej/work/evt-1.ics"
    );
    assert_eq!(etag, "\"abc123\"");
    assert!(ics.contains("UID:evt-1"));
}
