//! Ephemeral inter-process signal files (`<data_dir>/signals/`) used by `koma_notify` and
//! `koma notify` to deliver work-cycle completion alerts without modifying `.tasks/`.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::KomaResult;

pub const SIGNALS_DIR_NAME: &str = "signals";

/// Semantic category for an agent notification signal.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum NotifyKind {
    #[default]
    WorkComplete,
}

/// Reason an autonomous work cycle ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum WorkStopReason {
    QueueEmpty,
    LimitReached,
    Stopped,
    Blocked,
}

/// Ephemeral JSON payload written to `<data_dir>/signals/` and consumed by the desktop shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NotifySignal {
    pub id: String,
    #[serde(default)]
    pub kind: NotifyKind,
    pub project_uid: String,
    pub project_name: String,
    pub project_prefix: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subproject_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subproject_name: Option<String>,
    #[serde(default)]
    pub done_count: u32,
    #[serde(default)]
    pub review_count: u32,
    #[serde(default)]
    pub deferred_count: u32,
    #[serde(default)]
    pub remaining_count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub stop_reason: Option<WorkStopReason>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub summary: Option<String>,
    pub created_at: String,
}

/// Caller input passed to `Engine::emit_notify_signal`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NotifyInput {
    pub kind: NotifyKind,
    pub subproject: Option<String>,
    pub done_count: u32,
    pub review_count: u32,
    pub deferred_count: u32,
    pub remaining_count: u32,
    pub stop_reason: Option<WorkStopReason>,
    pub summary: Option<String>,
}

/// Visual tone for a count chip derived from a [`NotifySignal`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignalChipTone {
    Neutral,
    Info,
    Success,
    Warning,
}

/// Label/value summary chip derived from a [`NotifySignal`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignalCountChip {
    pub label: &'static str,
    pub value: String,
    pub tone: SignalChipTone,
}

/// Returns `<data_dir>/signals`.
pub fn signals_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(SIGNALS_DIR_NAME)
}

/// Atomically writes `signal` as `<epoch_ms>-<id>.json` inside `<data_dir>/signals/`.
pub fn write_signal(data_dir: &Path, signal: &NotifySignal) -> KomaResult<PathBuf> {
    let dir = signals_dir(data_dir);
    fs::create_dir_all(&dir)?;
    let epoch_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let final_path = dir.join(format!("{epoch_ms:013}-{}.json", signal.id));
    let tmp_path = dir.join(format!(".signal-{}.tmp", signal.id));
    let json = serde_json::to_vec_pretty(signal)?;
    fs::write(&tmp_path, json)?;
    if let Err(err) = fs::rename(&tmp_path, &final_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.into());
    }
    Ok(final_path)
}

/// Reads and removes all queued non-dot `*.json` signal files sorted oldest-first by filename.
/// Unreadable or corrupt signal files are removed so they cannot jam future drains.
pub fn drain_signals(data_dir: &Path) -> KomaResult<Vec<NotifySignal>> {
    let dir = signals_dir(data_dir);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut entries: Vec<PathBuf> = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let Ok(entry) = entry else {
            continue;
        };
        let path = entry.path();
        if is_signal_file(&path, &dir) {
            entries.push(path);
        }
    }
    entries.sort();

    let mut signals = Vec::with_capacity(entries.len());
    for path in entries {
        let parsed = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<NotifySignal>(&raw).ok());
        let _ = fs::remove_file(&path);
        if let Some(signal) = parsed {
            signals.push(signal);
        }
    }
    Ok(signals)
}

/// Returns true when `path` is a non-dot `*.json` file directly inside `dir`.
pub fn is_signal_file(path: &Path, dir: &Path) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    let same_dir =
        crate::watcher::normalize_path_key(parent) == crate::watcher::normalize_path_key(dir);
    if !same_dir {
        return false;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    !name.starts_with('.')
        && path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
}

/// Returns true when the signal should render in the warning/attention tone.
pub fn signal_is_attention(signal: &NotifySignal) -> bool {
    signal.deferred_count > 0 || signal.stop_reason == Some(WorkStopReason::Blocked)
}

/// Short status pill label for the milestone notification card.
pub fn signal_status_badge(signal: &NotifySignal) -> &'static str {
    if signal_is_attention(signal) {
        "Needs Attention"
    } else if signal.stop_reason == Some(WorkStopReason::LimitReached) {
        "Limit Reached"
    } else if signal.stop_reason == Some(WorkStopReason::Stopped) {
        "Cycle Stopped"
    } else {
        "Cycle Done"
    }
}

/// Notification title naming the target project (and optional subproject).
pub fn signal_title(signal: &NotifySignal) -> String {
    match signal.subproject_name.as_deref() {
        Some(sub) if !sub.trim().is_empty() => format!("{} / {}", signal.project_name, sub.trim()),
        _ => signal.project_name.clone(),
    }
}

/// One-line notification summary body, falling back to a clean generated description.
pub fn signal_message(signal: &NotifySignal) -> String {
    if let Some(summary) = signal.summary.as_deref().map(str::trim)
        && !summary.is_empty()
    {
        return summary.to_string();
    }
    if signal_is_attention(signal) {
        return "Work cycle finished with items waiting for input.".to_string();
    }
    match signal.stop_reason {
        Some(WorkStopReason::LimitReached) => "Work cycle reached the requested limit.".to_string(),
        Some(WorkStopReason::Stopped) => "Work cycle stopped cleanly.".to_string(),
        _ => "Work cycle finished.".to_string(),
    }
}

/// Navigation target `(id, label)` routing clicks to the project (or subproject) board.
pub fn signal_target(signal: &NotifySignal) -> (String, String) {
    let target_id = match signal.subproject_id.as_deref() {
        Some(sub_id) if !sub_id.trim().is_empty() => {
            format!("project:{}/{}", signal.project_uid, sub_id.trim())
        }
        _ => format!("project:{}", signal.project_uid),
    };
    (target_id, signal_title(signal))
}

/// Inline `tabular-nums` summary chips (`Done`, `Review`, `Deferred`, `Left`).
pub fn signal_count_chips(signal: &NotifySignal) -> Vec<SignalCountChip> {
    vec![
        SignalCountChip {
            label: "Done",
            value: signal.done_count.to_string(),
            tone: if signal.done_count > 0 {
                SignalChipTone::Success
            } else {
                SignalChipTone::Neutral
            },
        },
        SignalCountChip {
            label: "Review",
            value: signal.review_count.to_string(),
            tone: if signal.review_count > 0 {
                SignalChipTone::Info
            } else {
                SignalChipTone::Neutral
            },
        },
        SignalCountChip {
            label: "Deferred",
            value: signal.deferred_count.to_string(),
            tone: if signal.deferred_count > 0 {
                SignalChipTone::Warning
            } else {
                SignalChipTone::Neutral
            },
        },
        SignalCountChip {
            label: "Left",
            value: signal.remaining_count.to_string(),
            tone: SignalChipTone::Neutral,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn sample_signal(
        id: &str,
        deferred_count: u32,
        stop_reason: Option<WorkStopReason>,
    ) -> NotifySignal {
        NotifySignal {
            id: id.to_string(),
            kind: NotifyKind::WorkComplete,
            project_uid: "proj-1".to_string(),
            project_name: "Koma".to_string(),
            project_prefix: "KOMA".to_string(),
            subproject_id: Some("sidebar".to_string()),
            subproject_name: Some("Sidebar".to_string()),
            done_count: 2,
            review_count: 1,
            deferred_count,
            remaining_count: 3,
            stop_reason,
            summary: Some("Wrapped up ready queue.".to_string()),
            created_at: "2026-12-26T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn writes_and_drains_signals_atomically_skipping_dot_and_corrupt_files() {
        let temp = TempDir::new().expect("tempdir");
        let dir = signals_dir(temp.path());
        fs::create_dir_all(&dir).expect("mkdir signals");

        // Dot temp file must remain untouched; corrupt json must be removed without failing drain.
        let dot_tmp = dir.join(".signal-in-flight.tmp");
        let corrupt = dir.join("0000000000001-bad.json");
        fs::write(&dot_tmp, "partial").expect("write dot tmp");
        fs::write(&corrupt, "{not json").expect("write corrupt");

        let first = sample_signal("aaa", 0, Some(WorkStopReason::QueueEmpty));
        write_signal(temp.path(), &first).expect("write first");
        std::thread::sleep(std::time::Duration::from_millis(2));
        let second = sample_signal("bbb", 1, Some(WorkStopReason::Blocked));
        write_signal(temp.path(), &second).expect("write second");

        let drained = drain_signals(temp.path()).expect("drain");
        assert_eq!(drained.len(), 2);
        assert_eq!(drained[0].id, "aaa");
        assert_eq!(drained[1].id, "bbb");
        assert!(dot_tmp.exists());
        assert!(!corrupt.exists());
        assert!(drain_signals(temp.path()).expect("second drain").is_empty());
    }

    #[test]
    fn formats_attention_badges_targets_and_chips() {
        let clean = sample_signal("1", 0, Some(WorkStopReason::QueueEmpty));
        assert!(!signal_is_attention(&clean));
        assert_eq!(signal_status_badge(&clean), "Cycle Done");
        assert_eq!(signal_title(&clean), "Koma / Sidebar");
        assert_eq!(
            signal_target(&clean),
            (
                "project:proj-1/sidebar".to_string(),
                "Koma / Sidebar".to_string()
            )
        );

        let limit = sample_signal("2", 0, Some(WorkStopReason::LimitReached));
        assert_eq!(signal_status_badge(&limit), "Limit Reached");

        let stopped = sample_signal("3", 0, Some(WorkStopReason::Stopped));
        assert_eq!(signal_status_badge(&stopped), "Cycle Stopped");

        let attention = sample_signal("4", 1, Some(WorkStopReason::QueueEmpty));
        assert!(signal_is_attention(&attention));
        assert_eq!(signal_status_badge(&attention), "Needs Attention");

        let chips = signal_count_chips(&attention);
        assert_eq!(chips.len(), 4);
        assert_eq!(chips[0].label, "Done");
        assert_eq!(chips[0].tone, SignalChipTone::Success);
        assert_eq!(chips[1].label, "Review");
        assert_eq!(chips[1].tone, SignalChipTone::Info);
        assert_eq!(chips[2].label, "Deferred");
        assert_eq!(chips[2].tone, SignalChipTone::Warning);
        assert_eq!(chips[3].label, "Left");
        assert_eq!(chips[3].tone, SignalChipTone::Neutral);
    }
}
