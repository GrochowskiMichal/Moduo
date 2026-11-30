//! The real SMTP leg (lettre, blocking: the actor runs it on
//! `spawn_blocking`). Always TLS: 465 implicit, everything else STARTTLS
//! required. OAuth accounts pin XOAUTH2 so a bearer token never goes out as a
//! PLAIN password.

use super::SendError;
use lettre::address::Envelope;
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::{Address, SmtpTransport, Transport};

pub enum SmtpAuth<'a> {
    Password(&'a str),
    OAuth(&'a str),
}

/// Maps an SMTP error to retry-or-fail: 4xx and connection trouble retry, 5xx fail.
pub fn classify(e: &lettre::transport::smtp::Error) -> SendError {
    let m = e.to_string();
    if e.is_permanent() {
        SendError::Permanent(m)
    } else {
        SendError::Transient(m)
    }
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
    let to = rcpts.iter().map(|r| parse(r)).collect::<Result<Vec<_>, _>>()?;
    let env = Envelope::new(Some(parse(from)?), to)
        .map_err(|e| SendError::Permanent(format!("invalid_envelope:{e}")))?;
    let b = if port == 465 {
        SmtpTransport::relay(host)
    } else {
        SmtpTransport::starttls_relay(host)
    }
    .map_err(|e| SendError::Transient(format!("smtp_tls_setup_failed:{e}")))?
    .port(port);
    let b = match auth {
        SmtpAuth::Password(p) => b.credentials(Credentials::new(user.into(), p.into())),
        SmtpAuth::OAuth(t) => b
            .credentials(Credentials::new(user.into(), t.into()))
            .authentication(vec![Mechanism::Xoauth2]),
    };
    b.build().send_raw(&env, mime).map(|_| ()).map_err(|e| classify(&e))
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
