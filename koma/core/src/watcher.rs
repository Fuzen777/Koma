//! Lightweight local `data_dir` watcher monitoring SQLite's `PRAGMA data_version` for external
//! CLI/MCP writes and `<data_dir>/signals/` for work-cycle completion alerts.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::model::WatchEvent;
use crate::signals::{NotifySignal, is_signal_file, signals_dir};

pub const DEFAULT_DEBOUNCE_WINDOW: Duration = Duration::from_millis(120);
const DATA_VERSION_POLL_INTERVAL: Duration = Duration::from_millis(1500);

/// Normalizes paths across Windows `\\?\` canonical prefixes and slash/casing differences.
pub fn normalize_path_key(path: &Path) -> String {
    let resolved = if path.exists() {
        fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
    } else if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
        if parent.exists() {
            fs::canonicalize(parent)
                .map(|canon| canon.join(name))
                .unwrap_or_else(|_| path.to_path_buf())
        } else {
            path.to_path_buf()
        }
    } else {
        path.to_path_buf()
    };

    let mut raw = resolved.to_string_lossy().to_string();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        raw = format!(r"\\{stripped}");
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        raw = stripped.to_string();
    }

    if cfg!(windows) {
        raw = raw.replace('/', r"\").to_ascii_lowercase();
    }
    raw
}

enum WorkerMsg {
    FsEvent(Event),
    Stop,
}

pub type WatchCallback = Arc<dyn Fn(WatchEvent) + Send + Sync>;
pub type SignalCallback = Arc<dyn Fn(NotifySignal) + Send + Sync>;

/// Watches Koma's local `data_dir` (`koma.db` / `-wal` + `signals/`) so external MCP/CLI mutations
/// refresh the open desktop UI immediately without watching any project folders.
pub struct WorkspaceWatcher {
    _watcher: Mutex<RecommendedWatcher>,
    watched_paths: Mutex<HashSet<PathBuf>>,
    tx: mpsc::Sender<WorkerMsg>,
    worker: Option<JoinHandle<()>>,
}

impl WorkspaceWatcher {
    /// Starts watching `engine.data_dir()` with default debounce.
    pub fn start(engine: Arc<Engine>, callback: WatchCallback) -> KomaResult<Self> {
        Self::start_with_debounce(engine, DEFAULT_DEBOUNCE_WINDOW, callback, None)
    }

    /// Starts watching `engine.data_dir()` and `<data_dir>/signals/` for work-cycle notifications.
    pub fn start_with_signals(
        engine: Arc<Engine>,
        callback: WatchCallback,
        signal_callback: Option<SignalCallback>,
    ) -> KomaResult<Self> {
        Self::start_with_debounce(engine, DEFAULT_DEBOUNCE_WINDOW, callback, signal_callback)
    }

    pub fn start_with_debounce(
        engine: Arc<Engine>,
        debounce: Duration,
        callback: WatchCallback,
        signal_callback: Option<SignalCallback>,
    ) -> KomaResult<Self> {
        let (tx, rx) = mpsc::channel::<WorkerMsg>();
        let event_tx = tx.clone();

        let raw_watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                let _ = event_tx.send(WorkerMsg::FsEvent(event));
            }
        })
        .map_err(|err| KomaError::Io(std::io::Error::other(err.to_string())))?;

        let mut instance = Self {
            _watcher: Mutex::new(raw_watcher),
            watched_paths: Mutex::new(HashSet::new()),
            tx,
            worker: None,
        };
        instance.sync_watches(&engine)?;

        let worker_engine = Arc::clone(&engine);
        let handle = thread::spawn(move || {
            run_worker_loop(
                rx,
                &worker_engine,
                debounce,
                &callback,
                signal_callback.as_ref(),
            );
        });
        instance.worker = Some(handle);

        Ok(instance)
    }

    /// Ensures Koma's local `data_dir` and `<data_dir>/signals/` are watched.
    pub fn sync_watches(&self, engine: &Engine) -> KomaResult<()> {
        let Some(data_dir) = engine.data_dir() else {
            return Ok(());
        };
        let _ = fs::create_dir_all(data_dir);
        let sig_dir = signals_dir(data_dir);
        let _ = fs::create_dir_all(&sig_dir);

        let mut watcher = self
            ._watcher
            .lock()
            .map_err(|_| KomaError::Conflict("Watcher mutex poisoned".to_string()))?;
        let mut tracked = self
            .watched_paths
            .lock()
            .map_err(|_| KomaError::Conflict("Watcher set poisoned".to_string()))?;

        for target in [data_dir.to_path_buf(), sig_dir] {
            if !target.exists() {
                continue;
            }
            let canon = fs::canonicalize(&target).unwrap_or(target);
            if !tracked.contains(&canon)
                && watcher.watch(&canon, RecursiveMode::NonRecursive).is_ok()
            {
                tracked.insert(canon);
            }
        }
        Ok(())
    }
}

impl Drop for WorkspaceWatcher {
    fn drop(&mut self) {
        let _ = self.tx.send(WorkerMsg::Stop);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

fn is_db_touch_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|name| {
            let lower = name.to_ascii_lowercase();
            lower == "koma.db" || lower == "koma.db-wal" || lower == "koma.db-journal"
        })
}

fn run_worker_loop(
    rx: mpsc::Receiver<WorkerMsg>,
    engine: &Engine,
    debounce: Duration,
    callback: &WatchCallback,
    signal_callback: Option<&SignalCallback>,
) {
    let mut last_data_version = engine.db().data_version().unwrap_or(0);
    let mut last_db_touch: Option<Instant> = None;
    let mut last_signal_at: Option<Instant> = None;
    let mut last_poll_at = Instant::now();

    let check_and_emit_db_change = |last_ver: &mut i64| {
        if let Ok(current_ver) = engine.db().data_version()
            && current_ver != *last_ver
        {
            *last_ver = current_ver;
            callback(WatchEvent {
                project_uid: String::new(),
                task_ids: Vec::new(),
                projects_changed: true,
            });
        }
    };

    loop {
        let timeout = match (last_db_touch, last_signal_at) {
            (Some(_), _) | (_, Some(_)) => Duration::from_millis(35),
            (None, None) => Duration::from_millis(350),
        };

        match rx.recv_timeout(timeout) {
            Ok(WorkerMsg::Stop) => break,
            Ok(WorkerMsg::FsEvent(event)) => {
                if matches!(event.kind, EventKind::Access(_)) {
                    continue;
                }
                let sig_dir = engine.data_dir().map(signals_dir);
                for path in event.paths {
                    if sig_dir
                        .as_deref()
                        .is_some_and(|dir| is_signal_file(&path, dir))
                    {
                        last_signal_at = Some(Instant::now());
                    } else if is_db_touch_path(&path) {
                        last_db_touch = Some(Instant::now());
                    }
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }

        if let Some(ts) = last_signal_at
            && ts.elapsed() >= Duration::from_millis(60)
        {
            last_signal_at = None;
            if let Some(cb) = signal_callback
                && let Ok(signals) = engine.drain_notify_signals()
            {
                for signal in signals {
                    cb(signal);
                }
            }
        }

        if let Some(ts) = last_db_touch
            && ts.elapsed() >= debounce
        {
            last_db_touch = None;
            check_and_emit_db_change(&mut last_data_version);
            last_poll_at = Instant::now();
        } else if last_poll_at.elapsed() >= DATA_VERSION_POLL_INTERVAL {
            last_poll_at = Instant::now();
            check_and_emit_db_change(&mut last_data_version);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tempfile::TempDir;

    #[test]
    fn watcher_ignores_same_engine_writes_and_emits_on_external_process_sqlite_commits() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("koma.db");
        let proj_dir = temp.path().join("Kotodama");
        let ui_engine = Arc::new(Engine::open(&db_path).unwrap());
        let project = ui_engine
            .init_project(&proj_dir, "Kotodama", "KOTO")
            .unwrap();

        let event_count = Arc::new(AtomicUsize::new(0));
        let count_ref = Arc::clone(&event_count);

        let watcher = WorkspaceWatcher::start(
            Arc::clone(&ui_engine),
            Arc::new(move |_| {
                count_ref.fetch_add(1, Ordering::SeqCst);
            }),
        )
        .unwrap();

        thread::sleep(Duration::from_millis(120));

        // Same-engine mutation does NOT increment SQLite `PRAGMA data_version` on `ui_engine`.
        ui_engine
            .create_task(crate::model::CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "UI task".to_string(),
                ..Default::default()
            })
            .unwrap();
        thread::sleep(Duration::from_millis(250));
        assert_eq!(event_count.load(Ordering::SeqCst), 0);

        // External `koma mcp` engine committing to the same `koma.db` increments `data_version` and triggers refresh!
        let mcp_engine = Engine::open(&db_path).unwrap();
        mcp_engine
            .create_task(crate::model::CreateTaskInput {
                project_uid: project.uid,
                title: "External MCP task".to_string(),
                ..Default::default()
            })
            .unwrap();

        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if event_count.load(Ordering::SeqCst) > 0 {
                break;
            }
            thread::sleep(Duration::from_millis(40));
        }

        assert!(
            event_count.load(Ordering::SeqCst) > 0,
            "expected external SQLite commit to emit WatchEvent"
        );

        drop(watcher);
    }

    #[test]
    fn workspace_watcher_drains_signal_files_without_emitting_watch_events() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("koma.db");
        let proj_dir = temp.path().join("KomaProj");
        let engine = Arc::new(Engine::open(&db_path).unwrap());
        let project = engine.init_project(&proj_dir, "KomaProj", "KP").unwrap();

        let watch_count = Arc::new(AtomicUsize::new(0));
        let received_signals = Arc::new(Mutex::new(Vec::<NotifySignal>::new()));
        let wc = Arc::clone(&watch_count);
        let rs = Arc::clone(&received_signals);

        let watcher = WorkspaceWatcher::start_with_signals(
            Arc::clone(&engine),
            Arc::new(move |_| {
                wc.fetch_add(1, Ordering::SeqCst);
            }),
            Some(Arc::new(move |sig| {
                if let Ok(mut guard) = rs.lock() {
                    guard.push(sig);
                }
            })),
        )
        .unwrap();

        thread::sleep(Duration::from_millis(120));

        let emitted = engine
            .emit_notify_signal(
                &project.uid,
                crate::signals::NotifyInput {
                    done_count: 2,
                    review_count: 1,
                    summary: Some("Done!".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if !received_signals.lock().unwrap().is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(40));
        }

        let got = received_signals.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].id, emitted.id);
        assert_eq!(got[0].done_count, 2);
        assert_eq!(watch_count.load(Ordering::SeqCst), 0);
        assert!(engine.drain_notify_signals().unwrap().is_empty());

        drop(watcher);
    }
}
