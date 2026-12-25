//! Desktop notification coordination (`tauri-plugin-fuzen-notifications` + native Windows fallback).

use koma_core::model::{AppSettings, DesktopNotificationMode, NotificationCorner};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_fuzen_notifications::{
    AppIdentity, Corner, FuzenNotificationsExt, NotificationInput, NotificationTarget,
    NotificationTone, OverlayConfig,
};
use tauri_plugin_notification::NotificationExt;

pub const APP_ID: &str = "koma";
pub const APP_NAME: &str = "Koma";
pub const OVERLAY_URL: &str = "index.html?window=fuzen-toasts";
pub const APP_ICON_SVG: &str = include_str!("../icons/source.svg");
pub const THEME_CHANGED_EVENT: &str = "koma://theme-changed";

pub fn app_identity() -> AppIdentity {
    AppIdentity {
        id: APP_ID.to_owned(),
        name: APP_NAME.to_owned(),
        short_name: None,
        icon_svg: Some(APP_ICON_SVG.to_owned()),
    }
}

fn to_plugin_corner(corner: NotificationCorner) -> Corner {
    match corner {
        NotificationCorner::Br => Corner::Br,
        NotificationCorner::Tr => Corner::Tr,
        NotificationCorner::Bl => Corner::Bl,
        NotificationCorner::Tl => Corner::Tl,
    }
}

pub fn overlay_config(settings: &AppSettings) -> OverlayConfig {
    OverlayConfig {
        corner: to_plugin_corner(settings.notification_corner),
        show_countdown: settings.notification_show_countdown,
        sound: settings.notification_sound,
        overlay_url: OVERLAY_URL.to_owned(),
        app: Some(app_identity()),
    }
}

/// Pushes current notification preferences to the shared desktop overlay plugin.
pub fn sync_notification_config(app: &AppHandle, settings: &AppSettings) {
    app.fuzen_set_notification_config(overlay_config(settings));
    if settings.desktop_notification_mode != DesktopNotificationMode::Custom {
        app.fuzen_clear_notifications();
    }
}

fn main_window_in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main").is_some_and(|window| {
        window.is_visible().unwrap_or(false)
            && !window.is_minimized().unwrap_or(true)
            && window.is_focused().unwrap_or(false)
    })
}

/// Delivers a desktop alert while Koma is unfocused, honoring `desktop_notification_mode`.
pub fn notify_desktop(
    app: &AppHandle,
    settings: &AppSettings,
    tone: NotificationTone,
    title: impl Into<String>,
    message: impl Into<String>,
    target: Option<(&str, &str)>,
    coalesce_key: Option<&str>,
) {
    if main_window_in_front(app) {
        return;
    }
    dispatch(
        app,
        settings.desktop_notification_mode,
        tone,
        title.into(),
        message.into(),
        target,
        coalesce_key,
    );
}

fn dispatch(
    app: &AppHandle,
    mode: DesktopNotificationMode,
    tone: NotificationTone,
    title: String,
    message: String,
    target: Option<(&str, &str)>,
    coalesce_key: Option<&str>,
) {
    match mode {
        DesktopNotificationMode::Off => {}
        DesktopNotificationMode::Native => {
            let _ = app
                .notification()
                .builder()
                .title(&title)
                .body(&message)
                .show();
        }
        DesktopNotificationMode::Custom => {
            let _ = app.fuzen_notify(NotificationInput {
                tone,
                title,
                message: Some(message),
                detail: None,
                coalesce_key: coalesce_key.map(str::to_owned),
                coalesce_scope: Default::default(),
                coalesced_title: None,
                coalesced_message: None,
                count: 1,
                ttl_ms: None,
                sticky: false,
                app: Some(app_identity()),
                target: target.map(|(id, label)| NotificationTarget {
                    id: id.to_owned(),
                    label: label.to_owned(),
                }),
            });
        }
    }
}

/// Sends a sample desktop notification using the active mode (Settings → Notifications).
#[tauri::command]
pub fn send_test_notification(app: AppHandle, state: State<'_, crate::commands::AppState>) {
    let settings = state.engine.get_settings().unwrap_or_default();
    let mode = if settings.desktop_notification_mode == DesktopNotificationMode::Off {
        DesktopNotificationMode::Custom
    } else {
        settings.desktop_notification_mode
    };
    dispatch(
        &app,
        mode,
        NotificationTone::Success,
        "Test Notification".to_owned(),
        "Notifications are working.".to_owned(),
        None,
        None,
    );
}
