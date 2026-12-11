//! What a health event may carry.

use serde_json::{Map, Value};

use crate::{Facts, HealthEvent};

/// A panic message is cut to this many characters.
pub const MESSAGE_LIMIT: usize = 200;

/// The event as it may leave the app, or None when it is not a health event.
pub fn shape(
    _name: &str,
    _properties: Map<String, Value>,
    _facts: &Facts,
    _install_id: &str,
) -> Option<HealthEvent> {
    unimplemented!()
}
