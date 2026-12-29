//! Desktop notification coordination (`tauri-plugin-fuzen-notifications` + native Windows fallback).

use koma_core::config::IS_DEV_BUILD;
use koma_core::model::{AppSettings, DesktopNotificationMode, NotificationCorner};
use koma_core::signals::{
    NotifySignal, SignalChipTone, signal_count_chips, signal_is_attention, signal_message,
    signal_status_badge, signal_target, signal_title,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fuzen_notifications::{
    AppIdentity, Corner, FuzenNotificationsExt, NotificationCardStyle, NotificationChip,
    NotificationChipTone, NotificationInput, NotificationSoundPreset, NotificationTarget,
    NotificationTone, OverlayConfig,
};
use tauri_plugin_notification::NotificationExt;

pub const APP_ID: &str = if IS_DEV_BUILD { "koma-dev" } else { "koma" };
pub const APP_NAME: &str = if IS_DEV_BUILD { "Koma Dev" } else { "Koma" };
pub const OVERLAY_URL: &str = "index.html?window=fuzen-toasts";
pub const APP_ICON_SVG: &str = if IS_DEV_BUILD {
    include_str!("../icons/dev/icon-dev.svg")
} else {
    include_str!("../icons/source.svg")
};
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

/// Payload emitted to the main WebView when Koma is focused and receives a work-cycle signal.
#[derive(Debug, Clone, Serialize)]
pub struct WorkCycleNotificationEvent {
    pub signal: NotifySignal,
    pub play_sound: bool,
}

/// Flashes Koma's taskbar button on Windows until the main window regains focus.
pub fn flash_main_window_until_focused(app: &AppHandle) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            FLASHW_ALL, FLASHW_TIMERNOFG, FLASHWINFO, FlashWindowEx,
        };
        if let Some(window) = app.get_webview_window("main")
            && window.is_visible().unwrap_or(false)
            && let Ok(hwnd) = window.hwnd()
        {
            let info = FLASHWINFO {
                cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
                hwnd: hwnd.0 as _,
                dwFlags: FLASHW_ALL | FLASHW_TIMERNOFG,
                uCount: 0,
                dwTimeout: 0,
            };
            // SAFETY: valid owned window HWND and initialized FLASHWINFO struct.
            unsafe {
                FlashWindowEx(&info);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = app;
    }
}

fn to_plugin_chip_tone(tone: SignalChipTone) -> NotificationChipTone {
    match tone {
        SignalChipTone::Neutral => NotificationChipTone::Neutral,
        SignalChipTone::Info => NotificationChipTone::Info,
        SignalChipTone::Success => NotificationChipTone::Success,
        SignalChipTone::Warning => NotificationChipTone::Warning,
    }
}

/// Delivers a work-cycle completion signal honoring global settings, per-project PC-local overrides,
/// window focus, fullscreen/Quiet Hours state, and active desktop notification mode.
pub fn notify_work_cycle(app: &AppHandle, settings: &AppSettings, signal: NotifySignal) {
    if !settings.should_notify_work_complete(&signal.project_uid) {
        return;
    }
    if main_window_in_front(app) {
        let _ = app.emit(
            crate::events::EVENT_WORK_CYCLE_NOTIFY,
            WorkCycleNotificationEvent {
                signal,
                play_sound: settings.notify_work_complete_sound,
            },
        );
        return;
    }
    if !app.fuzen_allows_notifications() {
        let _ = app.emit(crate::events::EVENT_WORK_CYCLE_MISSED, &signal);
        return;
    }

    let badge = signal_status_badge(&signal);
    let title = signal_title(&signal);
    let message = signal_message(&signal);
    let attention = signal_is_attention(&signal);
    let (target_id, target_label) = signal_target(&signal);

    match settings.desktop_notification_mode {
        DesktopNotificationMode::Off => {}
        DesktopNotificationMode::Native => {
            let native_title = format!("{badge}: {title}");
            let native_body = format!(
                "{message} (Done: {} · Review: {} · Deferred: {} · Left: {})",
                signal.done_count,
                signal.review_count,
                signal.deferred_count,
                signal.remaining_count
            );
            let _ = app
                .notification()
                .builder()
                .title(&native_title)
                .body(&native_body)
                .show();
            if settings.notify_work_complete_sound {
                let _ = app.emit(crate::events::EVENT_PLAY_COMPLETION_CHIME, ());
            }
            flash_main_window_until_focused(app);
        }
        DesktopNotificationMode::Custom => {
            let chips = signal_count_chips(&signal)
                .into_iter()
                .map(|chip| NotificationChip {
                    label: chip.label.to_owned(),
                    value: chip.value,
                    tone: to_plugin_chip_tone(chip.tone),
                })
                .collect();
            let sound = if settings.notify_work_complete_sound {
                NotificationSoundPreset::Completion
            } else {
                NotificationSoundPreset::None
            };
            let shown = app.fuzen_notify(NotificationInput {
                tone: if attention {
                    NotificationTone::Warning
                } else {
                    NotificationTone::Success
                },
                title,
                message: Some(message),
                detail: None,
                card_style: NotificationCardStyle::Milestone,
                badge: Some(badge.to_owned()),
                chips,
                sound: Some(sound),
                coalesce_key: None,
                coalesce_scope: Default::default(),
                coalesced_title: None,
                coalesced_message: None,
                count: 1,
                ttl_ms: None,
                sticky: true,
                app: Some(app_identity()),
                target: Some(NotificationTarget {
                    id: target_id,
                    label: target_label,
                }),
            });
            if shown {
                flash_main_window_until_focused(app);
            }
        }
    }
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
                ..Default::default()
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
