//! Persistent release records and drafts under `<project>/.tasks/releases/`, supporting Patch,
//! Minor, and Major rollups, merge-cluster detection, silent internal-only patches, SemVer
//! patch-section replacement in `CHANGELOG.md`, and post-publish editing.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::changelog::{
    ChangelogItem, changelog_display_path, compare_versions, find_collapsible_patch_sections,
    is_pre_release, list_changelog_sections, normalize_version, parse_semver_triple,
    project_version, render_section_body, resolve_changelog_path, upsert_changelog_section,
};
use crate::db::StoredTask;
use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::{TASKS_DIR_NAME, atomic_write_string};
use crate::model::{ChangelogPublish, ProjectConfig, StatusGroup};

/// Folder under `.tasks/` storing `draft.json` and published `<version>.json` release records.
pub const RELEASES_DIR_NAME: &str = "releases";
/// Filename of the active unpublished release draft inside `.tasks/releases/`.
pub const RELEASE_DRAFT_FILE_NAME: &str = "draft.json";
pub const RELEASE_SCHEMA_VERSION: u32 = 1;

/// SemVer kind of a release record.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ReleaseKind {
    #[default]
    Patch,
    Minor,
    Major,
}

/// Lifecycle state of a release record.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ReleaseStatus {
    #[default]
    Draft,
    Published,
}

/// Persistent curated release record stored at `.tasks/releases/draft.json` or `<version>.json`.
/// `markdown` stores the **section body only** (no `## <version> - <date>` header).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReleaseRecord {
    pub schema_version: u32,
    pub version: String,
    pub kind: ReleaseKind,
    pub status: ReleaseStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub source_task_ids: Vec<String>,
    #[serde(default)]
    pub markdown: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub superseded_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Probable merge cluster of related unreleased tasks (parent chain, related links, or subproject).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReleaseCluster {
    pub id: String,
    pub label: String,
    pub reason: String,
    pub task_ids: Vec<String>,
}

/// Complete rollup state shown in the Changelog Tab and returned by `koma_release_workspace`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReleaseWorkspace {
    pub current_version: Option<String>,
    pub target_version: String,
    pub kind: ReleaseKind,
    pub changelog_path: String,
    pub draft: Option<ReleaseRecord>,
    pub seeded_markdown: String,
    pub unreleased_tasks: Vec<ChangelogItem>,
    pub clusters: Vec<ReleaseCluster>,
    pub collapsible_patch_sections: Vec<String>,
    pub superseding_release_versions: Vec<String>,
    pub published: Vec<ReleaseRecord>,
}

/// Input for saving or updating `.tasks/releases/draft.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SaveReleaseDraftInput {
    pub version: String,
    #[serde(default)]
    #[ts(optional)]
    pub kind: Option<ReleaseKind>,
    pub markdown: String,
    #[serde(default)]
    #[ts(optional)]
    pub source_task_ids: Option<Vec<String>>,
}

/// Input for publishing a Patch, Minor, or Major release.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PublishReleaseInput {
    #[serde(default)]
    #[ts(optional)]
    pub version: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub kind: Option<ReleaseKind>,
    #[serde(default)]
    #[ts(optional)]
    pub markdown: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub source_task_ids: Option<Vec<String>>,
}

/// Input for editing an already-published release record and optionally rewriting its section.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpdatePublishedReleaseInput {
    pub version: String,
    pub markdown: String,
    #[serde(default)]
    pub update_changelog_file: bool,
}

/// Summary returned after publishing or updating a release record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PublishReleaseResult {
    pub release: ReleaseRecord,
    pub wrote_changelog: bool,
    pub changelog_path: String,
    pub collapsed_sections: Vec<String>,
    pub superseded_releases: Vec<String>,
}

/// Infers `Patch` / `Minor` / `Major` from a SemVer string (defaults to `Patch`).
pub fn classify_release_kind(version: &str) -> ReleaseKind {
    match parse_semver_triple(version) {
        Some((_, _, patch)) if patch > 0 => ReleaseKind::Patch,
        Some((_, minor, 0)) if minor > 0 => ReleaseKind::Minor,
        Some((_, 0, 0)) => ReleaseKind::Major,
        _ => ReleaseKind::Patch,
    }
}

/// Computes the next standard SemVer version for `kind` from `version` (`X.Y.Z`). From a beta, that is the stable
/// version it leads to, unless `kind` is a bigger step.
pub fn bump_semver(version: &str, kind: ReleaseKind) -> Option<String> {
    let (major, minor, patch) = parse_semver_triple(version)?;
    let is_enough = match kind {
        ReleaseKind::Major => minor == 0 && patch == 0,
        ReleaseKind::Minor => patch == 0,
        ReleaseKind::Patch => true,
    };
    if is_pre_release(version) && is_enough {
        return Some(format!("{major}.{minor}.{patch}"));
    }
    Some(match kind {
        ReleaseKind::Major => format!("{}.0.0", major + 1),
        ReleaseKind::Minor => format!("{}.{}.0", major, minor + 1),
        ReleaseKind::Patch => format!("{}.{}.{}", major, minor, patch + 1),
    })
}

/// Suggests the target release version without double-bumping when `current_version` is already
/// ahead of `latest_published` for the chosen `kind`.
pub fn suggest_target_version(
    current_version: Option<&str>,
    latest_published: Option<&str>,
    kind: ReleaseKind,
) -> Option<String> {
    let cur = current_version.map(str::trim).filter(|v| !v.is_empty())?;
    if parse_semver_triple(cur).is_none() {
        return Some(cur.to_string());
    }
    if is_pre_release(cur) {
        return bump_semver(cur, kind);
    }
    if let Some(published) = latest_published
        .map(str::trim)
        .filter(|v| !v.is_empty() && parse_semver_triple(v).is_some())
        && compare_versions(cur, published) == Ordering::Greater
    {
        if classify_release_kind(cur) == kind {
            return Some(normalize_version(cur).to_string());
        }
        return bump_semver(published, kind);
    }
    bump_semver(cur, kind)
}

/// Finds the highest published SemVer version across `.tasks/releases/`, `changelog_publishes`,
/// and `CHANGELOG.md` headings.
fn latest_published_version(
    config: &ProjectConfig,
    published: &[ReleaseRecord],
    changelog_content: &str,
) -> Option<String> {
    let section_versions: Vec<String> = list_changelog_sections(changelog_content)
        .into_iter()
        .map(|s| s.version)
        .collect();
    published
        .iter()
        .map(|r| r.version.as_str())
        .chain(
            config
                .changelog_publishes
                .iter()
                .filter_map(|p| p.version.as_deref()),
        )
        .chain(section_versions.iter().map(String::as_str))
        .filter(|v| parse_semver_triple(v).is_some())
        .max_by(|a, b| compare_versions(a, b))
        .map(|v| normalize_version(v).to_string())
}

/// Strips a single accidental leading `## <version>` heading so stored bodies contain only sections.
pub fn strip_leading_version_heading(body: &str) -> String {
    let normalized = body.replace("\r\n", "\n");
    let trimmed = normalized.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let re = Regex::new(
        r"^##\s+(?:\[v?\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?\]\([^)]*\)|v?\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)(?:\s*[·\-–]\s*\d{4}-\d{2}-\d{2})?\s*$",
    )
    .expect("valid regex");
    let mut lines = trimmed.lines();
    if let Some(first) = lines.next()
        && re.is_match(first.trim())
    {
        return lines.collect::<Vec<_>>().join("\n").trim().to_string();
    }
    trimmed.to_string()
}

fn validate_release_version(version: &str) -> KomaResult<String> {
    let trimmed = version.trim();
    if trimmed.is_empty() {
        return Err(KomaError::Validation(
            "Release version cannot be empty".to_string(),
        ));
    }
    if trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.eq_ignore_ascii_case("draft")
    {
        return Err(KomaError::Validation(format!(
            "Invalid release version: {trimmed}"
        )));
    }
    Ok(trimmed.to_string())
}

fn releases_dir(project_root: &Path) -> PathBuf {
    project_root.join(TASKS_DIR_NAME).join(RELEASES_DIR_NAME)
}

fn draft_file_path(project_root: &Path) -> PathBuf {
    releases_dir(project_root).join(RELEASE_DRAFT_FILE_NAME)
}

fn read_release_file(path: &Path) -> KomaResult<Option<ReleaseRecord>> {
    if !path.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path)?;
    let record: ReleaseRecord = serde_json::from_str(&raw)?;
    Ok(Some(record))
}

fn list_published_releases(project_root: &Path) -> KomaResult<Vec<ReleaseRecord>> {
    let dir = releases_dir(project_root);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut records = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if !entry.file_type()?.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') || name.eq_ignore_ascii_case(RELEASE_DRAFT_FILE_NAME) {
            continue;
        }
        if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
            && let Some(record) = read_release_file(&path)?
        {
            records.push(record);
        }
    }
    records.sort_by(|a, b| compare_versions(&b.version, &a.version));
    Ok(records)
}

/// Reads legacy `.tasks/releases/` draft and published JSON files during one-time upgrade import.
pub(crate) fn read_legacy_releases_from_disk(
    project_root: &Path,
) -> (Option<ReleaseRecord>, Vec<ReleaseRecord>) {
    let draft = read_release_file(&draft_file_path(project_root))
        .ok()
        .flatten();
    let published = list_published_releases(project_root).unwrap_or_default();
    (draft, published)
}

/// Detects probable merge clusters among `items` using `parent` follow-up chains, `related`
/// links, and shared `subproject` assignments (for items not already in a link cluster).
pub fn detect_merge_clusters(
    items: &[ChangelogItem],
    all_rows: &[StoredTask],
    config: &ProjectConfig,
) -> Vec<ReleaseCluster> {
    if items.len() < 2 {
        return Vec::new();
    }
    let item_ids: HashSet<String> = items.iter().map(|i| i.id.to_ascii_lowercase()).collect();
    let id_canonical: HashMap<String, String> = items
        .iter()
        .map(|i| (i.id.to_ascii_lowercase(), i.id.clone()))
        .collect();
    let row_by_id: HashMap<String, &StoredTask> = all_rows
        .iter()
        .map(|r| (r.task.id.to_ascii_lowercase(), r))
        .collect();

    let mut adj: HashMap<String, HashSet<String>> = HashMap::new();
    let mut link_reason: HashMap<String, &str> = HashMap::new();
    let mut by_parent: HashMap<String, Vec<String>> = HashMap::new();

    for item in items {
        let lower = item.id.to_ascii_lowercase();
        if let Some(row) = row_by_id.get(&lower) {
            if let Some(parent) = row.task.parent.as_deref() {
                let p_lower = parent.to_ascii_lowercase();
                if item_ids.contains(&p_lower) && p_lower != lower {
                    adj.entry(lower.clone())
                        .or_default()
                        .insert(p_lower.clone());
                    adj.entry(p_lower.clone())
                        .or_default()
                        .insert(lower.clone());
                    link_reason.insert(lower.clone(), "Parent Follow-Up");
                    link_reason.insert(p_lower.clone(), "Parent Follow-Up");
                }
                by_parent.entry(p_lower).or_default().push(lower.clone());
            }
            for rel in &row.task.related {
                let r_lower = rel.to_ascii_lowercase();
                if item_ids.contains(&r_lower) && r_lower != lower {
                    adj.entry(lower.clone())
                        .or_default()
                        .insert(r_lower.clone());
                    adj.entry(r_lower.clone())
                        .or_default()
                        .insert(lower.clone());
                    link_reason.entry(lower.clone()).or_insert("Related Tasks");
                    link_reason.entry(r_lower).or_insert("Related Tasks");
                }
            }
        }
    }

    for siblings in by_parent.values() {
        if siblings.len() >= 2 {
            let first = &siblings[0];
            for other in &siblings[1..] {
                adj.entry(first.clone()).or_default().insert(other.clone());
                adj.entry(other.clone()).or_default().insert(first.clone());
                link_reason.insert(first.clone(), "Parent Follow-Up");
                link_reason.insert(other.clone(), "Parent Follow-Up");
            }
        }
    }

    let mut visited: HashSet<String> = HashSet::new();
    let mut clustered: HashSet<String> = HashSet::new();
    let mut clusters: Vec<ReleaseCluster> = Vec::new();
    let mut sorted_ids: Vec<String> = item_ids.iter().cloned().collect();
    sorted_ids.sort();

    for start in &sorted_ids {
        if visited.contains(start) || !adj.contains_key(start) {
            continue;
        }
        let mut queue = VecDeque::new();
        let mut component = Vec::new();
        visited.insert(start.clone());
        queue.push_back(start.clone());
        while let Some(curr) = queue.pop_front() {
            component.push(curr.clone());
            if let Some(neighbors) = adj.get(&curr) {
                for next in neighbors {
                    if visited.insert(next.clone()) {
                        queue.push_back(next.clone());
                    }
                }
            }
        }
        if component.len() >= 2 {
            component.sort();
            let reason = if component
                .iter()
                .any(|id| link_reason.get(id) == Some(&"Parent Follow-Up"))
            {
                "Parent Follow-Up"
            } else {
                "Related Tasks"
            };
            let task_ids: Vec<String> = component
                .iter()
                .filter_map(|id| id_canonical.get(id).cloned())
                .collect();
            for id in component {
                clustered.insert(id);
            }
            clusters.push(ReleaseCluster {
                id: format!("link-{}", task_ids[0].to_ascii_lowercase()),
                label: format!("{} Linked Tasks", task_ids.len()),
                reason: reason.to_string(),
                task_ids,
            });
        }
    }

    // Group remaining unclustered tasks sharing a subproject.
    let mut by_subproject: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for item in items {
        let lower = item.id.to_ascii_lowercase();
        if clustered.contains(&lower) {
            continue;
        }
        if let Some(sub) = item
            .subproject
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            by_subproject
                .entry(sub.to_ascii_lowercase())
                .or_default()
                .push(item.id.clone());
        }
    }

    for (sub_lower, mut task_ids) in by_subproject {
        if task_ids.len() >= 2 {
            task_ids.sort();
            let sub_name = config
                .subprojects
                .iter()
                .find(|s| s.id.eq_ignore_ascii_case(&sub_lower))
                .map(|s| s.name.clone())
                .unwrap_or_else(|| sub_lower.clone());
            clusters.push(ReleaseCluster {
                id: format!("sub-{sub_lower}"),
                label: sub_name,
                reason: "Shared Subproject".to_string(),
                task_ids,
            });
        }
    }

    clusters
}

fn latest_timestamp(a: Option<String>, b: Option<String>) -> Option<String> {
    match (a, b) {
        (Some(x), Some(y)) => Some(if x >= y { x } else { y }),
        (x, y) => x.or(y),
    }
}

/// When the last release that counts for `target_version` was published. A beta starts after the last release of any
/// kind, while a stable version starts again from the last stable one, so it also holds what its betas brought.
fn cutoff_for_release(
    config: &ProjectConfig,
    published: &[ReleaseRecord],
    target_version: &str,
    kind: ReleaseKind,
) -> Option<String> {
    let counts = |version: &str, released: ReleaseKind| {
        is_pre_release(target_version)
            || (!is_pre_release(version)
                && (kind == ReleaseKind::Patch || released != ReleaseKind::Patch))
    };
    let from_releases = published
        .iter()
        .filter(|r| counts(&r.version, r.kind))
        .filter_map(|r| r.published_at.clone())
        .max();
    let from_config = config
        .changelog_publishes
        .iter()
        .filter(|p| match p.version.as_deref() {
            Some(version) => counts(version, classify_release_kind(version)),
            None => kind == ReleaseKind::Patch || is_pre_release(target_version),
        })
        .map(|p| p.published_at.clone())
        .max();
    latest_timestamp(from_config, from_releases)
}

fn superseding_patches(
    published: &[ReleaseRecord],
    target_version: &str,
    kind: ReleaseKind,
) -> Vec<String> {
    if is_pre_release(target_version) {
        return Vec::new();
    }
    let mut versions = Vec::new();
    for record in published {
        if compare_versions(&record.version, target_version) != Ordering::Less {
            continue;
        }
        let is_replaced = is_pre_release(&record.version)
            || (record.kind == ReleaseKind::Patch && kind != ReleaseKind::Patch);
        if is_replaced {
            if record.superseded_by.is_none() {
                versions.push(record.version.clone());
            }
        } else {
            break;
        }
    }
    versions
}

fn row_to_item(row: &StoredTask) -> Option<ChangelogItem> {
    let entry = row
        .task
        .changelog_entry
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    Some(ChangelogItem {
        id: row.task.id.clone(),
        task_type: row.task.task_type.clone(),
        entry: entry.to_string(),
        icon: row.task.changelog_icon.clone(),
        title: row.task.title.clone(),
        status_group: row.status_group,
        include_in_changelog: row.task.include_in_changelog,
        subproject: row.task.subproject.clone(),
        labels: row.task.labels.clone(),
        done_version: row.task.done_version.clone(),
        closed_at: row.task.closed_at.clone(),
    })
}

impl Engine {
    /// Builds the persistent release rollup workspace for `project_uid`.
    pub fn release_workspace(
        &self,
        project_uid: &str,
        target_version: Option<&str>,
        kind: Option<ReleaseKind>,
    ) -> KomaResult<ReleaseWorkspace> {
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let config = &project.config;
        let current_version = project_version(root, config);
        let draft = self.db().get_release_draft(&project.uid)?;
        let published = self.db().list_published_release_rows(&project.uid)?;
        let changelog_file = resolve_changelog_path(root, config)?;
        let existing_changelog = fs::read_to_string(&changelog_file).unwrap_or_default();
        let latest_published = latest_published_version(config, &published, &existing_changelog);
        let explicit_version = target_version.map(str::trim).filter(|v| !v.is_empty());

        let effective_kind = kind
            .or_else(|| explicit_version.map(classify_release_kind))
            .or_else(|| draft.as_ref().map(|d| d.kind))
            .or_else(|| {
                let cur = current_version.as_deref()?;
                let published_ver = latest_published.as_deref()?;
                if parse_semver_triple(cur).is_some()
                    && compare_versions(cur, published_ver) == Ordering::Greater
                {
                    Some(classify_release_kind(cur))
                } else {
                    None
                }
            })
            .unwrap_or(ReleaseKind::Patch);

        let draft_version = draft
            .as_ref()
            .filter(|d| kind.is_none_or(|k| k == d.kind))
            .map(|d| d.version.clone());

        let effective_version = explicit_version
            .map(str::to_string)
            .or(draft_version)
            .or_else(|| {
                suggest_target_version(
                    current_version.as_deref(),
                    latest_published.as_deref(),
                    effective_kind,
                )
            })
            .unwrap_or_else(|| "Unreleased".to_string());

        let cutoff = cutoff_for_release(config, &published, &effective_version, effective_kind);
        let superseding_release_versions =
            superseding_patches(&published, &effective_version, effective_kind);
        let superseded_task_ids: HashSet<String> = published
            .iter()
            .filter(|r| superseding_release_versions.contains(&r.version))
            .flat_map(|r| r.source_task_ids.iter().map(|id| id.to_ascii_lowercase()))
            .collect();

        let all_rows = self.db().list_project_tasks(&project.uid)?;
        let mut seen = HashSet::new();
        let mut unreleased_tasks = Vec::new();
        for row in &all_rows {
            if row.status_group != StatusGroup::Done || !row.task.include_in_changelog {
                continue;
            }
            let lower = row.task.id.to_ascii_lowercase();
            let after_cutoff = match &cutoff {
                Some(ts) => row
                    .task
                    .closed_at
                    .as_deref()
                    .is_some_and(|c| c > ts.as_str()),
                None => true,
            };
            if (after_cutoff || superseded_task_ids.contains(&lower))
                && seen.insert(lower)
                && let Some(item) = row_to_item(row)
            {
                unreleased_tasks.push(item);
            }
        }
        unreleased_tasks
            .sort_by(|a, b| b.closed_at.cmp(&a.closed_at).then_with(|| a.id.cmp(&b.id)));

        let seeded_markdown = render_section_body(config, &unreleased_tasks);
        let clusters = detect_merge_clusters(&unreleased_tasks, &all_rows, config);
        let collapsible_patch_sections =
            find_collapsible_patch_sections(&existing_changelog, &effective_version);

        Ok(ReleaseWorkspace {
            current_version,
            target_version: effective_version,
            kind: effective_kind,
            changelog_path: changelog_display_path(config),
            draft,
            seeded_markdown,
            unreleased_tasks,
            clusters,
            collapsible_patch_sections,
            superseding_release_versions,
            published,
        })
    }

    /// Saves or updates the project's unpublished release draft in SQLite.
    pub fn save_release_draft(
        &self,
        project_uid: &str,
        input: SaveReleaseDraftInput,
    ) -> KomaResult<ReleaseRecord> {
        let project = self.require_project(project_uid)?;
        let version = validate_release_version(&input.version)?;
        let kind = input
            .kind
            .unwrap_or_else(|| classify_release_kind(&version));
        let existing = self.db().get_release_draft(&project.uid)?;
        let now = now_rfc3339();
        let source_task_ids = match input.source_task_ids {
            Some(ids) => ids,
            None => existing
                .as_ref()
                .map(|d| d.source_task_ids.clone())
                .unwrap_or_else(|| {
                    self.release_workspace(project_uid, Some(&version), Some(kind))
                        .map(|ws| ws.unreleased_tasks.into_iter().map(|i| i.id).collect())
                        .unwrap_or_default()
                }),
        };

        let record = ReleaseRecord {
            schema_version: RELEASE_SCHEMA_VERSION,
            version,
            kind,
            status: ReleaseStatus::Draft,
            published_at: None,
            source_task_ids,
            markdown: strip_leading_version_heading(&input.markdown),
            superseded_by: None,
            created_at: existing
                .map(|d| d.created_at)
                .unwrap_or_else(|| now.clone()),
            updated_at: now,
        };
        self.db().save_release_draft_row(&project.uid, &record)?;
        Ok(record)
    }

    /// Deletes the unpublished release draft from SQLite if it exists.
    pub fn discard_release_draft(&self, project_uid: &str) -> KomaResult<()> {
        let project = self.require_project(project_uid)?;
        self.db().delete_release_draft_row(&project.uid)?;
        Ok(())
    }

    /// Publishes a Patch, Minor, or Major release record into SQLite, updates `CHANGELOG.md`
    /// (skipping empty internal-only patches; collapsing intermediate patch sections on Minor/Major),
    /// marks superseded patch records, and clears the unpublished draft.
    pub fn publish_release(
        &self,
        project_uid: &str,
        input: PublishReleaseInput,
    ) -> KomaResult<PublishReleaseResult> {
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let ws = self.release_workspace(project_uid, input.version.as_deref(), input.kind)?;
        let version = validate_release_version(
            input
                .version
                .as_deref()
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(&ws.target_version),
        )?;
        let kind = input
            .kind
            .unwrap_or_else(|| classify_release_kind(&version));
        let markdown_raw = input
            .markdown
            .or_else(|| ws.draft.as_ref().map(|d| d.markdown.clone()))
            .unwrap_or(ws.seeded_markdown);
        let markdown = strip_leading_version_heading(&markdown_raw);
        let source_task_ids = input
            .source_task_ids
            .or_else(|| {
                ws.draft
                    .as_ref()
                    .filter(|d| !d.source_task_ids.is_empty())
                    .map(|d| d.source_task_ids.clone())
            })
            .unwrap_or_else(|| ws.unreleased_tasks.iter().map(|i| i.id.clone()).collect());

        let changelog_file = resolve_changelog_path(root, &project.config)?;
        let existing_changelog = fs::read_to_string(&changelog_file).unwrap_or_default();
        let collapsed_sections = find_collapsible_patch_sections(&existing_changelog, &version);
        let superseded_releases = superseding_patches(&ws.published, &version, kind);

        let now = now_rfc3339();
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let wrote_changelog = !markdown.trim().is_empty() || !collapsed_sections.is_empty();
        if wrote_changelog {
            let updated_changelog = upsert_changelog_section(
                &existing_changelog,
                &version,
                &today,
                &markdown,
                &collapsed_sections,
            );
            atomic_write_string(&changelog_file, &updated_changelog)?;
        }

        let norm_version = normalize_version(&version);
        let prior = self
            .db()
            .get_published_release_row(&project.uid, norm_version)?;
        let record = ReleaseRecord {
            schema_version: RELEASE_SCHEMA_VERSION,
            version: version.clone(),
            kind,
            status: ReleaseStatus::Published,
            published_at: Some(now.clone()),
            source_task_ids,
            markdown,
            superseded_by: None,
            created_at: prior.map(|p| p.created_at).unwrap_or_else(|| now.clone()),
            updated_at: now.clone(),
        };
        self.db()
            .upsert_published_release_row(&project.uid, &record)?;

        for old_version in &superseded_releases {
            let old_norm = normalize_version(old_version);
            if let Some(mut old_record) = self
                .db()
                .get_published_release_row(&project.uid, old_norm)?
            {
                old_record.superseded_by = Some(version.clone());
                old_record.updated_at = now.clone();
                self.db()
                    .upsert_published_release_row(&project.uid, &old_record)?;
            }
        }

        self.db().delete_release_draft_row(&project.uid)?;

        let mut config = project.config.clone();
        config.changelog_publishes.push(ChangelogPublish {
            version: Some(version),
            published_at: now,
        });
        self.update_project_config(&project.uid, config)?;

        Ok(PublishReleaseResult {
            release: record,
            wrote_changelog,
            changelog_path: changelog_display_path(&project.config),
            collapsed_sections,
            superseded_releases,
        })
    }

    /// Updates an already-published release record in SQLite and optionally rewrites its section
    /// in place inside `CHANGELOG.md` (or removes it when cleared to empty).
    pub fn update_published_release(
        &self,
        project_uid: &str,
        input: UpdatePublishedReleaseInput,
    ) -> KomaResult<PublishReleaseResult> {
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let version = validate_release_version(&input.version)?;
        let norm_version = normalize_version(&version);
        let mut record = self
            .db()
            .get_published_release_row(&project.uid, norm_version)?
            .ok_or_else(|| KomaError::NotFound(format!("Release '{version}' not found")))?;

        record.markdown = strip_leading_version_heading(&input.markdown);
        record.updated_at = now_rfc3339();
        self.db()
            .upsert_published_release_row(&project.uid, &record)?;

        let mut wrote_changelog = false;
        if input.update_changelog_file {
            let changelog_file = resolve_changelog_path(root, &project.config)?;
            let existing = fs::read_to_string(&changelog_file).unwrap_or_default();
            let date = record
                .published_at
                .as_deref()
                .map(|ts| ts.chars().take(10).collect::<String>())
                .unwrap_or_else(|| chrono::Local::now().format("%Y-%m-%d").to_string());
            let updated =
                upsert_changelog_section(&existing, &record.version, &date, &record.markdown, &[]);
            if updated != existing {
                atomic_write_string(&changelog_file, &updated)?;
                wrote_changelog = true;
            }
        }

        Ok(PublishReleaseResult {
            release: record,
            wrote_changelog,
            changelog_path: changelog_display_path(&project.config),
            collapsed_sections: Vec::new(),
            superseded_releases: Vec::new(),
        })
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::changelog::{ChangelogRange, ChangelogViewKind};
    use crate::model::{CreateTaskInput, SubprojectDef};

    #[test]
    fn strip_heading_keeps_only_section_body() {
        let raw = "## 0.2.0 - 2026-12-20\n\n### Features\n\n- **Search** - Fast search.\n";
        assert_eq!(
            strip_leading_version_heading(raw),
            "### Features\n\n- **Search** - Fast search."
        );
        assert_eq!(classify_release_kind("0.2.1"), ReleaseKind::Patch);
        assert_eq!(classify_release_kind("0.2.0"), ReleaseKind::Minor);
        assert_eq!(classify_release_kind("1.0.0"), ReleaseKind::Major);
    }

    #[test]
    fn detects_parent_related_and_subproject_merge_clusters() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("App");
        let engine = Engine::open_in_memory().unwrap();
        let proj = engine.init_project(&root, "App", "APP").unwrap();
        let mut config = proj.config.clone();
        config.subprojects.push(SubprojectDef {
            id: "desktop".to_string(),
            name: "Desktop".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        });
        engine.update_project_config(&proj.uid, config).unwrap();

        let make = |title: &str, parent: Option<&str>, related: Vec<&str>, sub: Option<&str>| {
            engine
                .create_task(CreateTaskInput {
                    project_uid: proj.uid.clone(),
                    title: title.to_string(),
                    status: Some("done".to_string()),
                    parent: parent.map(str::to_string),
                    related: Some(related.into_iter().map(str::to_string).collect()),
                    subproject: sub.map(str::to_string),
                    changelog_entry: Some(format!("Shipped {title}.")),
                    ..Default::default()
                })
                .unwrap()
        };

        let a = make("Parent", None, vec![], None);
        make("Follow-up", Some(&a.task.id), vec![], None);
        make("Sub 1", None, vec![], Some("desktop"));
        make("Sub 2", None, vec![], Some("desktop"));

        let ws = engine
            .release_workspace(&proj.uid, Some("0.1.1"), None)
            .unwrap();
        assert_eq!(ws.clusters.len(), 2);
        assert!(ws.clusters.iter().any(|c| c.reason == "Parent Follow-Up"));
        assert!(ws.clusters.iter().any(|c| c.reason == "Shared Subproject"));
    }

    #[test]
    fn patch_silent_minor_collapse_supersede_and_post_publish_edit() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("App");
        let engine = Engine::open_in_memory().unwrap();
        let proj = engine.init_project(&root, "App", "APP").unwrap();

        let add_done = |title: &str, entry: &str, include: bool| {
            engine
                .create_task(CreateTaskInput {
                    project_uid: proj.uid.clone(),
                    title: title.to_string(),
                    task_type: Some("feature".to_string()),
                    status: Some("done".to_string()),
                    changelog_entry: Some(entry.to_string()),
                    include_in_changelog: Some(include),
                    ..Default::default()
                })
                .unwrap()
        };

        // 1. User-facing patch 0.1.1
        let t1 = add_done("Tabs", "**Tabs** - Added tabs.", true);
        let p1 = engine
            .publish_release(
                &proj.uid,
                PublishReleaseInput {
                    version: Some("0.1.1".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(p1.wrote_changelog);
        let cl1 = fs::read_to_string(root.join("CHANGELOG.md")).unwrap();
        assert!(cl1.contains("## 0.1.1"));

        // 2. Internal-only patch 0.1.2 stays silent in CHANGELOG.md
        add_done("Refactor", "Internal cleanup.", false);
        let p2 = engine
            .publish_release(
                &proj.uid,
                PublishReleaseInput {
                    version: Some("0.1.2".to_string()),
                    markdown: Some(String::new()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(!p2.wrote_changelog);
        let cl2 = fs::read_to_string(root.join("CHANGELOG.md")).unwrap();
        assert_eq!(cl2, cl1);

        // 3. Draft then publish Minor 0.2.0 collapsing 0.1.1 and superseding 0.1.1 + 0.1.2
        let draft = engine
            .save_release_draft(
                &proj.uid,
                SaveReleaseDraftInput {
                    version: "0.2.0".to_string(),
                    kind: Some(ReleaseKind::Minor),
                    markdown:
                        "## 0.2.0 - 2026-12-20\n\n### Features\n\n- **Tabs** - Full tab workflow."
                            .to_string(),
                    source_task_ids: Some(vec![t1.task.id.clone()]),
                },
            )
            .unwrap();
        assert!(!draft.markdown.starts_with("## "));
        assert!(engine.db().get_release_draft(&proj.uid).unwrap().is_some());

        let m = engine
            .publish_release(
                &proj.uid,
                PublishReleaseInput {
                    version: Some("0.2.0".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(m.wrote_changelog);
        assert_eq!(m.collapsed_sections, vec!["0.1.1"]);
        assert_eq!(m.superseded_releases, vec!["0.1.2", "0.1.1"]);
        assert!(engine.db().get_release_draft(&proj.uid).unwrap().is_none());

        let cl3 = fs::read_to_string(root.join("CHANGELOG.md")).unwrap();
        assert!(cl3.contains("## 0.2.0"));
        assert!(!cl3.contains("## 0.1.1"));

        // Superseded patch records keep audit history in SQLite and task entry stays untouched.
        let r1 = engine
            .db()
            .get_published_release_row(&proj.uid, "0.1.1")
            .unwrap()
            .unwrap();
        assert_eq!(r1.superseded_by.as_deref(), Some("0.2.0"));
        let reloaded_t1 = engine.get_task(&t1.task.id, Some(&proj.uid)).unwrap();
        assert_eq!(
            reloaded_t1.task.changelog_entry.as_deref(),
            Some("**Tabs** - Added tabs.")
        );

        // Live dev ledger preview still contains BOTH tasks uncollapsed without writing `.tasks/ledger.md`.
        let ledger = engine
            .changelog_preview(
                &proj.uid,
                ChangelogRange {
                    view: Some(ChangelogViewKind::Ledger),
                    ..Default::default()
                },
            )
            .unwrap()
            .markdown;
        assert!(ledger.contains(&t1.task.id));
        assert!(ledger.contains("Internal cleanup."));

        // 4. Post-publish edit replaces 0.2.0 in place.
        let updated = engine
            .update_published_release(
                &proj.uid,
                UpdatePublishedReleaseInput {
                    version: "0.2.0".to_string(),
                    markdown: "### Features\n\n- **Tabs** - Polished tab workflow.".to_string(),
                    update_changelog_file: true,
                },
            )
            .unwrap();
        assert!(updated.wrote_changelog);
        let cl4 = fs::read_to_string(root.join("CHANGELOG.md")).unwrap();
        assert_eq!(cl4.matches("## 0.2.0").count(), 1);
        assert!(cl4.contains("Polished tab workflow."));
    }

    #[test]
    fn a_stable_release_gathers_what_its_betas_brought() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("App");
        let engine = Engine::open_in_memory().unwrap();
        let project = engine.init_project(&root, "App", "APP").unwrap();
        let finish = |title: &str| {
            // Times are kept to the second, and a task counts when it ended after the last release.
            std::thread::sleep(std::time::Duration::from_millis(1100));
            engine
                .create_task(CreateTaskInput {
                    project_uid: project.uid.clone(),
                    title: title.to_string(),
                    task_type: Some("feature".to_string()),
                    status: Some("done".to_string()),
                    changelog_entry: Some(format!("**{title}** - New.")),
                    include_in_changelog: Some(true),
                    ..Default::default()
                })
                .unwrap();
        };
        let publish = |version: &str| {
            engine
                .publish_release(
                    &project.uid,
                    PublishReleaseInput {
                        version: Some(version.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap()
        };
        let sections = || {
            list_changelog_sections(&fs::read_to_string(root.join("CHANGELOG.md")).unwrap())
                .into_iter()
                .map(|section| section.version)
                .collect::<Vec<_>>()
        };
        finish("Tabs");
        publish("0.1.0");
        finish("Search");
        assert!(publish("0.2.0-beta.1").collapsed_sections.is_empty());
        finish("Filters");
        publish("0.2.0-beta.2");
        assert_eq!(sections(), ["0.2.0-beta.2", "0.2.0-beta.1", "0.1.0"]);

        let workspace = engine
            .release_workspace(&project.uid, Some("0.2.0"), None)
            .unwrap();
        let mut entries: Vec<_> = workspace
            .unreleased_tasks
            .iter()
            .map(|task| task.title.as_str())
            .collect();
        entries.sort_unstable();
        assert_eq!(entries, ["Filters", "Search"]);
        publish("0.2.0");
        assert_eq!(sections(), ["0.2.0", "0.1.0"]);
    }

    #[test]
    fn semver_bump_and_smart_suggestion_avoid_double_bumping() {
        assert_eq!(
            bump_semver("1.2.3", ReleaseKind::Patch).as_deref(),
            Some("1.2.4")
        );
        assert_eq!(
            bump_semver("1.2.3", ReleaseKind::Minor).as_deref(),
            Some("1.3.0")
        );
        assert_eq!(
            bump_semver("1.2.3", ReleaseKind::Major).as_deref(),
            Some("2.0.0")
        );
        assert_eq!(
            bump_semver("v1.2", ReleaseKind::Patch).as_deref(),
            Some("1.2.1")
        );
        assert_eq!(bump_semver("nightly", ReleaseKind::Minor), None);
        for (version, kind, next) in [
            ("0.5.0-beta.3", ReleaseKind::Patch, "0.5.0"),
            ("0.5.0-beta.3", ReleaseKind::Minor, "0.5.0"),
            ("0.5.0-beta.3", ReleaseKind::Major, "1.0.0"),
            ("0.4.2-beta.1", ReleaseKind::Minor, "0.5.0"),
            ("1.0.0-beta.1", ReleaseKind::Major, "1.0.0"),
        ] {
            assert_eq!(bump_semver(version, kind).as_deref(), Some(next));
            for published in ["0.4.1", version] {
                assert_eq!(
                    suggest_target_version(Some(version), Some(published), kind).as_deref(),
                    Some(next)
                );
            }
        }

        // No prior publish or equal to latest publish bumps current_version directly.
        assert_eq!(
            suggest_target_version(Some("1.2.3"), None, ReleaseKind::Patch).as_deref(),
            Some("1.2.4")
        );
        assert_eq!(
            suggest_target_version(Some("1.2.3"), Some("1.2.3"), ReleaseKind::Minor).as_deref(),
            Some("1.3.0")
        );

        // Already bumped minor (1.3.0 > 1.2.3): no double bump on Minor, alternative kinds use 1.2.3.
        assert_eq!(
            suggest_target_version(Some("1.3.0"), Some("1.2.3"), ReleaseKind::Minor).as_deref(),
            Some("1.3.0")
        );
        assert_eq!(
            suggest_target_version(Some("1.3.0"), Some("1.2.3"), ReleaseKind::Patch).as_deref(),
            Some("1.2.4")
        );
        assert_eq!(
            suggest_target_version(Some("1.3.0"), Some("1.2.3"), ReleaseKind::Major).as_deref(),
            Some("2.0.0")
        );

        // Already bumped dev patch (0.1.132 > 0.1.120).
        assert_eq!(
            suggest_target_version(Some("0.1.132"), Some("0.1.120"), ReleaseKind::Patch).as_deref(),
            Some("0.1.132")
        );
        assert_eq!(
            suggest_target_version(Some("0.1.132"), Some("0.1.120"), ReleaseKind::Minor).as_deref(),
            Some("0.2.0")
        );
        assert_eq!(
            suggest_target_version(Some("0.1.132"), Some("0.1.120"), ReleaseKind::Major).as_deref(),
            Some("1.0.0")
        );

        // Unset or non-SemVer passthrough.
        assert_eq!(suggest_target_version(None, None, ReleaseKind::Patch), None);
        assert_eq!(
            suggest_target_version(Some("dev-build"), Some("1.0.0"), ReleaseKind::Minor).as_deref(),
            Some("dev-build")
        );
    }

    #[test]
    fn release_workspace_and_publish_use_suggested_version_and_respect_draft() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("App");
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join("package.json"),
            r#"{"name":"app","version":"1.2.3"}"#,
        )
        .unwrap();

        let engine = Engine::open_in_memory().unwrap();
        let proj = engine.init_project(&root, "App", "APP").unwrap();
        let mut config = proj.config.clone();
        config.version_source = Some(crate::model::VersionSource {
            path: "package.json".to_string(),
            pattern: None,
        });
        engine.update_project_config(&proj.uid, config).unwrap();

        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, Some(ReleaseKind::Patch))
                .unwrap()
                .target_version,
            "1.2.4"
        );
        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, Some(ReleaseKind::Minor))
                .unwrap()
                .target_version,
            "1.3.0"
        );
        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, Some(ReleaseKind::Major))
                .unwrap()
                .target_version,
            "2.0.0"
        );

        // Saved draft keeps its version initially and updates when switching kind.
        engine
            .save_release_draft(
                &proj.uid,
                SaveReleaseDraftInput {
                    version: "1.2.9".to_string(),
                    kind: Some(ReleaseKind::Patch),
                    markdown: "### Fixed\n\n- **Bug** - Fixed.".to_string(),
                    source_task_ids: Some(vec![]),
                },
            )
            .unwrap();
        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, None)
                .unwrap()
                .target_version,
            "1.2.9"
        );
        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, Some(ReleaseKind::Minor))
                .unwrap()
                .target_version,
            "1.3.0"
        );

        // Publishing with omitted version uses the suggested Minor version (1.3.0).
        let published = engine
            .publish_release(
                &proj.uid,
                PublishReleaseInput {
                    version: None,
                    kind: Some(ReleaseKind::Minor),
                    markdown: Some("### Features\n\n- **New** - Shipped.".to_string()),
                    source_task_ids: Some(vec![]),
                },
            )
            .unwrap();
        assert_eq!(published.release.version, "1.3.0");

        // Bumping package.json to 1.4.0 after publishing 1.3.0 suggests 1.4.0 without double-bumping.
        fs::write(
            root.join("package.json"),
            r#"{"name":"app","version":"1.4.0"}"#,
        )
        .unwrap();
        let after_bump = engine.release_workspace(&proj.uid, None, None).unwrap();
        assert_eq!(after_bump.kind, ReleaseKind::Minor);
        assert_eq!(after_bump.target_version, "1.4.0");
        assert_eq!(
            engine
                .release_workspace(&proj.uid, None, Some(ReleaseKind::Patch))
                .unwrap()
                .target_version,
            "1.3.1"
        );
    }
}
