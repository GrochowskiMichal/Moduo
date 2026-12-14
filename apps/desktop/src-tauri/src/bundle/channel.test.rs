use super::Channel;

#[test]
fn names_round_trip() {
    for channel in [Channel::Staging, Channel::Production] {
        assert_eq!(Channel::parse(channel.as_str()), Some(channel));
    }
    assert_eq!(Channel::Staging.as_str(), "staging");
    assert_eq!(Channel::Production.as_str(), "production");
    assert_eq!(Channel::parse("beta"), None);
    assert_eq!(Channel::parse("Production"), None);
}

#[test]
fn channel_comes_from_the_updater_endpoints() {
    let staging = [
        "https://updates.moduo.app/desktop/staging/{{target}}/{{arch}}/{{current_version}}",
        "https://github.com/GrochowskiMichal/moduo-releases/releases/download/staging-latest/latest.json",
    ];
    assert_eq!(Channel::from_updater_endpoints(&staging), Some(Channel::Staging));

    let production = [
        "https://updates.moduo.app/desktop/production/{{target}}/{{arch}}/{{current_version}}",
    ];
    assert_eq!(Channel::from_updater_endpoints(&production), Some(Channel::Production));

    // A GitHub bridge URL alone names no `/desktop/<channel>/` segment.
    let bridge_only = [
        "https://github.com/GrochowskiMichal/moduo-releases/releases/download/staging-latest/latest.json",
    ];
    assert_eq!(Channel::from_updater_endpoints(&bridge_only), None);

    let unknown = ["https://updates.moduo.app/desktop/nightly/x/y/z"];
    assert_eq!(Channel::from_updater_endpoints(&unknown), None);

    let none: [&str; 0] = [];
    assert_eq!(Channel::from_updater_endpoints(&none), None);
}
