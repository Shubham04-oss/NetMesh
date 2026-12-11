use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

const AUTH_URL_PREFIX: &str = "oryxa://auth/";
/// Event that tells the frontend to call `take_auth_url`.
const AUTH_CALLBACK_EVENT: &str = "auth-callback";
const KEYRING_SERVICE: &str = "in.oryxa.desktop";
const KEYRING_ACCOUNT: &str = "refresh_token";

/// Latest auth deep link not yet consumed by the frontend (covers cold start,
/// where the URL arrives before any JS listener exists).
#[derive(Default)]
struct PendingAuthUrl(Mutex<Option<String>>);

fn is_auth_url(url: &str) -> bool {
    url.starts_with(AUTH_URL_PREFIX)
}

fn accept_urls(app: &AppHandle, urls: impl IntoIterator<Item = String>) {
    for url in urls.into_iter().filter(|u| is_auth_url(u)) {
        *app.state::<PendingAuthUrl>().0.lock().unwrap() = Some(url);
        let _ = app.emit(AUTH_CALLBACK_EVENT, ());
    }
}

#[tauri::command]
fn take_auth_url(pending: tauri::State<'_, PendingAuthUrl>) -> Option<String> {
    pending.0.lock().unwrap().take()
}

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT).map_err(keyring_error)
}

fn keyring_error(err: keyring::Error) -> String {
    match err {
        keyring::Error::NoDefaultStore => "No system keychain is available. On Linux, install and unlock a \
             Secret Service provider (e.g. GNOME Keyring or KWallet)."
            .into(),
        other => format!("System keychain error: {other}"),
    }
}

// `async` so keychain calls (which can block on OS prompts/D-Bus) stay off the main thread.
#[tauri::command(async)]
fn save_refresh_token(token: String) -> Result<(), String> {
    keyring_entry()?.set_password(&token).map_err(keyring_error)
}

#[tauri::command(async)]
fn load_refresh_token() -> Result<Option<String>, String> {
    match keyring_entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(keyring_error(err)),
    }
}

#[tauri::command(async)]
fn clear_refresh_token() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(keyring_error(err)),
    }
}

/// Native window material actually in effect: "vibrancy" | "mica" | "acrylic" | "none".
struct WindowMaterial(&'static str);

#[tauri::command]
fn window_material(material: tauri::State<'_, WindowMaterial>) -> &'static str {
    material.0
}

/// macOS vibrancy comes from `tauri.macos.conf.json`.
#[cfg(target_os = "macos")]
fn apply_window_material(_app: &tauri::App) -> &'static str {
    "vibrancy"
}

/// Windows needs code for the Mica (Windows 11) -> Acrylic fallback; the config can't express it.
#[cfg(windows)]
fn apply_window_material(app: &tauri::App) -> &'static str {
    let Some(window) = app.get_webview_window("main") else {
        return "none";
    };
    if window_vibrancy::apply_mica(&window, None).is_ok() {
        "mica"
    } else if window_vibrancy::apply_acrylic(&window, None).is_ok() {
        "acrylic"
    } else {
        // Window is transparent per config; without a backdrop the UI must paint opaque.
        "none"
    }
}

/// Linux has no native blur; the window stays opaque.
#[cfg(not(any(target_os = "macos", windows)))]
fn apply_window_material(_app: &tauri::App) -> &'static str {
    "none"
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // Must be registered first. With its `deep-link` feature, a second launch
    // (Windows/Linux open a new process per link) forwards its URL to the deep-link plugin.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .manage(PendingAuthUrl::default())
        .setup(|app| {
            app.manage(WindowMaterial(apply_window_material(app)));

            // Unbundled dev builds aren't registered by an installer.
            #[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
            if let Err(err) = app.deep_link().register_all() {
                eprintln!("failed to register deep link scheme: {err}");
            }

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                accept_urls(&handle, event.urls().iter().map(|u| u.to_string()));
            });

            // Cold start on Windows/Linux: the URL came in argv before our listener existed.
            if let Some(urls) = app.deep_link().get_current()? {
                accept_urls(app.handle(), urls.iter().map(|u| u.to_string()));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            take_auth_url,
            window_material,
            save_refresh_token,
            load_refresh_token,
            clear_refresh_token
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::is_auth_url;

    #[test]
    fn filters_auth_urls() {
        assert!(is_auth_url("oryxa://auth/callback?code=abc&state=xyz"));
        assert!(is_auth_url("oryxa://auth/reset?token=t"));
        assert!(!is_auth_url("oryxa://other/callback"));
        assert!(!is_auth_url("oryxa://auth.evil.com/callback"));
        assert!(!is_auth_url("oryxa://auth@evil/callback"));
        assert!(!is_auth_url("https://auth/callback"));
        assert!(!is_auth_url("oryxa://auth"));
        assert!(!is_auth_url("netmesh://auth/callback"));
    }
}
