//! Bridges `koma-core` filesystem watcher notifications to Tauri v2 frontend events and desktop alerts.

use koma_core::model::{StatusGroup, WatchEvent};
use koma_core::signals::NotifySignal;
use koma_core::watcher::{SignalCallback, WatchCallback};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_fuzen_notifications::NotificationTone;

pub const EVENT_TASKS_CHANGED: &str = "koma://tasks-changed";
pub const EVENT_DIVERGENCE_CHANGED: &str = "koma://divergence-changed";
pub const EVENT_PROJECTS_CHANGED: &str = "koma://projects-changed";
pub const EVENT_TRAY_NEW_TASK: &str = "koma://tray-new-task";
pub const EVENT_WORK_CYCLE_NOTIFY: &str = "koma://work-cycle-notify";
pub const EVENT_WORK_CYCLE_MISSED: &str = "koma://work-cycle-missed";
pub const EVENT_PLAY_COMPLETION_CHIME: &str = "koma://play-completion-chime";
pub const EVENT_BACKUP_STATUS_CHANGED: &str = "koma://backup-status-changed";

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
    emit_desktop_alerts(app, event);
    crate::tray::refresh_tray_status(app);
}

fn emit_desktop_alerts(app: &AppHandle, event: &WatchEvent) {
    let Some(state) = app.try_state::<crate::commands::AppState>() else {
        return;
    };
    let settings = state.engine.get_settings().unwrap_or_default();
    if event.has_divergence && settings.notify_sync_divergence {
        let project_name = state.engine.project_name(&event.project_uid);
        let message = match project_name.as_deref() {
            Some(name) => format!("{name}: Task files changed on disk and need sync review."),
            None => "Task files changed on disk and need sync review.".to_string(),
        };
        let target_id = format!("divergence:{}", event.project_uid);
        let target_label = project_name.as_deref().unwrap_or("Project");
        let coalesce_key = format!("divergence:{}", event.project_uid);
        crate::notifications::notify_desktop(
            app,
            &settings,
            NotificationTone::Warning,
            "Sync Divergence Detected",
            message,
            Some((target_id.as_str(), target_label)),
            Some(coalesce_key.as_str()),
        );
    }
    if settings.notify_review_ready {
        for task_id in &event.task_ids {
            if let Ok(record) = state
                .engine
                .get_task(task_id, Some(event.project_uid.as_str()))
                && record.status_group == StatusGroup::Review
            {
                let target_id = format!("task:{}/{}", record.project_uid, record.task.id);
                crate::notifications::notify_desktop(
                    app,
                    &settings,
                    NotificationTone::Info,
                    format!("Ready for Review: {}", record.task.id),
                    record.task.title,
                    Some((target_id.as_str(), record.project_name.as_str())),
                    Some("review"),
                );
            }
        }
    }
}

/// Builds a thread-safe `WatchCallback` bound to Tauri's `AppHandle`.
pub fn build_watch_callback(app_handle: AppHandle) -> WatchCallback {
    std::sync::Arc::new(move |event: WatchEvent| {
        emit_watch_event(&app_handle, &event);
    })
}

/// Builds a thread-safe `SignalCallback` delivering queued work-cycle alerts through Tauri.
pub fn build_signal_callback(app_handle: AppHandle) -> SignalCallback {
    std::sync::Arc::new(move |signal: NotifySignal| {
        let Some(state) = app_handle.try_state::<crate::commands::AppState>() else {
            return;
        };
        let settings = state.engine.get_settings().unwrap_or_default();
        crate::notifications::notify_work_cycle(&app_handle, &settings, signal);
    })
}
