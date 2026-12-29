//! Windows system tray icon lifecycle, live review/check counts, and close-to-tray behavior.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use koma_core::engine::Engine;
use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_fuzen_notifications::FuzenNotificationsExt;

pub const TRAY_ID: &str = "koma-tray";
const MENU_OPEN: &str = "tray-open";
const MENU_NEW_TASK: &str = "tray-new-task";
const MENU_STATUS: &str = "tray-status";
const MENU_QUIT: &str = "tray-quit";

/// Shared desktop runtime flags and live tray menu handle.
pub struct TrayRuntime {
    pub started_minimized: bool,
    pub initial_reveal_done: AtomicBool,
    pub quit_requested: AtomicBool,
    status_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

impl TrayRuntime {
    pub fn new(started_minimized: bool) -> Self {
        Self {
            started_minimized,
            initial_reveal_done: AtomicBool::new(false),
            quit_requested: AtomicBool::new(false),
            status_item: Mutex::new(None),
        }
    }
}

/// Formats the read-only live status line shared by the tray menu and tooltip.
pub fn format_tray_status(review_count: u32, waiting_checks_count: usize) -> String {
    match (review_count, waiting_checks_count) {
        (0, 0) => "All Clear".to_string(),
        (review, 0) => format!("Review: {review}"),
        (0, checks) => format!("Checks Waiting: {checks}"),
        (review, checks) => format!("Review: {review} · Checks Waiting: {checks}"),
    }
}

/// Formats the tray hover tooltip with the live status summary.
pub fn format_tray_tooltip(review_count: u32, waiting_checks_count: usize) -> String {
    format!(
        "{} — {}",
        crate::notifications::APP_NAME,
        format_tray_status(review_count, waiting_checks_count)
    )
}

/// Predicate controlling whether closing the main window hides it to the tray instead of exiting.
pub fn should_hide_on_close(
    tray_active: bool,
    tray_enabled: bool,
    minimize_to_tray_on_close: bool,
    started_minimized: bool,
    quit_requested: bool,
) -> bool {
    !quit_requested
        && tray_active
        && minimize_to_tray_on_close
        && (tray_enabled || started_minimized)
}

fn compute_tray_counts(engine: &Engine) -> (u32, usize) {
    let review_count = engine
        .list_projects_summary()
        .unwrap_or_default()
        .into_iter()
        .filter(|project| !project.is_archived)
        .map(|project| project.review_count)
        .sum();
    let waiting_checks = engine
        .outstanding_checks()
        .map(|checks| checks.len())
        .unwrap_or(0);
    (review_count, waiting_checks)
}

/// Restores, shows, and focuses the main window.
pub fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Exits Koma for good, past close-to-tray.
pub fn quit(app: &AppHandle) {
    app.fuzen_clear_notifications();
    if let Some(runtime) = app.try_state::<TrayRuntime>() {
        runtime.quit_requested.store(true, Ordering::SeqCst);
    }
    app.exit(0);
}

/// Left-click tray behavior: hide when already visible and focused, otherwise restore and focus.
pub fn toggle_or_focus_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let visible = window.is_visible().unwrap_or(false);
    let minimized = window.is_minimized().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    if !visible || minimized || !focused {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    } else {
        let _ = window.hide();
    }
}

/// Creates, refreshes, or removes the system tray icon to match `enabled`.
pub fn sync_tray(
    app: &AppHandle,
    engine: &Engine,
    runtime: &TrayRuntime,
    enabled: bool,
) -> Result<(), String> {
    if !enabled {
        let _ = app.remove_tray_by_id(TRAY_ID);
        if let Ok(mut guard) = runtime.status_item.lock() {
            *guard = None;
        }
        return Ok(());
    }

    if app.tray_by_id(TRAY_ID).is_some() {
        refresh_tray_status(app);
        return Ok(());
    }

    let (review_count, waiting_checks) = compute_tray_counts(engine);
    let open_item = MenuItemBuilder::with_id(
        MENU_OPEN,
        format!("Open {}", crate::notifications::APP_NAME),
    )
    .build(app)
    .map_err(|error| error.to_string())?;
    let new_task_item = MenuItemBuilder::with_id(MENU_NEW_TASK, "New Task")
        .build(app)
        .map_err(|error| error.to_string())?;
    let status_item = MenuItemBuilder::with_id(
        MENU_STATUS,
        format_tray_status(review_count, waiting_checks),
    )
    .enabled(false)
    .build(app)
    .map_err(|error| error.to_string())?;
    let quit_item = MenuItemBuilder::with_id(MENU_QUIT, "Quit")
        .build(app)
        .map_err(|error| error.to_string())?;
    let menu = MenuBuilder::new(app)
        .items(&[&open_item, &new_task_item, &status_item])
        .separator()
        .item(&quit_item)
        .build()
        .map_err(|error| error.to_string())?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip(format_tray_tooltip(review_count, waiting_checks))
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => focus_main_window(app),
            MENU_NEW_TASK => {
                focus_main_window(app);
                let _ = app.emit(crate::events::EVENT_TRAY_NEW_TASK, ());
            }
            MENU_QUIT => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_or_focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app).map_err(|error| error.to_string())?;

    if let Ok(mut guard) = runtime.status_item.lock() {
        *guard = Some(status_item);
    }

    Ok(())
}

/// Refreshes the tray tooltip and disabled status menu item when the tray icon is active.
pub fn refresh_tray_status(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let Some(state) = app.try_state::<crate::commands::AppState>() else {
        return;
    };
    let Some(runtime) = app.try_state::<TrayRuntime>() else {
        return;
    };
    let (review_count, waiting_checks) = compute_tray_counts(&state.engine);
    let _ = tray.set_tooltip(Some(format_tray_tooltip(review_count, waiting_checks)));
    if let Ok(guard) = runtime.status_item.lock()
        && let Some(item) = guard.as_ref()
    {
        let _ = item.set_text(format_tray_status(review_count, waiting_checks));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_status_and_tooltip_for_all_count_combinations() {
        assert_eq!(format_tray_status(0, 0), "All Clear");
        assert_eq!(format_tray_status(3, 0), "Review: 3");
        assert_eq!(format_tray_status(0, 2), "Checks Waiting: 2");
        assert_eq!(format_tray_status(3, 2), "Review: 3 · Checks Waiting: 2");
        assert_eq!(
            format_tray_tooltip(3, 2),
            "Koma Dev — Review: 3 · Checks Waiting: 2"
        );
        assert_eq!(format_tray_tooltip(0, 0), "Koma Dev — All Clear");
    }

    #[test]
    fn close_predicate_respects_quit_flag_and_tray_state() {
        assert!(should_hide_on_close(true, true, true, false, false));
        assert!(should_hide_on_close(true, false, true, true, false));
        assert!(!should_hide_on_close(true, true, true, false, true));
        assert!(!should_hide_on_close(false, true, true, false, false));
        assert!(!should_hide_on_close(true, true, false, false, false));
        assert!(!should_hide_on_close(true, false, true, false, false));
    }
}
