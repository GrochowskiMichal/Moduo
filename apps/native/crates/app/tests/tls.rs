//! ND-2: the PostHog SDK must not bring a second rustls crypto provider. With two, rustls can't
//! pick a default and `ClientConfig::builder()`, which the realtime socket calls for `wss://`,
//! panics on every cloud session.

#[test]
fn one_crypto_provider_so_the_realtime_socket_can_connect() {
    let built = std::panic::catch_unwind(|| {
        let _ = rustls::ClientConfig::builder();
    });
    assert!(built.is_ok(), "rustls has more than one crypto provider");
}
