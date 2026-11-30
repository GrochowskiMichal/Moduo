//! What the sign-in screen says when a code request fails (`otp-send-error.ts`). Supabase Auth's
//! own text never reaches the screen for these cases.

use crate::OtpSendError;

pub const OTP_SEND_FAILED_MESSAGE: &str = "We couldn't send your code. Try again in a minute.";
pub const OTP_TOO_MANY_MESSAGE: &str =
    "Too many code requests right now. Try again in a few minutes.";
pub const OTP_INVITE_ONLY_MESSAGE: &str = "Moduo is invite-only right now. Join the waitlist at moduo.app, or ask the person who invited you to use this address.";
pub const OTP_SIGNUPS_OFF_MESSAGE: &str = "Moduo is invite-only right now. If you were invited, click the link in your invite email first, then ask for a code here. If that link has expired, ask for a new invite.";
/// How long a code works (Auth's OTP expiry).
pub const OTP_VALID_MINUTES: u32 = 10;
/// Seconds between code requests for one address: the resend countdown.
pub const OTP_RESEND_SECONDS: u32 = 60;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OtpSendFailure {
    /// Asked again too soon for this address: wait this many seconds.
    Wait {
        seconds: u32,
        message: String,
    },
    Message(String),
}

pub fn otp_wait_message(seconds: u32) -> String {
    format!(
        "You can ask for another code in {seconds} {}.",
        if seconds == 1 { "second" } else { "seconds" }
    )
}

fn wait_seconds(message: &str) -> Option<u32> {
    let lower = message.to_lowercase();
    let at = lower.find("after ")? + 6;
    let digits: String = lower[at..]
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    let rest = lower[at + digits.len()..].trim_start();
    (!digits.is_empty() && rest.starts_with("second"))
        .then(|| digits.parse().ok())
        .flatten()
}

pub fn describe_otp_send_error(error: &OtpSendError) -> OtpSendFailure {
    let message = error.message.as_str();
    let code = error.code.as_deref().unwrap_or("");
    let lower = message.to_lowercase();
    let word = |w: &str| {
        lower
            .split(|c: char| !(c.is_alphanumeric() || c == '_'))
            .any(|t| t == w)
    };

    if word("invite_only") {
        return OtpSendFailure::Message(OTP_INVITE_ONLY_MESSAGE.into());
    }
    if code == "signup_disabled"
        || lower.contains("signups not allowed")
        || lower.contains("signup not allowed")
    {
        return OtpSendFailure::Message(OTP_SIGNUPS_OFF_MESSAGE.into());
    }
    if let Some(s) = wait_seconds(message) {
        let seconds = s.clamp(1, OTP_RESEND_SECONDS * 10);
        return OtpSendFailure::Wait {
            seconds,
            message: otp_wait_message(seconds),
        };
    }
    let code_lower = code.to_lowercase();
    if error.status == Some(429)
        || code_lower.contains("rate_limit")
        || code_lower.contains("ratelimit")
        || lower.contains("rate limit")
    {
        return OtpSendFailure::Message(OTP_TOO_MANY_MESSAGE.into());
    }
    if error.status.is_some_and(|s| s >= 500)
        || code.starts_with("hook_")
        || code == "unexpected_failure"
        || lower.contains("error sending")
        || lower.contains("email_send_failed")
        || lower.contains("hook")
    {
        return OtpSendFailure::Message(OTP_SEND_FAILED_MESSAGE.into());
    }
    OtpSendFailure::Message(if message.is_empty() {
        OTP_SEND_FAILED_MESSAGE.into()
    } else {
        message.into()
    })
}

/// "0:59" for a countdown.
pub fn format_countdown(seconds: f64) -> String {
    let whole = seconds.max(0.0).ceil() as u64;
    format!("{}:{:02}", whole / 60, whole % 60)
}
