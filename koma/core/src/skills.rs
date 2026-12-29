//! Bundled agent skill suite management (`koma-grill`, `koma-work`, `koma-cycle`): inspects,
//! installs, updates, backs up, and restores Koma's bundled `SKILL.md` files across standard
//! user skill directories without symlinks.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{KomaError, KomaResult};

pub const KOMA_GRILL_SKILL_ID: &str = "koma-grill";
pub const KOMA_GRILL_SKILL_MD: &str = include_str!("../skills/koma-grill/SKILL.md");

pub const KOMA_WORK_SKILL_ID: &str = "koma-work";
pub const KOMA_WORK_SKILL_MD: &str = include_str!("../skills/koma-work/SKILL.md");

pub const KOMA_CYCLE_SKILL_ID: &str = "koma-cycle";
pub const KOMA_CYCLE_SKILL_MD: &str = include_str!("../skills/koma-cycle/SKILL.md");

/// Bundled agent skills shipped with Koma.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum BundledSkillId {
    KomaGrill,
    KomaWork,
    KomaCycle,
}

impl BundledSkillId {
    pub const ALL: [BundledSkillId; 3] = [
        BundledSkillId::KomaGrill,
        BundledSkillId::KomaWork,
        BundledSkillId::KomaCycle,
    ];

    pub fn id(self) -> &'static str {
        match self {
            BundledSkillId::KomaGrill => KOMA_GRILL_SKILL_ID,
            BundledSkillId::KomaWork => KOMA_WORK_SKILL_ID,
            BundledSkillId::KomaCycle => KOMA_CYCLE_SKILL_ID,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            BundledSkillId::KomaGrill => "/koma-grill",
            BundledSkillId::KomaWork => "/koma-work",
            BundledSkillId::KomaCycle => "/koma-cycle",
        }
    }

    pub fn summary(self) -> &'static str {
        match self {
            BundledSkillId::KomaGrill => "Refine unready backlog tasks until they are agent-ready.",
            BundledSkillId::KomaWork => {
                "Implement agent-ready tasks autonomously with checks and commits."
            }
            BundledSkillId::KomaCycle => {
                "Chain /koma-grill into /koma-work with one confirmation gate."
            }
        }
    }

    pub fn bundled_content(self) -> &'static str {
        match self {
            BundledSkillId::KomaGrill => KOMA_GRILL_SKILL_MD,
            BundledSkillId::KomaWork => KOMA_WORK_SKILL_MD,
            BundledSkillId::KomaCycle => KOMA_CYCLE_SKILL_MD,
        }
    }
}

/// The user's own instructions for each skill (`AppSettings.skill_addenda`), by skill ID.
pub type SkillAddenda = BTreeMap<String, String>;

const ADDENDUM_INTRO: &str = "## Personal Addendum\n\nThe user wrote these instructions in Koma's settings. Where they differ from the rest of this skill, follow these.";

/// What a skill's installed `SKILL.md` should hold: the bundled text, then the user's addendum.
pub fn skill_content(skill_id: BundledSkillId, addenda: &SkillAddenda) -> String {
    let bundled = skill_id.bundled_content();
    match addenda.get(skill_id.id()).map(|text| text.trim()) {
        Some(addendum) if !addendum.is_empty() => {
            format!("{}\n\n{ADDENDUM_INTRO}\n\n{addendum}\n", bundled.trim_end())
        }
        _ => bundled.to_string(),
    }
}

/// Trims the addenda and drops empty ones and those of unknown skills.
pub fn normalize_addenda(addenda: &SkillAddenda) -> SkillAddenda {
    BundledSkillId::ALL
        .into_iter()
        .filter_map(|skill_id| {
            let text = addenda.get(skill_id.id())?.trim();
            (!text.is_empty()).then(|| (skill_id.id().to_string(), text.to_string()))
        })
        .collect()
}

/// Metadata and full Markdown for one bundled skill.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BundledSkillInfo {
    pub id: BundledSkillId,
    pub label: String,
    pub summary: String,
    /// The text Koma installs, the user's addendum included.
    pub bundled_content: String,
}

/// User-level skill installation targets managed by Koma.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SkillTargetId {
    /// Shared cross-agent skills directory (`~/.agents/skills/<skill>/SKILL.md`).
    Agents,
    /// Claude Code user skills directory (`~/.claude/skills/<skill>/SKILL.md`).
    Claude,
    /// Cursor user skills directory (`~/.cursor/skills/<skill>/SKILL.md`).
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

/// Installation state of a bundled skill in one target directory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SkillInstallState {
    NotInstalled,
    UpToDate,
    Outdated,
}

/// Status of one bundled skill inside one target directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SkillInstallEntry {
    pub skill_id: BundledSkillId,
    pub path: String,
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

/// Aggregate and per-skill status of Koma's bundled skill suite for one target directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SkillTargetStatus {
    pub target: SkillTargetId,
    pub label: String,
    pub skills_dir: String,
    /// Whether the target client's root config directory exists on this PC.
    pub detected: bool,
    pub installed_count: u32,
    pub up_to_date_count: u32,
    pub outdated_count: u32,
    pub total_count: u32,
    pub skills: Vec<SkillInstallEntry>,
}

/// Snapshot of Koma's bundled agent skills across all supported user directories.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BundledSkillOverview {
    pub skills: Vec<BundledSkillInfo>,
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

fn selected_skills(skill_filter: Option<BundledSkillId>) -> Vec<BundledSkillId> {
    match skill_filter {
        Some(skill) => vec![skill],
        None => BundledSkillId::ALL.to_vec(),
    }
}

fn skill_info(skill_id: BundledSkillId, addenda: &SkillAddenda) -> BundledSkillInfo {
    BundledSkillInfo {
        id: skill_id,
        label: skill_id.label().to_string(),
        summary: skill_id.summary().to_string(),
        bundled_content: skill_content(skill_id, addenda),
    }
}

fn target_skills_dir(home_dir: &Path, target: SkillTargetId) -> PathBuf {
    home_dir.join(target.config_dir_name()).join("skills")
}

fn target_skill_path(home_dir: &Path, target: SkillTargetId, skill_id: BundledSkillId) -> PathBuf {
    target_skills_dir(home_dir, target)
        .join(skill_id.id())
        .join("SKILL.md")
}

fn target_backup_path(
    backup_root: &Path,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> PathBuf {
    backup_root.join(format!("{}-{}.md", skill_id.id(), target.key()))
}

fn existing_backup_path(
    backup_root: Option<&Path>,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> Option<PathBuf> {
    backup_root
        .map(|root| target_backup_path(root, target, skill_id))
        .filter(|path| path.is_file())
}

fn inspect_skill_entry(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> SkillInstallEntry {
    let path = target_skill_path(home_dir, target, skill_id);
    let backup_path = existing_backup_path(backup_root, target, skill_id)
        .map(|p| p.to_string_lossy().to_string());

    let mut entry = SkillInstallEntry {
        skill_id,
        path: path.to_string_lossy().to_string(),
        state: SkillInstallState::NotInstalled,
        current_content: None,
        backup_path,
        error: None,
    };

    if !path.is_file() {
        return entry;
    }

    match fs::read_to_string(&path) {
        Ok(existing) => {
            if normalize_lf(&existing) == normalize_lf(&skill_content(skill_id, addenda)) {
                entry.state = SkillInstallState::UpToDate;
            } else {
                entry.state = SkillInstallState::Outdated;
                entry.current_content = Some(existing);
            }
        }
        Err(error) => {
            entry.error = Some(error.to_string());
        }
    }
    entry
}

fn build_target_status(
    home_dir: &Path,
    target: SkillTargetId,
    skills: Vec<SkillInstallEntry>,
) -> SkillTargetStatus {
    let config_root = home_dir.join(target.config_dir_name());
    let skills_dir = target_skills_dir(home_dir, target);
    let detected = config_root.is_dir();

    let total_count = skills.len() as u32;
    let up_to_date_count = skills
        .iter()
        .filter(|entry| entry.state == SkillInstallState::UpToDate)
        .count() as u32;
    let outdated_count = skills
        .iter()
        .filter(|entry| entry.state == SkillInstallState::Outdated)
        .count() as u32;
    let installed_count = up_to_date_count + outdated_count;

    SkillTargetStatus {
        target,
        label: target.label().to_string(),
        skills_dir: skills_dir.to_string_lossy().to_string(),
        detected,
        installed_count,
        up_to_date_count,
        outdated_count,
        total_count,
        skills,
    }
}

fn inspect_target(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    target: SkillTargetId,
    skill_ids: &[BundledSkillId],
) -> SkillTargetStatus {
    let entries = skill_ids
        .iter()
        .map(|&skill_id| inspect_skill_entry(home_dir, backup_root, addenda, target, skill_id))
        .collect();
    build_target_status(home_dir, target, entries)
}

/// Inspects Koma's bundled skills (or one filtered skill) across all managed user skill directories.
pub fn inspect_bundled_skills(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    skill_filter: Option<BundledSkillId>,
) -> BundledSkillOverview {
    let skill_ids = selected_skills(skill_filter);
    BundledSkillOverview {
        skills: skill_ids
            .iter()
            .map(|&id| skill_info(id, addenda))
            .collect(),
        targets: SkillTargetId::ALL
            .into_iter()
            .map(|target| inspect_target(home_dir, backup_root, addenda, target, &skill_ids))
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

fn install_single_skill(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> KomaResult<()> {
    let path = target_skill_path(home_dir, target, skill_id);
    let existing = if path.is_file() {
        Some(fs::read_to_string(&path)?)
    } else {
        None
    };

    let bundled = skill_content(skill_id, addenda);
    if let Some(current) = existing.as_deref() {
        if normalize_lf(current) == normalize_lf(&bundled) {
            return Ok(());
        }
        if let Some(root) = backup_root {
            let backup_file = target_backup_path(root, target, skill_id);
            write_file_atomically(&backup_file, current)?;
        }
    }

    let line_ending = existing.as_deref().map(detect_line_ending).unwrap_or("\n");
    let to_write = apply_line_ending(&bundled, line_ending);
    write_file_atomically(&path, &to_write)?;
    Ok(())
}

/// Installs or updates one bundled skill (`Some(id)`) or the entire suite (`None`) for a target.
/// When overwriting an existing differing file, backs it up first and preserves its line endings.
/// Returns the refreshed status for all bundled skills in that target directory.
pub fn install_bundled_skill(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    target: SkillTargetId,
    skill_id: Option<BundledSkillId>,
) -> KomaResult<SkillTargetStatus> {
    for id in selected_skills(skill_id) {
        install_single_skill(home_dir, backup_root, addenda, target, id)?;
    }
    Ok(inspect_target(
        home_dir,
        backup_root,
        addenda,
        target,
        &BundledSkillId::ALL,
    ))
}

/// Updates every already-installed `(skill, target)` whose `SKILL.md` differs from the bundled version.
/// Never auto-installs missing skills or unused target directories.
pub fn update_outdated_skills(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    skill_filter: Option<BundledSkillId>,
) -> BundledSkillOverview {
    let skill_ids = selected_skills(skill_filter);
    let current = inspect_bundled_skills(home_dir, backup_root, addenda, skill_filter);
    let mut updated_targets = Vec::with_capacity(current.targets.len());

    for target_status in current.targets {
        let mut updated_entries = Vec::with_capacity(target_status.skills.len());
        for mut entry in target_status.skills {
            if entry.state == SkillInstallState::Outdated {
                match install_single_skill(
                    home_dir,
                    backup_root,
                    addenda,
                    target_status.target,
                    entry.skill_id,
                ) {
                    Ok(()) => {
                        entry = inspect_skill_entry(
                            home_dir,
                            backup_root,
                            addenda,
                            target_status.target,
                            entry.skill_id,
                        );
                    }
                    Err(error) => entry.error = Some(error.to_string()),
                }
            }
            updated_entries.push(entry);
        }
        updated_targets.push(build_target_status(
            home_dir,
            target_status.target,
            updated_entries,
        ));
    }

    BundledSkillOverview {
        skills: skill_ids
            .iter()
            .map(|&id| skill_info(id, addenda))
            .collect(),
        targets: updated_targets,
    }
}

/// Returns the backup file path for one `(skill, target)` if Koma has saved one.
pub fn skill_backup_file(
    backup_root: Option<&Path>,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> KomaResult<PathBuf> {
    existing_backup_path(backup_root, target, skill_id).ok_or_else(|| {
        KomaError::NotFound(format!(
            "No backup for {} in {} skill target yet",
            skill_id.id(),
            target.label()
        ))
    })
}

/// Restores one `(skill, target)` `SKILL.md` from Koma's saved backup.
pub fn restore_skill_backup(
    home_dir: &Path,
    backup_root: Option<&Path>,
    addenda: &SkillAddenda,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> KomaResult<SkillTargetStatus> {
    let backup = skill_backup_file(backup_root, target, skill_id)?;
    let contents = fs::read_to_string(&backup)?;
    let path = target_skill_path(home_dir, target, skill_id);
    write_file_atomically(&path, &contents)?;
    Ok(inspect_target(
        home_dir,
        backup_root,
        addenda,
        target,
        &BundledSkillId::ALL,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn entry_for(status: &SkillTargetStatus, skill_id: BundledSkillId) -> &SkillInstallEntry {
        status
            .skills
            .iter()
            .find(|entry| entry.skill_id == skill_id)
            .expect("skill entry present")
    }

    #[test]
    fn detects_all_bundled_skills_and_crlf_equivalence() {
        let home = TempDir::new().expect("temp home");
        let backups = TempDir::new().expect("temp backups");
        fs::create_dir_all(home.path().join(".claude")).expect("claude dir");

        let initial = inspect_bundled_skills(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            None,
        );
        assert_eq!(initial.skills.len(), 3);
        assert_eq!(
            initial.skills.iter().map(|s| s.id).collect::<Vec<_>>(),
            vec![
                BundledSkillId::KomaGrill,
                BundledSkillId::KomaWork,
                BundledSkillId::KomaCycle,
            ]
        );
        let agents = &initial.targets[0];
        let claude = &initial.targets[1];
        let cursor = &initial.targets[2];
        assert_eq!(agents.total_count, 3);
        assert_eq!(agents.installed_count, 0);
        assert!(!agents.detected);
        assert!(claude.detected);
        assert_eq!(claude.installed_count, 0);
        assert!(!cursor.detected);

        // CRLF copy of koma-work with identical content must report UpToDate.
        let work_path =
            target_skill_path(home.path(), SkillTargetId::Agents, BundledSkillId::KomaWork);
        fs::create_dir_all(work_path.parent().unwrap()).expect("agents work dir");
        let crlf_content = apply_line_ending(KOMA_WORK_SKILL_MD, "\r\n");
        assert!(!crlf_content.contains("\r\r\n"));
        fs::write(&work_path, &crlf_content).expect("write crlf skill");

        let after_crlf = inspect_bundled_skills(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            None,
        );
        let agents_after = &after_crlf.targets[0];
        assert_eq!(agents_after.installed_count, 1);
        assert_eq!(agents_after.up_to_date_count, 1);
        assert_eq!(agents_after.outdated_count, 0);
        assert_eq!(
            entry_for(agents_after, BundledSkillId::KomaWork).state,
            SkillInstallState::UpToDate
        );
        assert_eq!(
            entry_for(agents_after, BundledSkillId::KomaGrill).state,
            SkillInstallState::NotInstalled
        );

        // Filter narrows overview to the requested skill only.
        let filtered = inspect_bundled_skills(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            Some(BundledSkillId::KomaCycle),
        );
        assert_eq!(filtered.skills.len(), 1);
        assert_eq!(filtered.skills[0].id, BundledSkillId::KomaCycle);
        assert_eq!(filtered.targets[0].total_count, 1);
    }

    #[test]
    fn installs_single_or_full_suite_without_clobbering_siblings() {
        let home = TempDir::new().expect("temp home");
        let backups = TempDir::new().expect("temp backups");

        let single = install_bundled_skill(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            SkillTargetId::Claude,
            Some(BundledSkillId::KomaCycle),
        )
        .expect("install single skill");
        assert_eq!(single.installed_count, 1);
        assert_eq!(
            entry_for(&single, BundledSkillId::KomaCycle).state,
            SkillInstallState::UpToDate
        );
        assert_eq!(
            entry_for(&single, BundledSkillId::KomaGrill).state,
            SkillInstallState::NotInstalled
        );
        assert_eq!(
            entry_for(&single, BundledSkillId::KomaWork).state,
            SkillInstallState::NotInstalled
        );

        let suite = install_bundled_skill(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            SkillTargetId::Claude,
            None,
        )
        .expect("install full suite");
        assert_eq!(suite.installed_count, 3);
        assert_eq!(suite.up_to_date_count, 3);
        assert_eq!(suite.outdated_count, 0);
    }

    #[test]
    fn updates_only_outdated_with_per_skill_backups_crlf_and_restore() {
        let home = TempDir::new().expect("temp home");
        let backups = TempDir::new().expect("temp backups");

        let grill_path = target_skill_path(
            home.path(),
            SkillTargetId::Agents,
            BundledSkillId::KomaGrill,
        );
        let work_path =
            target_skill_path(home.path(), SkillTargetId::Agents, BundledSkillId::KomaWork);
        fs::create_dir_all(grill_path.parent().unwrap()).expect("grill dir");
        fs::create_dir_all(work_path.parent().unwrap()).expect("work dir");
        let old_grill_crlf = "# Old Grill\r\nCustom grill line.\r\n";
        let old_work_lf = "# Old Work\nCustom work line.\n";
        fs::write(&grill_path, old_grill_crlf).expect("write outdated grill");
        fs::write(&work_path, old_work_lf).expect("write outdated work");

        // Filtered update refreshes only koma-grill and leaves koma-work & missing koma-cycle untouched.
        let grill_only = update_outdated_skills(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            Some(BundledSkillId::KomaGrill),
        );
        let agents_grill_only = &grill_only.targets[0];
        assert_eq!(agents_grill_only.skills.len(), 1);
        assert_eq!(
            agents_grill_only.skills[0].state,
            SkillInstallState::UpToDate
        );
        let grill_backup = agents_grill_only.skills[0]
            .backup_path
            .as_deref()
            .expect("grill backup saved");
        assert!(grill_backup.ends_with("koma-grill-agents.md"));

        let written_grill = fs::read_to_string(&grill_path).expect("read updated grill");
        assert!(written_grill.contains("\r\n"));
        assert_eq!(
            normalize_lf(&written_grill),
            normalize_lf(KOMA_GRILL_SKILL_MD)
        );
        assert_eq!(fs::read_to_string(&work_path).unwrap(), old_work_lf);

        // Full update refreshes remaining outdated koma-work while never installing missing skills/targets.
        let updated = update_outdated_skills(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            None,
        );
        let agents = &updated.targets[0];
        assert_eq!(
            entry_for(agents, BundledSkillId::KomaWork).state,
            SkillInstallState::UpToDate
        );
        assert_eq!(
            entry_for(agents, BundledSkillId::KomaCycle).state,
            SkillInstallState::NotInstalled
        );
        assert_eq!(updated.targets[1].installed_count, 0);
        assert_eq!(updated.targets[2].installed_count, 0);

        // Restore affects only the requested (skill, target).
        let restored = restore_skill_backup(
            home.path(),
            Some(backups.path()),
            &SkillAddenda::new(),
            SkillTargetId::Agents,
            BundledSkillId::KomaGrill,
        )
        .expect("restore grill backup");
        assert_eq!(
            entry_for(&restored, BundledSkillId::KomaGrill).state,
            SkillInstallState::Outdated
        );
        assert_eq!(
            entry_for(&restored, BundledSkillId::KomaWork).state,
            SkillInstallState::UpToDate
        );
        assert_eq!(fs::read_to_string(&grill_path).unwrap(), old_grill_crlf);
    }

    #[test]
    fn an_addendum_goes_last_makes_copies_outdated_and_survives_updates() {
        let home = TempDir::new().unwrap();
        let skill = BundledSkillId::KomaWork;
        let none = SkillAddenda::new();
        let install = |addenda: &SkillAddenda| {
            install_bundled_skill(
                home.path(),
                None,
                addenda,
                SkillTargetId::Claude,
                Some(skill),
            )
            .unwrap()
        };
        let state = |addenda: &SkillAddenda| {
            let overview = inspect_bundled_skills(home.path(), None, addenda, Some(skill));
            let claude = overview
                .targets
                .iter()
                .find(|status| status.target == SkillTargetId::Claude)
                .unwrap();
            entry_for(claude, skill).state
        };
        install(&none);
        assert_eq!(state(&none), SkillInstallState::UpToDate);

        let addenda = normalize_addenda(&SkillAddenda::from([
            (
                KOMA_WORK_SKILL_ID.to_string(),
                "  Always say hello.\n".to_string(),
            ),
            (KOMA_GRILL_SKILL_ID.to_string(), "   ".to_string()),
            ("unknown".to_string(), "Ignored".to_string()),
        ]));
        assert_eq!(addenda.len(), 1);
        assert_eq!(state(&addenda), SkillInstallState::Outdated);

        update_outdated_skills(home.path(), None, &addenda, None);
        assert_eq!(state(&addenda), SkillInstallState::UpToDate);
        let path = target_skill_path(home.path(), SkillTargetId::Claude, skill);
        let written = fs::read_to_string(&path).unwrap();
        assert!(written.starts_with(&normalize_lf(skill.bundled_content().trim_end())));
        assert!(written.ends_with("## Personal Addendum\n\nThe user wrote these instructions in Koma's settings. Where they differ from the rest of this skill, follow these.\n\nAlways say hello.\n"));

        // Clearing it brings the plain skill back.
        install(&none);
        assert_eq!(fs::read_to_string(&path).unwrap(), skill.bundled_content());
    }
}
