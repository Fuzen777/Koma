//! Bundled agent skill management (`koma-grill`): inspects, installs, updates, backs up,
//! and restores Koma's bundled `SKILL.md` across standard user skill directories without symlinks.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{KomaError, KomaResult};

pub const KOMA_GRILL_SKILL_ID: &str = "koma-grill";
pub const KOMA_GRILL_SKILL_MD: &str = include_str!("../skills/koma-grill/SKILL.md");

/// User-level skill installation targets managed by Koma.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SkillTargetId {
    /// Shared cross-agent skills directory (`~/.agents/skills/koma-grill/SKILL.md`).
    Agents,
    /// Claude Code user skills directory (`~/.claude/skills/koma-grill/SKILL.md`).
    Claude,
    /// Cursor user skills directory (`~/.cursor/skills/koma-grill/SKILL.md`).
    Cursor,
}

impl SkillTargetId {
    pub const ALL: [SkillTargetId; 3] = [
        SkillTargetId::Agents,
        SkillTargetId::Claude,
        SkillTargetId::Cursor,
    ];

    pub fn key(self) -> &'static str {
        match self {
            SkillTargetId::Agents => "agents",
            SkillTargetId::Claude => "claude",
            SkillTargetId::Cursor => "cursor",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            SkillTargetId::Agents => "Shared Agents",
            SkillTargetId::Claude => "Claude Code",
            SkillTargetId::Cursor => "Cursor",
        }
    }

    fn config_dir_name(self) -> &'static str {
        match self {
            SkillTargetId::Agents => ".agents",
            SkillTargetId::Claude => ".claude",
            SkillTargetId::Cursor => ".cursor",
        }
    }
}

/// Installation state of the bundled skill in one target directory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SkillInstallState {
    NotInstalled,
    UpToDate,
    Outdated,
}

/// Status of the bundled `koma-grill` skill for one target directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SkillTargetStatus {
    pub target: SkillTargetId,
    pub label: String,
    pub path: String,
    /// Whether the target client's root config directory exists on this PC.
    pub detected: bool,
    pub state: SkillInstallState,
    /// Current file contents when installed and differing from the bundled skill.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub current_content: Option<String>,
    /// Koma's backup copy from before the last overwrite, when present.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub backup_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub error: Option<String>,
}

/// Snapshot of Koma's bundled `koma-grill` skill across all supported user directories.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BundledSkillOverview {
    pub skill_id: String,
    pub bundled_content: String,
    pub targets: Vec<SkillTargetStatus>,
}

fn normalize_lf(text: &str) -> String {
    text.replace("\r\n", "\n")
}

fn detect_line_ending(text: &str) -> &'static str {
    if text.contains("\r\n") { "\r\n" } else { "\n" }
}

fn apply_line_ending(text: &str, ending: &str) -> String {
    let lf = normalize_lf(text);
    if ending == "\r\n" {
        lf.replace('\n', "\r\n")
    } else {
        lf
    }
}

fn target_skill_path(home_dir: &Path, target: SkillTargetId) -> PathBuf {
    home_dir
        .join(target.config_dir_name())
        .join("skills")
        .join(KOMA_GRILL_SKILL_ID)
        .join("SKILL.md")
}

fn target_backup_path(backup_root: &Path, target: SkillTargetId) -> PathBuf {
    backup_root.join(format!("{KOMA_GRILL_SKILL_ID}-{}.md", target.key()))
}

fn existing_backup_path(backup_root: Option<&Path>, target: SkillTargetId) -> Option<PathBuf> {
    backup_root
        .map(|root| target_backup_path(root, target))
        .filter(|path| path.is_file())
}

fn inspect_target(
    home_dir: &Path,
    backup_root: Option<&Path>,
    target: SkillTargetId,
) -> SkillTargetStatus {
    let config_root = home_dir.join(target.config_dir_name());
    let path = target_skill_path(home_dir, target);
    let detected = config_root.is_dir();
    let backup_path =
        existing_backup_path(backup_root, target).map(|p| p.to_string_lossy().to_string());

    let mut status = SkillTargetStatus {
        target,
        label: target.label().to_string(),
        path: path.to_string_lossy().to_string(),
        detected,
        state: SkillInstallState::NotInstalled,
        current_content: None,
        backup_path,
        error: None,
    };

    if !path.is_file() {
        return status;
    }

    match fs::read_to_string(&path) {
        Ok(existing) => {
            if normalize_lf(&existing) == normalize_lf(KOMA_GRILL_SKILL_MD) {
                status.state = SkillInstallState::UpToDate;
            } else {
                status.state = SkillInstallState::Outdated;
                status.current_content = Some(existing);
            }
        }
        Err(error) => {
            status.error = Some(error.to_string());
        }
    }
    status
}

/// Inspects the bundled `koma-grill` skill across all managed user skill directories.
pub fn inspect_bundled_skill(home_dir: &Path, backup_root: Option<&Path>) -> BundledSkillOverview {
    BundledSkillOverview {
        skill_id: KOMA_GRILL_SKILL_ID.to_string(),
        bundled_content: KOMA_GRILL_SKILL_MD.to_string(),
        targets: SkillTargetId::ALL
            .into_iter()
            .map(|target| inspect_target(home_dir, backup_root, target))
            .collect(),
    }
}

fn write_file_atomically(path: &Path, content: &str) -> KomaResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp_name = format!(
        ".{}.tmp-{}",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("skill"),
        uuid::Uuid::new_v4()
    );
    let tmp_path = path
        .parent()
        .map(|parent| parent.join(&tmp_name))
        .unwrap_or_else(|| PathBuf::from(&tmp_name));
    fs::write(&tmp_path, content)?;
    if let Err(error) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(error.into());
    }
    Ok(())
}

/// Installs or updates the bundled `koma-grill` skill for one target directory.
/// When overwriting an existing differing file, backs it up first and preserves its line endings.
pub fn install_bundled_skill(
    home_dir: &Path,
    backup_root: Option<&Path>,
    target: SkillTargetId,
) -> KomaResult<SkillTargetStatus> {
    let path = target_skill_path(home_dir, target);
    let existing = if path.is_file() {
        Some(fs::read_to_string(&path)?)
    } else {
        None
    };

    if let Some(current) = existing.as_deref() {
        if normalize_lf(current) == normalize_lf(KOMA_GRILL_SKILL_MD) {
            return Ok(inspect_target(home_dir, backup_root, target));
        }
        if let Some(root) = backup_root {
            let backup_file = target_backup_path(root, target);
            write_file_atomically(&backup_file, current)?;
        }
    }

    let line_ending = existing.as_deref().map(detect_line_ending).unwrap_or("\n");
    let to_write = apply_line_ending(KOMA_GRILL_SKILL_MD, line_ending);
    write_file_atomically(&path, &to_write)?;
    Ok(inspect_target(home_dir, backup_root, target))
}

/// Updates every already-installed target whose `SKILL.md` differs from the bundled version.
/// Never auto-installs into targets where the skill is not currently installed.
pub fn update_outdated_skills(home_dir: &Path, backup_root: Option<&Path>) -> BundledSkillOverview {
    let current = inspect_bundled_skill(home_dir, backup_root);
    let mut updated_targets = Vec::with_capacity(current.targets.len());
    for mut status in current.targets {
        if status.state == SkillInstallState::Outdated {
            match install_bundled_skill(home_dir, backup_root, status.target) {
                Ok(refreshed) => status = refreshed,
                Err(error) => status.error = Some(error.to_string()),
            }
        }
        updated_targets.push(status);
    }
    BundledSkillOverview {
        skill_id: KOMA_GRILL_SKILL_ID.to_string(),
        bundled_content: KOMA_GRILL_SKILL_MD.to_string(),
        targets: updated_targets,
    }
}

/// Returns the backup file path for a target if Koma has saved one.
pub fn skill_backup_file(backup_root: Option<&Path>, target: SkillTargetId) -> KomaResult<PathBuf> {
    existing_backup_path(backup_root, target).ok_or_else(|| {
        KomaError::NotFound(format!("No backup for {} skill target yet", target.label()))
    })
}

/// Restores a target's `SKILL.md` from Koma's saved backup.
pub fn restore_skill_backup(
    home_dir: &Path,
    backup_root: Option<&Path>,
    target: SkillTargetId,
) -> KomaResult<SkillTargetStatus> {
    let backup = skill_backup_file(backup_root, target)?;
    let contents = fs::read_to_string(&backup)?;
    let path = target_skill_path(home_dir, target);
    write_file_atomically(&path, &contents)?;
    Ok(inspect_target(home_dir, backup_root, target))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn detects_not_installed_up_to_date_crlf_and_outdated_targets() {
        let home = TempDir::new().expect("temp home");
        let backups = TempDir::new().expect("temp backups");
        fs::create_dir_all(home.path().join(".claude")).expect("claude dir");

        let initial = inspect_bundled_skill(home.path(), Some(backups.path()));
        let agents = &initial.targets[0];
        let claude = &initial.targets[1];
        let cursor = &initial.targets[2];
        assert_eq!(agents.target, SkillTargetId::Agents);
        assert_eq!(agents.state, SkillInstallState::NotInstalled);
        assert!(!agents.detected);
        assert_eq!(claude.target, SkillTargetId::Claude);
        assert!(claude.detected);
        assert_eq!(claude.state, SkillInstallState::NotInstalled);
        assert_eq!(cursor.target, SkillTargetId::Cursor);
        assert!(!cursor.detected);

        // CRLF copy with identical content must report UpToDate.
        let agents_path = target_skill_path(home.path(), SkillTargetId::Agents);
        fs::create_dir_all(agents_path.parent().unwrap()).expect("agents skill dir");
        let crlf_content = KOMA_GRILL_SKILL_MD.replace('\n', "\r\n");
        fs::write(&agents_path, &crlf_content).expect("write crlf skill");

        let after_crlf = inspect_bundled_skill(home.path(), Some(backups.path()));
        assert_eq!(after_crlf.targets[0].state, SkillInstallState::UpToDate);
    }

    #[test]
    fn updates_outdated_with_backup_crlf_preservation_and_skips_not_installed() {
        let home = TempDir::new().expect("temp home");
        let backups = TempDir::new().expect("temp backups");

        let agents_path = target_skill_path(home.path(), SkillTargetId::Agents);
        fs::create_dir_all(agents_path.parent().unwrap()).expect("agents skill dir");
        let old_crlf = "# Old Skill\r\nCustom line.\r\n";
        fs::write(&agents_path, old_crlf).expect("write outdated skill");

        let updated = update_outdated_skills(home.path(), Some(backups.path()));
        assert_eq!(updated.targets[0].state, SkillInstallState::UpToDate);
        assert!(updated.targets[0].backup_path.is_some());
        // Never auto-installs missing targets.
        assert_eq!(updated.targets[1].state, SkillInstallState::NotInstalled);
        assert_eq!(updated.targets[2].state, SkillInstallState::NotInstalled);

        let written = fs::read_to_string(&agents_path).expect("read updated skill");
        assert!(written.contains("\r\n"));
        assert_eq!(normalize_lf(&written), normalize_lf(KOMA_GRILL_SKILL_MD));

        let restored =
            restore_skill_backup(home.path(), Some(backups.path()), SkillTargetId::Agents)
                .expect("restore backup");
        assert_eq!(restored.state, SkillInstallState::Outdated);
        assert_eq!(fs::read_to_string(&agents_path).unwrap(), old_crlf);
    }
}
