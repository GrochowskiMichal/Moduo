//! Telling "the network is gone" from "the server said no" (`network.ts`, TV-D11a). A refusal
//! rolls one field back; a lost connection keeps a capture or a check-off on the device and sends
//! it later. Typed errors (`moduo_supabase::Error::Network`) say so directly; this reads an error
//! that only carries its message (a transport's wording differs per platform).

const NETWORK_WORDS: [&str; 13] = [
    "failed to fetch",
    "fetch failed",
    "networkerror",
    "network request failed",
    "load failed",
    "network connection was lost",
    "internet connection appears to be offline",
    "err_internet_disconnected",
    "err_network",
    "econnrefused",
    "enotfound",
    "etimedout",
    "socket hang up",
];

/// Whether an error's message means the request never reached the server (or its answer never
/// came back).
pub fn is_network_message(message: &str) -> bool {
    let lower = message.to_lowercase();
    NETWORK_WORDS.iter().any(|w| lower.contains(w))
}

/// What a write gets when the connection went while it waited its turn (it never left the
/// device): `is_network_message` reads it as one.
pub const WAITED_OFFLINE: &str = "NetworkError: The connection went before this could be sent.";
