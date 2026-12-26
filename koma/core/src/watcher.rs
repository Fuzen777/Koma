//! Filesystem watcher with self-write suppression and debounced external change notifications.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::files::TASKS_DIR_NAME;
use crate::model::WatchEvent;
use crate::signals::{NotifySignal, is_signal_file, signals_dir};

pub const DEFAULT_SUPPRESSION_TTL: Duration = Duration::from_millis(500);
pub const DEFAULT_DEBOUNCE_WINDOW: Duration = Duration::from_millis(150);

/// Tracks recent internal file writes so Windows `notify` echoes do not trigger false external divergences.
#[derive(Debug)]
pub struct SelfWriteGuard {
    ttl: Duration,
    entries: Mutex<HashMap<String, Instant>>,
}

impl Default for SelfWriteGuard {
    fn default() -> Self {
        Self::new(DEFAULT_SUPPRESSION_TTL)
    }
}

impl SelfWriteGuard {
    pub fn new(ttl: Duration) -> Self {
        Self {
            ttl,
            entries: Mutex::new(HashMap::new()),
        }
    }

    /// Marks `path` as written internally right before modifying disk.
    pub fn record_write(&self, path: &Path) {
        let key = normalize_path_key(path);
        let expiry = Instant::now() + self.ttl;
        if let Ok(mut map) = self.entries.lock() {
            let now = Instant::now();
            map.retain(|_, exp| *exp > now);
            map.insert(key, expiry);
        }
    }

    /// Returns `true` if `path` was written internally within the suppression window.
    pub fn is_suppressed(&self, path: &Path) -> bool {
        let key = normalize_path_key(path);
        if let Ok(mut map) = self.entries.lock() {
            let now = Instant::now();
            map.retain(|_, exp| *exp > now);
            return map.get(&key).is_some_and(|exp| *exp > now);
        }
        false
    }
}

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

/// Debounced directory watcher keeping registered `.tasks/` workspaces synchronized with the UI.
pub struct WorkspaceWatcher {
    _watcher: Mutex<RecommendedWatcher>,
    watched_paths: Mutex<HashSet<PathBuf>>,
    tx: mpsc::Sender<WorkerMsg>,
    worker: Option<JoinHandle<()>>,
}

impl WorkspaceWatcher {
    /// Starts the background watcher and debounce worker bound to `engine`.
    pub fn start(engine: Arc<Engine>, callback: WatchCallback) -> KomaResult<Self> {
        Self::start_with_signals(engine, callback, None)
    }

    /// Starts the background watcher with an optional callback for `<data_dir>/signals/` alerts.
    pub fn start_with_signals(
        engine: Arc<Engine>,
        callback: WatchCallback,
        signal_callback: Option<SignalCallback>,
    ) -> KomaResult<Self> {
        let (tx, rx) = mpsc::channel::<WorkerMsg>();
        let tx_notify = tx.clone();

        let watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                let _ = tx_notify.send(WorkerMsg::FsEvent(event));
            }
        })
        .map_err(|err| KomaError::Io(std::io::Error::other(err.to_string())))?;

        let worker_engine = Arc::clone(&engine);
        let worker = thread::spawn(move || {
            run_debounce_loop(
                rx,
                &worker_engine,
                &callback,
                signal_callback.as_ref(),
                DEFAULT_DEBOUNCE_WINDOW,
            );
        });

        let instance = Self {
            _watcher: Mutex::new(watcher),
            watched_paths: Mutex::new(HashSet::new()),
            tx,
            worker: Some(worker),
        };
        instance.sync_watches(&engine)?;
        Ok(instance)
    }

    /// Registers directory `path` with the underlying `notify` watcher if not already watched.
    pub fn watch_path(&self, path: &Path, recursive: RecursiveMode) -> KomaResult<()> {
        if !path.exists() {
            return Ok(());
        }
        let canon = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let mut set = self
            .watched_paths
            .lock()
            .map_err(|_| KomaError::Conflict("Watcher state mutex poisoned".to_string()))?;
        if set.contains(&canon) {
            return Ok(());
        }
        let mut watcher = self
            ._watcher
            .lock()
            .map_err(|_| KomaError::Conflict("Watcher mutex poisoned".to_string()))?;
        watcher
            .watch(&canon, recursive)
            .map_err(|err| KomaError::Io(std::io::Error::other(err.to_string())))?;
        set.insert(canon);
        Ok(())
    }

    /// Ensures all registered projects' `.tasks/` folders and watched parent roots are watched.
    pub fn sync_watches(&self, engine: &Engine) -> KomaResult<()> {
        let projects = engine.db().list_projects()?;
        for proj in projects {
            let tasks_dir = Path::new(&proj.path).join(TASKS_DIR_NAME);
            if tasks_dir.is_dir() {
                self.watch_path(&tasks_dir, RecursiveMode::NonRecursive)?;
            } else if Path::new(&proj.path).is_dir() {
                self.watch_path(Path::new(&proj.path), RecursiveMode::NonRecursive)?;
            }
        }
        let settings = engine.db().load_settings()?;
        for root in settings.watched_roots {
            let root_path = PathBuf::from(root);
            if root_path.is_dir() {
                self.watch_path(&root_path, RecursiveMode::Recursive)?;
            }
        }
        if let Some(data_dir) = engine.data_dir() {
            let sig_dir = signals_dir(data_dir);
            let _ = fs::create_dir_all(&sig_dir);
            if sig_dir.is_dir() {
                self.watch_path(&sig_dir, RecursiveMode::NonRecursive)?;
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

fn run_debounce_loop(
    rx: mpsc::Receiver<WorkerMsg>,
    engine: &Engine,
    callback: &WatchCallback,
    signal_callback: Option<&SignalCallback>,
    debounce: Duration,
) {
    let mut dirty_paths: Vec<PathBuf> = Vec::new();
    let mut last_event_at: Option<Instant> = None;
    let mut signals_dirty = false;
    let mut last_signal_at: Option<Instant> = None;
    let sig_dir = engine.data_dir().map(signals_dir);

    loop {
        match rx.recv_timeout(Duration::from_millis(40)) {
            Ok(WorkerMsg::Stop) => break,
            Ok(WorkerMsg::FsEvent(event)) => {
                if matches!(event.kind, EventKind::Access(_)) {
                    continue;
                }
                let mut accepted = false;
                for path in event.paths {
                    if let Some(dir) = sig_dir.as_deref()
                        && is_signal_file(&path, dir)
                    {
                        signals_dirty = true;
                        last_signal_at = Some(Instant::now());
                        continue;
                    }
                    if is_relevant_path(&path) && !engine.self_writes().is_suppressed(&path) {
                        dirty_paths.push(path);
                        accepted = true;
                    }
                }
                if accepted {
                    last_event_at = Some(Instant::now());
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if signals_dirty
                    && let Some(ts) = last_signal_at
                    && ts.elapsed() >= Duration::from_millis(50)
                {
                    signals_dirty = false;
                    last_signal_at = None;
                    if let Some(cb) = signal_callback
                        && let Ok(signals) = engine.drain_notify_signals()
                    {
                        for signal in signals {
                            cb(signal);
                        }
                    }
                }
                if let Some(ts) = last_event_at
                    && ts.elapsed() >= debounce
                    && !dirty_paths.is_empty()
                {
                    let batch = std::mem::take(&mut dirty_paths);
                    last_event_at = None;
                    process_dirty_batch(batch, engine, callback);
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

fn is_relevant_path(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let in_tasks_dir = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .is_some_and(|parent| parent == TASKS_DIR_NAME);

    if in_tasks_dir {
        return !name.starts_with('.')
            && path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("json"));
    }

    name == TASKS_DIR_NAME || name.eq_ignore_ascii_case("project.json")
}

fn process_dirty_batch(batch: Vec<PathBuf>, engine: &Engine, callback: &WatchCallback) {
    let mut normalized_paths = Vec::with_capacity(batch.len());
    let mut maybe_new_project = false;

    for path in &batch {
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("project.json"))
        {
            maybe_new_project = true;
        }
        normalized_paths.push(normalize_path_key(path));
    }

    let mut projects_changed = false;
    if maybe_new_project && engine.scan_watched_roots_and_register().is_ok() {
        projects_changed = true;
    }

    let Ok(projects) = engine.db().list_projects() else {
        return;
    };

    let mut affected_projects: HashMap<String, HashSet<String>> = HashMap::new();
    for dirty in &normalized_paths {
        for proj in &projects {
            let proj_tasks_dir = normalize_path_key(&Path::new(&proj.path).join(TASKS_DIR_NAME));
            if dirty.starts_with(&proj_tasks_dir)
                || dirty == &normalize_path_key(Path::new(&proj.path))
            {
                let entry = affected_projects.entry(proj.uid.clone()).or_default();
                if let Some(stem) = Path::new(dirty).file_stem().and_then(|s| s.to_str())
                    && !stem.eq_ignore_ascii_case("project")
                {
                    entry.insert(stem.to_string());
                }
            }
        }
    }

    if affected_projects.is_empty() && projects_changed {
        callback(WatchEvent {
            project_uid: String::new(),
            task_ids: Vec::new(),
            has_divergence: false,
            projects_changed: true,
        });
        return;
    }

    for (project_uid, task_ids) in affected_projects {
        if let Ok(sync_status) = engine.scan_project_sync(&project_uid) {
            let mut ids: Vec<String> = task_ids.into_iter().collect();
            ids.sort();
            callback(WatchEvent {
                project_uid,
                task_ids: ids,
                has_divergence: !sync_status.divergences.is_empty(),
                projects_changed,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tempfile::TempDir;

    #[test]
    fn self_write_guard_suppresses_recent_writes_and_expires() {
        let guard = SelfWriteGuard::new(Duration::from_millis(80));
        let path = PathBuf::from(r"C:\Temp\Koma\.tasks\KOTO-001.json");
        assert!(!guard.is_suppressed(&path));

        guard.record_write(&path);
        assert!(guard.is_suppressed(&path));

        thread::sleep(Duration::from_millis(120));
        assert!(!guard.is_suppressed(&path));
    }

    #[test]
    fn workspace_watcher_ignores_self_writes_and_emits_on_external_edits() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("koma.db");
        let proj_dir = temp.path().join("Kotodama");
        let engine = Arc::new(Engine::open(&db_path).unwrap());
        let project = engine.init_project(&proj_dir, "Kotodama", "KOTO").unwrap();

        let event_count = Arc::new(AtomicUsize::new(0));
        let last_event = Arc::new(Mutex::new(None::<WatchEvent>));
        let count_ref = Arc::clone(&event_count);
        let last_ref = Arc::clone(&last_event);

        let watcher = WorkspaceWatcher::start(
            Arc::clone(&engine),
            Arc::new(move |ev| {
                count_ref.fetch_add(1, Ordering::SeqCst);
                if let Ok(mut guard) = last_ref.lock() {
                    *guard = Some(ev);
                }
            }),
        )
        .unwrap();

        // Give Windows ReadDirectoryChangesW a brief moment to settle.
        thread::sleep(Duration::from_millis(150));

        // Internal write through Engine must be suppressed by SelfWriteGuard.
        let created = engine
            .create_task(crate::model::CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "Internal task".to_string(),
                ..Default::default()
            })
            .unwrap();
        thread::sleep(Duration::from_millis(350));
        assert_eq!(event_count.load(Ordering::SeqCst), 0);

        //Wait past suppression TTL, then modify task JSON externally.
        thread::sleep(Duration::from_millis(300));
        let task_path = proj_dir
            .join(TASKS_DIR_NAME)
            .join(format!("{}.json", created.task.id));
        let mut modified = created.task.clone();
        modified.title = "Edited externally".to_string();
        let json = crate::files::canonical_task_json(&modified).unwrap();
        fs::write(&task_path, json).unwrap();

        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if event_count.load(Ordering::SeqCst) > 0 {
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }

        assert!(
            event_count.load(Ordering::SeqCst) > 0,
            "expected external edit to emit a WatchEvent"
        );
        let captured = last_event.lock().unwrap().clone().unwrap();
        assert_eq!(captured.project_uid, project.uid);
        assert!(captured.has_divergence);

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

        thread::sleep(Duration::from_millis(150));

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
