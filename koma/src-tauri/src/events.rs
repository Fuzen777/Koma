//! Bridges `koma-core` filesystem watcher notifications to Tauri v2 frontend events.

use koma_core::model::WatchEvent;
use koma_core::watcher::WatchCallback;
use tauri::{AppHandle, Emitter};

pub const EVENT_TASKS_CHANGED: &str = "koma://tasks-changed";
pub const EVENT_DIVERGENCE_CHANGED: &str = "koma://divergence-changed";
pub const EVENT_PROJECTS_CHANGED: &str = "koma://projects-changed";
pub const EVENT_TRAY_NEW_TASK: &str = "koma://tray-new-task";

/// Dispatches semantic Tauri events corresponding to a debounced `WatchEvent`.
pub fn emit_watch_event(app: &AppHandle, event: &WatchEvent) {
    if !event.task_ids.is_empty() || event.has_divergence || !event.projects_changed {
        let _ = app.emit(EVENT_TASKS_CHANGED, event);
    }
    if event.has_divergence {
        let _ = app.emit(EVENT_DIVERGENCE_CHANGED, event);
    }
    if event.projects_changed {
        let _ = app.emit(EVENT_PROJECTS_CHANGED, event);
    }
    crate::tray::refresh_tray_status(app);
}

/// Builds a thread-safe `WatchCallback` bound to Tauri's `AppHandle`.
pub fn build_watch_callback(app_handle: AppHandle) -> WatchCallback {
    std::sync::Arc::new(move |event: WatchEvent| {
        emit_watch_event(&app_handle, &event);
    })
}
