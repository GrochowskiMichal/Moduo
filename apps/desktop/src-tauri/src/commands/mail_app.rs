//! The code step's mail button in the Mac app (AO-3, call 23a;
//! specs/auth-onboarding.md "The mail button"): "Open [default mail app]" for
//! every address. The web can't know the Mac's mail app and a `mailto:` link
//! opens a blank message, so the shell reads the `mailto:` handler from Launch
//! Services and opens that app. Neither command takes input from the webview.

#[cfg(target_os = "macos")]
use std::path::Path;
#[cfg(target_os = "macos")]
use std::process::Command;

/// Mail, when nobody picked another `mailto:` handler (Launch Services keeps no entry then).
const APPLE_MAIL: &str = "com.apple.mail";

/// The `mailto:` handler's bundle id in Launch Services' `LSHandlers` list.
fn mailto_handler(handlers: &serde_json::Value) -> Option<String> {
    handlers
        .as_array()?
        .iter()
        .find(|h| {
            h.get("LSHandlerURLScheme")
                .and_then(|v| v.as_str())
                .is_some_and(|scheme| scheme.eq_ignore_ascii_case("mailto"))
        })
        .and_then(|h| h.get("LSHandlerRoleAll").and_then(|v| v.as_str()))
        .map(str::to_string)
        .filter(|id| is_bundle_id(id))
}

/// A bundle id we'll hand to `open -b` and `mdfind`: reverse-DNS characters only.
fn is_bundle_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 255
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// "Spark Desktop" from ".../Spark Desktop.app", the name Finder and the Dock show.
fn app_name(path: &str) -> Option<String> {
    let name = path.trim().trim_end_matches('/').rsplit('/').next()?;
    let stem = name.strip_suffix(".app")?;
    (!stem.is_empty()).then(|| stem.to_string())
}

#[cfg(target_os = "macos")]
fn default_mail_bundle_id() -> String {
    let Some(home) = std::env::var_os("HOME") else {
        return APPLE_MAIL.to_string();
    };
    let prefs = Path::new(&home).join(
        "Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist",
    );
    Command::new("/usr/bin/plutil")
        .args(["-extract", "LSHandlers", "json", "-o", "-"])
        .arg(&prefs)
        .output()
        .ok()
        .filter(|out| out.status.success())
        .and_then(|out| serde_json::from_slice::<serde_json::Value>(&out.stdout).ok())
        .and_then(|handlers| mailto_handler(&handlers))
        .unwrap_or_else(|| APPLE_MAIL.to_string())
}

#[cfg(target_os = "macos")]
fn default_mail_name() -> Option<String> {
    let id = default_mail_bundle_id();
    let query = format!("kMDItemCFBundleIdentifier == '{id}'");
    let found = Command::new("/usr/bin/mdfind")
        .arg(query)
        .output()
        .ok()
        .filter(|out| out.status.success())
        .and_then(|out| {
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .find_map(app_name)
        });
    // Spotlight off or still indexing: Mail is still Mail.
    found.or_else(|| (id == APPLE_MAIL).then(|| "Mail".to_string()))
}

/// The default mail app's name ("Mail", "Spark Desktop"), or `None` when it
/// can't be read (another OS, no handler found).
#[tauri::command]
pub async fn default_mail_app() -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(default_mail_name)
            .await
            .map_err(|e| format!("default_mail_app_failed: {e}"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(None)
    }
}

/// Open the default mail app (its inbox, not a blank message).
#[tauri::command]
pub async fn open_default_mail_app() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let id = tauri::async_runtime::spawn_blocking(default_mail_bundle_id)
            .await
            .map_err(|e| format!("open_default_mail_app_failed: {e}"))?;
        let status = Command::new("/usr/bin/open")
            .args(["-b", &id])
            .status()
            .map_err(|e| format!("open_default_mail_app_failed: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("open_default_mail_app_failed".to_string())
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("unsupported_platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_mailto_handler() {
        let handlers = json!([
            { "LSHandlerURLScheme": "https", "LSHandlerRoleAll": "com.google.chrome" },
            { "LSHandlerURLScheme": "mailto", "LSHandlerRoleAll": "com.readdle.SparkDesktop" },
        ]);
        assert_eq!(
            mailto_handler(&handlers).as_deref(),
            Some("com.readdle.SparkDesktop")
        );
    }

    #[test]
    fn no_mailto_entry_means_no_handler() {
        let handlers = json!([{ "LSHandlerURLScheme": "https", "LSHandlerRoleAll": "x.y" }]);
        assert_eq!(mailto_handler(&handlers), None);
        assert_eq!(mailto_handler(&json!({})), None);
    }

    #[test]
    fn refuses_a_handler_that_isnt_a_bundle_id() {
        let handlers = json!([
            { "LSHandlerURLScheme": "MAILTO", "LSHandlerRoleAll": "x' || true; '" },
        ]);
        assert_eq!(mailto_handler(&handlers), None);
        assert!(is_bundle_id("com.apple.mail"));
        assert!(!is_bundle_id(""));
    }

    #[test]
    fn names_the_app_from_its_path() {
        assert_eq!(
            app_name("/Applications/Spark Desktop.app").as_deref(),
            Some("Spark Desktop")
        );
        assert_eq!(
            app_name("/System/Applications/Mail.app/").as_deref(),
            Some("Mail")
        );
        assert_eq!(app_name("/usr/bin/mail"), None);
    }
}
