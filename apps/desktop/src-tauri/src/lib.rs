use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

const AUTH_URL_PREFIX: &str = "oryxa://auth/";
/// Event that tells the frontend to call `take_auth_url`.
const AUTH_CALLBACK_EVENT: &str = "auth-callback";
const KEYRING_SERVICE: &str = "in.oryxa.desktop";
/// Keychain items the webview may read and write: the session and the optional Anthropic API key for the local agent.
const KEYRING_ACCOUNTS: [&str; 2] = ["refresh_token", "anthropic_api_key"];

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

fn keyring_entry(name: &str) -> Result<keyring::Entry, String> {
    if !KEYRING_ACCOUNTS.contains(&name) {
        return Err(format!("Unknown keychain item: {name}"));
    }
    keyring::Entry::new(KEYRING_SERVICE, name).map_err(keyring_error)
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
fn save_secret(name: String, value: String) -> Result<(), String> {
    keyring_entry(&name)?.set_password(&value).map_err(keyring_error)
}

#[tauri::command(async)]
fn load_secret(name: String) -> Result<Option<String>, String> {
    match keyring_entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(keyring_error(err)),
    }
}

#[tauri::command(async)]
fn clear_secret(name: String) -> Result<(), String> {
    match keyring_entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(keyring_error(err)),
    }
}

/// Native window material set up at launch: "vibrancy" | "mica" | "acrylic" | "none".
/// `window_material` reports "none" instead while macOS's Reduce Transparency is on.
struct WindowMaterial(&'static str);

#[tauri::command]
fn window_material(material: tauri::State<'_, WindowMaterial>) -> &'static str {
    #[cfg(target_os = "macos")]
    if reduce_transparency() {
        return "none";
    }
    material.0
}

/// System Settings › Accessibility › Display › Reduce Transparency.
/// WKWebView has no `prefers-reduced-transparency`, so AppKit is asked instead.
#[cfg(target_os = "macos")]
fn reduce_transparency() -> bool {
    objc2_app_kit::NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency()
}

/// Reduce Transparency, now and whenever it changes: the window drops or restores its vibrancy, and the page
/// hears "window-material" ("none" or "vibrancy") so it paints opaque or lets the blur through.
#[cfg(target_os = "macos")]
fn follow_reduce_transparency(app: &tauri::App) {
    use block2::RcBlock;
    use objc2_app_kit::{NSWorkspace, NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification};
    use objc2_foundation::NSNotification;
    use std::{
        ptr::NonNull,
        sync::atomic::{AtomicBool, Ordering},
    };

    let handle = app.handle().clone();
    // The window opens with the vibrancy from tauri.macos.conf.json.
    let reduced = AtomicBool::new(false);
    let apply = move || {
        let reduce = reduce_transparency();
        // The notification also fires for Increase Contrast, Reduce Motion and the other display options.
        if reduced.swap(reduce, Ordering::Relaxed) == reduce {
            return;
        }
        if let Some(window) = handle.get_webview_window("main") {
            let effects = if reduce {
                None
            } else {
                handle.config().app.windows.first().and_then(|w| w.window_effects.clone())
            };
            if let Err(err) = window.set_effects(effects) {
                eprintln!("failed to set window effects: {err}");
            }
        }
        let _ = handle.emit("window-material", if reduce { "none" } else { "vibrancy" });
    };
    apply();

    let block = RcBlock::new(move |_: NonNull<NSNotification>| apply());
    // SAFETY: the name is AppKit's own constant, there is no object filter, and a nil queue runs the block on
    // the posting thread (the main thread for workspace notifications), where everything it touches is safe.
    let observer = unsafe {
        NSWorkspace::sharedWorkspace().notificationCenter().addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification),
            None,
            None,
            &block,
        )
    };
    // Observed for the app's whole life, so the token is never removed.
    std::mem::forget(observer);
}

/// The design is drawn 1:1 in CSS px, about 15% larger than native macOS text; scale the page to Mac density.
/// Keep in sync with `MACOS_ZOOM` in src/lib/native/window.ts.
#[cfg(target_os = "macos")]
const MACOS_ZOOM: f64 = 0.9;

/// macOS vibrancy comes from `tauri.macos.conf.json`; the zoom is set here, before the page paints.
#[cfg(target_os = "macos")]
fn apply_window_material(app: &tauri::App) -> &'static str {
    if let Some(window) = app.get_webview_window("main")
        && let Err(err) = window.set_zoom(MACOS_ZOOM)
    {
        eprintln!("failed to set webview zoom: {err}");
    }
    follow_reduce_transparency(app);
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
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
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
            take_auth_url,
            window_material,
            save_secret,
            load_secret,
            clear_secret
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::{is_auth_url, keyring_entry};

    #[test]
    fn keychain_only_allows_known_items() {
        assert_eq!(keyring_entry("other").err().as_deref(), Some("Unknown keychain item: other"));
        assert_eq!(keyring_entry("").err().as_deref(), Some("Unknown keychain item: "));
    }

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
