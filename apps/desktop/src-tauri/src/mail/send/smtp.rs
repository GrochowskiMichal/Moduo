//! The real SMTP leg (lettre, blocking: the actor runs it on
//! `spawn_blocking`). Always TLS: 465 implicit, everything else STARTTLS
//! required. OAuth accounts pin XOAUTH2 so a bearer token never goes out as a
//! PLAIN password.
//!
//! The session is driven step by step (not `SmtpTransport::send_raw`) so a
//! failure says whether the body had gone out: before it, nothing reached the
//! provider and the send may retry; after it, only an explicit reply proves it
//! wasn't accepted, and silence (a timeout, a dropped connection) is
//! [`SendError::Uncertain`], reconciled and never resent.

use super::SendError;
use lettre::address::Envelope;
use lettre::transport::smtp::authentication::{Credentials, Mechanism, DEFAULT_MECHANISMS};
use lettre::transport::smtp::client::{SmtpConnection, TlsParameters};
use lettre::transport::smtp::commands::{Data, Mail, Rcpt};
use lettre::transport::smtp::extension::{ClientId, Extension, MailBodyParameter, MailParameter};
use lettre::Address;
use std::time::Duration;

/// lettre's own default for each command.
const TIMEOUT: Duration = Duration::from_secs(60);

pub enum SmtpAuth<'a> {
    Password(&'a str),
    OAuth(&'a str),
}

/// Where the session was when it failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    /// Connect, TLS, AUTH, MAIL, RCPT, DATA: the message wasn't handed over.
    BeforeBody,
    /// The body (and its final dot) went out; the reply is what decides.
    AfterBody,
}

/// What the server said about the failed step.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reply {
    /// A 5xx.
    Refused,
    /// A 4xx.
    TryLater,
    /// No usable reply: timeout, reset, TLS or protocol trouble.
    NoAnswer,
}

/// Retry, fail or reconcile, by stage and reply.
pub fn outcome(stage: Stage, reply: Reply, m: String) -> SendError {
    match (stage, reply) {
        (_, Reply::Refused) => SendError::Permanent(m),
        (_, Reply::TryLater) | (Stage::BeforeBody, Reply::NoAnswer) => SendError::Transient(m),
        (Stage::AfterBody, Reply::NoAnswer) => SendError::Uncertain(m),
    }
}

fn reply_of(e: &lettre::transport::smtp::Error) -> Reply {
    if e.is_permanent() {
        Reply::Refused
    } else if e.is_transient() {
        Reply::TryLater
    } else {
        Reply::NoAnswer
    }
}

/// Maps an SMTP error at a stage to retry, fail or reconcile.
pub fn classify(stage: Stage, e: &lettre::transport::smtp::Error) -> SendError {
    outcome(stage, reply_of(e), e.to_string())
}

pub fn send_raw(
    host: &str,
    port: u16,
    user: &str,
    auth: SmtpAuth<'_>,
    from: &str,
    rcpts: &[String],
    mime: &[u8],
) -> Result<(), SendError> {
    let parse = |a: &str| {
        a.parse::<Address>()
            .map_err(|e| SendError::Permanent(format!("invalid_address:{a}:{e}")))
    };
    let to = rcpts
        .iter()
        .map(|r| parse(r))
        .collect::<Result<Vec<_>, _>>()?;
    let env = Envelope::new(Some(parse(from)?), to)
        .map_err(|e| SendError::Permanent(format!("invalid_envelope:{e}")))?;
    let tls = TlsParameters::new(host.into())
        .map_err(|e| SendError::Transient(format!("smtp_tls_setup_failed:{e}")))?;
    let hello = ClientId::default();
    let before = |e: lettre::transport::smtp::Error| classify(Stage::BeforeBody, &e);
    let mut conn = SmtpConnection::connect(
        (host, port),
        Some(TIMEOUT),
        &hello,
        (port == 465).then_some(&tls),
        None,
    )
    .map_err(before)?;
    let res = session(&mut conn, port, &tls, &hello, user, auth, &env, mime);
    match &res {
        Ok(()) => {
            let _ = conn.quit();
        }
        Err(_) => conn.abort(),
    }
    res
}

#[allow(clippy::too_many_arguments)]
fn session(
    conn: &mut SmtpConnection,
    port: u16,
    tls: &TlsParameters,
    hello: &ClientId,
    user: &str,
    auth: SmtpAuth<'_>,
    env: &Envelope,
    mime: &[u8],
) -> Result<(), SendError> {
    let before = |e: lettre::transport::smtp::Error| classify(Stage::BeforeBody, &e);
    if port != 465 {
        conn.starttls(tls, hello).map_err(before)?;
    }
    let (mechs, creds): (&[Mechanism], _) = match auth {
        SmtpAuth::Password(p) => (DEFAULT_MECHANISMS, Credentials::new(user.into(), p.into())),
        SmtpAuth::OAuth(t) => (
            &[Mechanism::Xoauth2],
            Credentials::new(user.into(), t.into()),
        ),
    };
    conn.auth(mechs, &creds).map_err(before)?;
    // The same MAIL parameters lettre's own `send` picks.
    let mut opts = vec![];
    let ascii = |a: &Address| AsRef::<str>::as_ref(a).is_ascii();
    let non_ascii = env.from().is_some_and(|a| !ascii(a)) || env.to().iter().any(|a| !ascii(a));
    if non_ascii {
        if !conn.server_info().supports_feature(Extension::SmtpUtfEight) {
            return Err(SendError::Permanent("smtputf8_unsupported".into()));
        }
        opts.push(MailParameter::SmtpUtfEight);
    }
    if !mime.is_ascii() {
        if !conn.server_info().supports_feature(Extension::EightBitMime) {
            return Err(SendError::Permanent("8bitmime_unsupported".into()));
        }
        opts.push(MailParameter::Body(MailBodyParameter::EightBitMime));
    }
    conn.command(Mail::new(env.from().cloned(), opts))
        .map_err(before)?;
    for to in env.to() {
        conn.command(Rcpt::new(to.clone(), vec![]))
            .map_err(before)?;
    }
    conn.command(Data).map_err(before)?;
    // From here the provider may hold the message whatever we hear back.
    conn.message(mime)
        .map(|_| ())
        .map_err(|e| classify(Stage::AfterBody, &e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_failure_before_the_body_is_retried() {
        let m = || "x".to_string();
        let t = |e: SendError| matches!(e, SendError::Transient(_));
        let p = |e: SendError| matches!(e, SendError::Permanent(_));
        let u = |e: SendError| matches!(e, SendError::Uncertain(_));
        // Connect, TLS, AUTH, MAIL, RCPT, DATA: nothing was handed over yet.
        assert!(t(outcome(Stage::BeforeBody, Reply::NoAnswer, m())));
        assert!(t(outcome(Stage::BeforeBody, Reply::TryLater, m())));
        assert!(p(outcome(Stage::BeforeBody, Reply::Refused, m())));
        // After the body: an explicit answer still says it was not accepted…
        assert!(t(outcome(Stage::AfterBody, Reply::TryLater, m())));
        assert!(p(outcome(Stage::AfterBody, Reply::Refused, m())));
        // …but a timeout or a dropped connection may hide an acceptance.
        assert!(u(outcome(Stage::AfterBody, Reply::NoAnswer, m())));
    }
}
