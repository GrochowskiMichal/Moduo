//! CREW-6 (specs/anw-crew.md AC11, AC12): the Claude seats on this computer.
//! A seat is Default (Claude Code's own folder) or a `~/.claude-account<n>`
//! profile that holds a `.claude.json`. Only that the file exists is checked;
//! it is never opened. The runner names seats by id, never by path.

#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};

use serde::Serialize;

const PREFIX: &str = ".claude-account";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeSeat {
    pub id: String,
    /// As shown: "~/.claude-account2".
    pub path: String,
}

/// The profile number of "account<n>": 1–999, no leading zero.
fn account_number(id: &str) -> Option<u32> {
    let n = id.strip_prefix("account")?;
    if n.is_empty() || n.len() > 3 || n.starts_with('0') || !n.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    n.parse().ok()
}

/// "default" or "account" plus 1–999.
pub fn is_seat_id(id: &str) -> bool {
    id == "default" || account_number(id).is_some()
}

/// The signed-in profiles in `home`, in number order.
pub fn find_seats(home: &Path) -> Vec<ClaudeSeat> {
    let Ok(entries) = std::fs::read_dir(home) else { return Vec::new() };
    let mut found: Vec<(u32, ClaudeSeat)> = entries
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let id = name.strip_prefix(".claude-")?.to_string();
            let n = account_number(&id)?;
            let dir = home.join(&name);
            let signed_in = std::fs::metadata(dir.join(".claude.json")).is_ok_and(|m| m.is_file());
            (dir.is_dir() && signed_in).then(|| (n, ClaudeSeat { id, path: format!("~/{name}") }))
        })
        .collect();
    found.sort_by_key(|(n, _)| *n);
    found.into_iter().map(|(_, s)| s).collect()
}

/// The folder for CLAUDE_CONFIG_DIR: None for Default. A missing profile is an
/// error, never a fallback to Default.
pub fn seat_config_dir(home: Option<&Path>, seat: &str, agent: &str) -> Result<Option<PathBuf>, String> {
    if seat == "default" {
        return Ok(None);
    }
    let n = account_number(seat).ok_or("That isn't a seat.")?;
    let gone = || format!("{agent}'s seat ~/{PREFIX}{n} isn't on this Mac anymore. Pick another in Settings → Crew.");
    let dir = home.ok_or_else(gone)?.join(format!("{PREFIX}{n}"));
    if dir.is_dir() { Ok(Some(dir)) } else { Err(gone()) }
}

/// This user's home folder (`$HOME`).
pub fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from).filter(|p| p.is_absolute())
}

#[tauri::command]
pub fn claude_seats_list() -> Vec<ClaudeSeat> {
    home().map(|h| find_seats(&h)).unwrap_or_default()
}
