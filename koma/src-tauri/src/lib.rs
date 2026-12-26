//! Thin Tauri v2 desktop shell exposing `koma-core` to the React UI.

mod autostart;
mod cli_path;
mod commands;
mod events;
mod notifications;
mod publish;
mod tray;

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use koma_core::config::{BuildKind, resolve_data_dir};
use koma_core::engine::Engine;
use koma_core::model::BackdropMode;
use koma_core::watcher::WorkspaceWatcher;
use tauri::{Manager, WebviewWindow, WindowEvent};
use tauri_plugin_fuzen_notifications::FuzenNotificationsExt;
use tauri_plugin_window_state::StateFlags;

const SHOW_WINDOW_FALLBACK_DELAY: Duration = Duration::from_secs(3);
const DB_FILE_NAME: &str = "koma.db";
const NOTIFICATION_ICON_PNG: &[u8] = include_bytes!("../icons/128x128.png");

fn show_main_window_if_still_hidden(window: WebviewWindow) {
    thread::spawn(move || {
        thread::sleep(SHOW_WINDOW_FALLBACK_DELAY);
        if !window.is_visible().unwrap_or(true) {
            let _ = window.show();
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let identifier = context.config().identifier.clone();
    tauri_plugin_fuzen_notifications::aumid::set_process_aumid(&identifier);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if publish::is_quit_request(&args) {
                if publish::is_quit_request_for(&args, std::process::id()) {
                    tray::quit(app);
                }
            } else if !autostart::has_minimized_arg(&args) {
                tray::focus_main_window(app);
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_denylist(&[tauri_plugin_fuzen_notifications::OVERLAY_LABEL])
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // Windows' Snap Layouts over the title bar's Maximize, which `@fuzen/ui` draws.
        .plugin(tauri_plugin_fuzen_title_bar::init())
        // Shared desktop notification overlay coordinated across Fuzen apps.
        .plugin(
            tauri_plugin_fuzen_notifications::Builder::new()
                .app_identity(notifications::app_identity())
                .build(),
        )
        .on_window_event(|window, event| {
            if window.label() == "main"
                && let WindowEvent::CloseRequested { api, .. } = event
            {
                let app = window.app_handle();
                let Some(runtime) = app.try_state::<tray::TrayRuntime>() else {
                    return;
                };
                let Some(state) = app.try_state::<commands::AppState>() else {
                    return;
                };
                let settings = state.engine.get_settings().unwrap_or_default();
                let tray_active = app.tray_by_id(tray::TRAY_ID).is_some();
                if tray::should_hide_on_close(
                    tray_active,
                    settings.tray_enabled,
                    settings.minimize_to_tray_on_close,
                    runtime.started_minimized,
                    runtime.quit_requested.load(Ordering::SeqCst),
                ) {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    app.fuzen_clear_notifications();
                }
            }
        })
        .setup(|app| {
            // The copy a publish asked to quit was already gone, so this launch has nothing to do.
            if publish::is_quit_request(std::env::args()) {
                app.handle().exit(0);
                return Ok(());
            }
            let started_minimized = autostart::has_minimized_arg(std::env::args());
            let build = BuildKind::current();
            let data_dir = resolve_data_dir(build)?;
            let icon_file = data_dir.join("notification-icon.png");
            let _ = tauri_plugin_fuzen_notifications::aumid::register_windows_aumid(
                &app.config().identifier,
                notifications::APP_NAME,
                &icon_file,
                NOTIFICATION_ICON_PNG,
                notifications::APP_NAME,
            );
            let engine = Arc::new(Engine::open(&data_dir.join(DB_FILE_NAME))?);
            let _ = engine.scan_watched_roots_and_register();
            // Drain signals queued while Koma was closed before starting the live watcher.
            let startup_signals = engine.drain_notify_signals().unwrap_or_default();

            let callback = events::build_watch_callback(app.handle().clone());
            let signal_callback = events::build_signal_callback(app.handle().clone());
            let watcher = WorkspaceWatcher::start_with_signals(
                Arc::clone(&engine),
                callback,
                Some(signal_callback),
            )
            .ok();

            let window = app
                .get_webview_window("main")
                .expect("tauri.conf.json defines the main window");
            let settings = engine.get_settings()?;
            commands::apply_theme(&window, settings.theme);
            let applied = commands::apply_backdrop(&window, BackdropMode::Off, settings.backdrop);
            notifications::sync_notification_config(app.handle(), &settings);

            app.manage(commands::Backdrop(Mutex::new(applied)));
            app.manage(commands::PendingStartupSignals(Mutex::new(startup_signals)));
            app.manage(commands::AppState {
                engine,
                watcher: Mutex::new(watcher),
            });
            app.manage(tray::TrayRuntime::new(started_minimized));

            let app_state = app.state::<commands::AppState>();
            let tray_runtime = app.state::<tray::TrayRuntime>();
            let _ = tray::sync_tray(
                app.handle(),
                &app_state.engine,
                &tray_runtime,
                settings.tray_enabled || started_minimized,
            );
            if settings.start_with_windows {
                let _ = autostart::sync_autostart(true, settings.start_minimized_to_tray, build);
            }

            if !started_minimized {
                show_main_window_if_still_hidden(window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_meta,
            commands::get_app_changelog,
            commands::effective_backdrop,
            commands::is_dev_build,
            commands::reveal_startup_window,
            commands::get_settings,
            commands::save_settings,
            commands::list_projects_summary,
            commands::init_project,
            commands::add_watched_root,
            commands::pin_project,
            commands::remove_project,
            commands::set_project_archived,
            commands::preview_agents_md,
            commands::builtin_taxonomy,
            commands::inheritance_review,
            commands::apply_inheritance_review,
            commands::write_agents_md,
            commands::preview_all_agents_md,
            commands::update_all_agents_md,
            commands::restore_agents_md_backup,
            commands::open_agents_md_backup,
            commands::bundled_skill_status,
            commands::install_bundled_skill,
            commands::update_outdated_skills,
            commands::restore_skill_backup,
            commands::open_skill_backup,
            commands::link_claude_md,
            commands::scan_watched_roots,
            commands::update_project_config,
            commands::preview_delete_subproject,
            commands::delete_subproject,
            commands::resolve_project_file_icon,
            commands::discover_project_icons,
            commands::import_project_icon,
            commands::cleanup_unused_project_icons,
            commands::list_tasks,
            commands::ready_tasks,
            commands::get_task,
            commands::get_task_detail,
            commands::create_task,
            commands::update_task,
            commands::reorder_task,
            commands::add_comment,
            commands::add_deferral_note,
            commands::delete_task,
            commands::gh_status,
            commands::detect_github_repo,
            commands::github_sync,
            commands::github_publish,
            commands::github_post_comment,
            commands::list_checks,
            commands::outstanding_checks,
            commands::create_check,
            commands::update_check,
            commands::delete_check,
            commands::link_check,
            commands::record_check_run,
            commands::import_testing_md,
            commands::project_version,
            commands::detect_version_source,
            commands::changelog_preview,
            commands::publish_changelog,
            commands::release_workspace,
            commands::save_release_draft,
            commands::discard_release_draft,
            commands::publish_release,
            commands::update_published_release,
            commands::similar_tasks,
            commands::find_duplicates,
            commands::dismiss_duplicate,
            commands::add_task_file,
            commands::remove_task_file,
            commands::relink_task_file,
            commands::task_has_files_folder,
            commands::open_task_file,
            commands::reveal_task_file,
            commands::read_task_file_preview,
            commands::open_project_folder,
            commands::cli_path_status,
            commands::add_cli_to_path,
            commands::move_task,
            commands::list_templates,
            commands::upsert_global_template,
            commands::delete_global_template,
            commands::upsert_project_template,
            commands::delete_project_template,
            commands::scan_project_sync,
            commands::sync_status_all,
            commands::resolve_task_sync,
            commands::resolve_project_sync,
            commands::take_pending_startup_signals,
            notifications::send_test_notification,
        ])
        .run(context)
        .expect("error while running Koma desktop application");
}
