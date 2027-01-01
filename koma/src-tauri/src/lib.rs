//! Thin Tauri v2 desktop shell exposing `koma-core` to the React UI.

mod autostart;
mod cli_path;
mod cli_sessions;
mod commands;
mod events;
mod notifications;
mod publish;
mod tray;

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use koma_core::config::{
    BuildKind, IS_DEV_BUILD, app_root_options, move_data_options, move_old_dev_data,
    real_app_data_dir, resolve_data_dir,
};
use koma_core::db::Database;
use koma_core::engine::Engine;
use koma_core::model::UpdateMode;
use koma_core::watcher::WorkspaceWatcher;
use tauri::utils::config::AppDirectoriesOverride;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewWindow, WindowEvent};
use tauri_plugin_fuzen_notifications::FuzenNotificationsExt;
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const SHOW_WINDOW_FALLBACK_DELAY: Duration = Duration::from_secs(3);
const DB_FILE_NAME: &str = "koma.db";
const NOTIFICATION_ICON_PNG: &[u8] = if IS_DEV_BUILD {
    include_bytes!("../icons/dev/128x128.png")
} else {
    include_bytes!("../icons/128x128.png")
};

/// Resolved data folder for the running build.
pub(crate) struct DataFolder {
    pub(crate) path: PathBuf,
}

/// Install status and data-location metadata shared between `get_app_meta` and `move_data_location`.
pub(crate) struct DataLocationMeta {
    pub(crate) other_data_folder: PathBuf,
    pub(crate) data_location: fuzen_launch::DataLocationKind,
    pub(crate) install_status: fuzen_launch::InstallStatus,
    pub(crate) can_use_local_data: bool,
}

pub(crate) fn install_status_key(status: fuzen_launch::InstallStatus) -> &'static str {
    match status {
        fuzen_launch::InstallStatus::Installed => "installed",
        fuzen_launch::InstallStatus::Portable => "portable",
        fuzen_launch::InstallStatus::OrphanedInstall => "orphanedInstall",
        fuzen_launch::InstallStatus::Other => "other",
    }
}

pub(crate) fn data_location_key(location: fuzen_launch::DataLocationKind) -> &'static str {
    match location {
        fuzen_launch::DataLocationKind::Local => "local",
        fuzen_launch::DataLocationKind::AppData => "appdata",
    }
}

fn to_plugin_update_mode(mode: UpdateMode) -> tauri_plugin_fuzen_updater::UpdateMode {
    match mode {
        UpdateMode::Manual => tauri_plugin_fuzen_updater::UpdateMode::Manual,
        UpdateMode::Notify => tauri_plugin_fuzen_updater::UpdateMode::Notify,
        UpdateMode::Download => tauri_plugin_fuzen_updater::UpdateMode::Download,
        UpdateMode::Auto => tauri_plugin_fuzen_updater::UpdateMode::Auto,
    }
}

/// Agents keep both running as their MCP server, so an update renames them instead of waiting.
const LOCKED_CLI_FILES: [&str; 2] = ["cli/Koma-CLI.exe", "cli/koma.exe"];

fn koma_swap_config() -> tauri_plugin_fuzen_updater::PortableSwapConfig {
    tauri_plugin_fuzen_updater::PortableSwapConfig {
        companion_paths: vec!["cli".to_owned()],
        allow_locked_rename_paths: LOCKED_CLI_FILES.map(str::to_owned).to_vec(),
        ..tauri_plugin_fuzen_updater::PortableSwapConfig::default()
    }
}

pub(crate) fn shutdown_runtime(app: &AppHandle) {
    app.fuzen_clear_notifications();
    if let Some(state) = app.try_state::<commands::AppState>() {
        if let Ok(mut watcher) = state.watcher.lock() {
            watcher.take();
        }
        state.engine.run_shutdown_backup_if_needed();
        state.engine.checkpoint();
    }
}

fn show_main_window_if_still_hidden(window: WebviewWindow) {
    thread::spawn(move || {
        thread::sleep(SHOW_WINDOW_FALLBACK_DELAY);
        if !window.is_visible().unwrap_or(true) {
            let _ = tauri_plugin_fuzen_updater::show_window_on_startup(&window);
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    tauri_plugin_fuzen_dev::apply_channel(&mut context, IS_DEV_BUILD);
    let deelevate_opts =
        fuzen_launch::DeelevateOptions::new().with_opt_out_flag("--quit-for-publish=");
    if matches!(
        fuzen_launch::try_deelevate_current_process(&deelevate_opts),
        fuzen_launch::DeelevateOutcome::Relaunched
    ) {
        std::process::exit(0);
    }

    let args: Vec<String> = std::env::args().collect();
    let is_quit_for_publish = publish::is_quit_request(&args);
    if !is_quit_for_publish {
        let _startup_args = tauri_plugin_fuzen_updater::handle_startup_args();
    }

    let build = BuildKind::current();
    let (updates_dir, initial_update_mode, location_meta) = if build == BuildKind::Development {
        let dev_dir = resolve_data_dir(build).unwrap_or_else(|_| PathBuf::from("data"));
        move_old_dev_data(&dev_dir);
        let other = real_app_data_dir().unwrap_or_else(|| dev_dir.clone());
        let mode = Database::read_update_mode_readonly(&dev_dir.join(DB_FILE_NAME));
        (
            dev_dir.join("updates"),
            to_plugin_update_mode(mode),
            DataLocationMeta {
                other_data_folder: other,
                data_location: fuzen_launch::DataLocationKind::AppData,
                install_status: fuzen_launch::InstallStatus::Portable,
                can_use_local_data: false,
            },
        )
    } else {
        let exe = std::env::current_exe().ok();
        let app_root = exe
            .as_deref()
            .and_then(Path::parent)
            .map(|dir| fuzen_launch::find_app_root(dir, &app_root_options()));
        if let (Some(exe_path), Some(root), Some(app_data)) =
            (exe.as_deref(), app_root.as_deref(), real_app_data_dir())
        {
            if !is_quit_for_publish {
                let _ = fuzen_launch::migrate_legacy_portable_markers(root);
                if let Some(move_req) = fuzen_launch::DataMoveRequest::parse_args(&args)
                    && let Err(error) = fuzen_launch::move_data_for_restart(
                        root,
                        &app_data,
                        move_req,
                        &move_data_options(),
                    )
                {
                    eprintln!("Couldn't move Koma's data folder: {error}");
                }
                let exe_name = exe_path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("Koma.exe");
                tauri_plugin_fuzen_updater::cleanup_stale_files(
                    root,
                    exe_name,
                    &["cli".to_owned()],
                );
            }
            let resolved = fuzen_launch::resolve_data_location(root, &app_data, &[]);
            if resolved.data_location == fuzen_launch::DataLocationKind::Local {
                context.config_mut().app.app_directories_override =
                    Some(AppDirectoriesOverride::Root(resolved.data_dir.clone()));
            }
            if !is_quit_for_publish {
                let updates_dir = resolved.data_dir.join("updates");
                let copy_kind = tauri_plugin_fuzen_updater::detect_copy_kind(root, &[]);
                if tauri_plugin_fuzen_updater::apply_staged_on_startup(
                    &updates_dir,
                    exe_path,
                    env!("CARGO_PKG_VERSION"),
                    copy_kind,
                    &koma_swap_config(),
                ) {
                    std::process::exit(0);
                }
            }
            let mode = Database::read_update_mode_readonly(&resolved.data_dir.join(DB_FILE_NAME));
            (
                resolved.data_dir.join("updates"),
                to_plugin_update_mode(mode),
                DataLocationMeta {
                    other_data_folder: resolved.other_data_dir,
                    data_location: resolved.data_location,
                    install_status: resolved.install_status,
                    can_use_local_data: resolved.can_use_local_data,
                },
            )
        } else {
            let fallback = resolve_data_dir(build).unwrap_or_else(|_| PathBuf::from("data"));
            let mode = Database::read_update_mode_readonly(&fallback.join(DB_FILE_NAME));
            (
                fallback.join("updates"),
                to_plugin_update_mode(mode),
                DataLocationMeta {
                    other_data_folder: fallback.clone(),
                    data_location: fuzen_launch::DataLocationKind::AppData,
                    install_status: fuzen_launch::InstallStatus::Installed,
                    can_use_local_data: false,
                },
            )
        }
    };

    let identifier = context.config().identifier.clone();
    tauri_plugin_fuzen_notifications::aumid::set_process_aumid(&identifier);

    let app_handle_slot: Arc<Mutex<Option<AppHandle>>> = Arc::new(Mutex::new(None));
    let busy_slot = Arc::clone(&app_handle_slot);
    let exit_slot = Arc::clone(&app_handle_slot);
    let setup_slot = Arc::clone(&app_handle_slot);

    let mut builder = tauri::Builder::default()
        .manage(location_meta)
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg == fuzen_launch::MOVE_DATA_FLAG) {
                return;
            }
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
        .plugin(tauri_plugin_fuzen_backdrop::init())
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
        });

    if IS_DEV_BUILD {
        builder = builder.plugin(tauri_plugin_fuzen_dev::init());
    }

    let updater_plugin = tauri_plugin_fuzen_updater::Builder::new()
        .dev_build(IS_DEV_BUILD)
        .updates_dir(updates_dir)
        .companion_paths(["cli"])
        .allow_locked_rename_paths(LOCKED_CLI_FILES)
        .initial_mode(initial_update_mode)
        .is_busy(move || {
            let Ok(guard) = busy_slot.lock() else {
                return false;
            };
            let Some(app) = guard.as_ref() else {
                return false;
            };
            app.try_state::<commands::AppState>()
                .is_some_and(|state| state.busy_ops.load(Ordering::SeqCst) > 0)
        })
        .on_before_exit(move || {
            if let Ok(guard) = exit_slot.lock()
                && let Some(app) = guard.as_ref()
            {
                let _ = app.save_window_state(
                    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
                );
                shutdown_runtime(app);
            }
        });

    let builder = updater_plugin.register(builder);

    builder
        .setup(move |app| {
            // The copy a publish asked to quit was already gone, so this launch has nothing to do.
            if publish::is_quit_request(std::env::args()) {
                app.handle().exit(0);
                return Ok(());
            }
            if let Ok(mut guard) = setup_slot.lock() {
                *guard = Some(app.handle().clone());
            }
            let started_minimized = autostart::has_minimized_arg(std::env::args());
            let build = BuildKind::current();
            let data_dir = resolve_data_dir(build)?;
            app.manage(DataFolder {
                path: data_dir.clone(),
            });
            let icon_file = data_dir.join("notification-icon.png");
            let _ = tauri_plugin_fuzen_notifications::aumid::register_windows_aumid(
                &app.config().identifier,
                notifications::APP_NAME,
                &icon_file,
                NOTIFICATION_ICON_PNG,
                notifications::APP_NAME,
            );
            let engine = Arc::new(Engine::open_for_this_build(&data_dir.join(DB_FILE_NAME))?);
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
            notifications::sync_notification_config(app.handle(), &settings);

            app.manage(commands::PendingStartupSignals(Mutex::new(startup_signals)));
            let timer_engine = Arc::clone(&engine);
            let timer_app = app.handle().clone();
            thread::spawn(move || {
                loop {
                    thread::sleep(Duration::from_secs(30));
                    if let Ok(Some(_)) =
                        timer_engine.run_backup_if_due(koma_core::backup::BackupTrigger::Timer)
                    {
                        let _ = timer_app.emit(events::EVENT_BACKUP_STATUS_CHANGED, ());
                    }
                }
            });
            app.manage(commands::AppState {
                engine,
                watcher: Mutex::new(watcher),
                busy_ops: Arc::new(std::sync::atomic::AtomicUsize::new(0)),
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
            commands::save_update_mode,
            commands::open_data_folder,
            commands::move_data_location,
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
            commands::project_folder_icon,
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
            commands::git_repositories,
            commands::git_action,
            commands::github_sync,
            commands::github_publish,
            commands::github_post_comment,
            commands::list_checks,
            commands::outstanding_checks,
            commands::check_template_usage,
            commands::save_check_template,
            commands::delete_check_template,
            commands::list_template_projects,
            commands::create_template_project,
            commands::save_as_template_project,
            commands::add_template_tasks,
            commands::delete_template_project,
            commands::preview_synced_links,
            commands::save_synced_template,
            commands::delete_synced_template,
            commands::unlink_synced_task,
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
            commands::cli_health,
            commands::add_cli_to_path,
            commands::move_task,
            commands::list_templates,
            commands::upsert_global_template,
            commands::delete_global_template,
            commands::upsert_project_template,
            commands::delete_project_template,
            commands::relink_project_path,
            commands::preview_smart_relink,
            commands::apply_smart_relink,
            commands::inspect_legacy_tasks_folders,
            commands::remove_legacy_tasks_folders,
            commands::get_backup_status,
            commands::update_backup_settings,
            commands::run_backup_now,
            commands::inspect_restore_points,
            commands::restore_backup,
            commands::resolve_backup_conflict,
            commands::take_pending_startup_signals,
            notifications::send_test_notification,
        ])
        .build(context)
        .expect("error while building Koma desktop application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                shutdown_runtime(app);
            }
        });
}
