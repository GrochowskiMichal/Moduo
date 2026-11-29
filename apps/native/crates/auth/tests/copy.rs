//! NF-24: the sign-in screen's words for a failed code request (`otp-send-error.ts`), ported.

use moduo_auth::copy::*;
use moduo_auth::OtpSendError;

fn err(message: &str, code: Option<&str>, status: Option<u16>) -> OtpSendError {
    OtpSendError {
        message: message.into(),
        code: code.map(Into::into),
        status,
    }
}

#[test]
fn turns_auths_per_address_wait_into_our_countdown_copy() {
    assert_eq!(
        describe_otp_send_error(&err(
            "For security purposes, you can only request this after 42 seconds.",
            Some("over_email_send_rate_limit"),
            Some(429)
        )),
        OtpSendFailure::Wait {
            seconds: 42,
            message: "You can ask for another code in 42 seconds.".into()
        }
    );
    assert_eq!(
        describe_otp_send_error(&err("… only request this after 1 second.", None, None)),
        OtpSendFailure::Wait {
            seconds: 1,
            message: "You can ask for another code in 1 second.".into()
        }
    );
}

#[test]
fn never_shows_supabases_raw_rate_limit_text() {
    for e in [
        err(
            "email rate limit exceeded",
            Some("over_email_send_rate_limit"),
            Some(429),
        ),
        err(
            "Request rate limit reached",
            Some("over_request_rate_limit"),
            Some(429),
        ),
        err("Too Many Requests", None, Some(429)),
    ] {
        assert_eq!(
            describe_otp_send_error(&e),
            OtpSendFailure::Message(OTP_TOO_MANY_MESSAGE.into())
        );
    }
}

#[test]
fn says_the_code_couldnt_be_sent_when_the_hook_or_the_mailer_fails() {
    for e in [
        err(
            "Error sending magic link email",
            Some("unexpected_failure"),
            Some(500),
        ),
        err("email_send_failed", None, Some(500)),
        err(
            "Failed to reach hook within maximum time of 5.000000 seconds",
            Some("hook_timeout"),
            Some(500),
        ),
    ] {
        assert_eq!(
            describe_otp_send_error(&e),
            OtpSendFailure::Message(OTP_SEND_FAILED_MESSAGE.into())
        );
    }
}

#[test]
fn shows_the_invite_only_line_for_an_address_nobody_invited() {
    assert_eq!(
        describe_otp_send_error(&err("invite_only", None, Some(403))),
        OtpSendFailure::Message(OTP_INVITE_ONLY_MESSAGE.into())
    );
    assert_eq!(
        describe_otp_send_error(&err(
            "Signups not allowed for this instance",
            Some("signup_disabled"),
            Some(422)
        )),
        OtpSendFailure::Message(OTP_SIGNUPS_OFF_MESSAGE.into())
    );
    assert_eq!(OTP_INVITE_ONLY_MESSAGE, "Moduo is invite-only right now. Join the waitlist at moduo.app, or ask the person who invited you to use this address.");
}

#[test]
fn falls_back_to_auths_message_or_the_couldnt_send_line() {
    assert_eq!(
        describe_otp_send_error(&err("Email address is invalid", None, Some(400))),
        OtpSendFailure::Message("Email address is invalid".into())
    );
    assert_eq!(
        describe_otp_send_error(&err("", None, None)),
        OtpSendFailure::Message(OTP_SEND_FAILED_MESSAGE.into())
    );
    assert_eq!(format_countdown(59.2), "1:00");
    assert_eq!(format_countdown(0.0), "0:00");
    assert_eq!(OTP_VALID_MINUTES, 10);
    assert_eq!(OTP_RESEND_SECONDS, 60);
}
