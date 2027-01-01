//! Changelog Helper: reads the project's version from its version file, stamps it on tasks when
//! they are created and done, renders user-facing `@fuzen/ui`-compatible `CHANGELOG.md` sections,
//! handles SemVer patch-section replacement, and renders the read-only dev ledger from SQLite.

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use regex::Regex;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::StoredTask;
use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::atomic_write_string;
use crate::model::{
    ChangelogPublish, LABEL_BREAKING_CHANGE, ProjectConfig, SUBPROJECT_NONE, StatusGroup,
    VersionSource, default_true,
};

/// Default relative path of the user-facing changelog file at the project root.
pub const CHANGELOG_FILE_NAME: &str = "CHANGELOG.md";
/// Version files tried, in order, when detecting (breadth-first from the root up to two folders down).
const DETECTED_FILES: [&str; 4] = [
    "package.json",
    "Cargo.toml",
    "pyproject.toml",
    "Directory.Build.props",
];
/// Maximum subfolder depth scanned by `detect_version_source`.
const DETECT_MAX_DEPTH: usize = 2;
/// Non-source folders skipped while scanning for version files.
const DETECT_SKIP_DIRS: [&str; 11] = [
    "node_modules",
    "target",
    "dist",
    "dist-app",
    "build",
    "out",
    "vendor",
    "venv",
    "__pycache__",
    "android",
    "ios",
];

/// Which view `changelog_preview` builds: user-facing release notes or the uncollapsed dev ledger.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ChangelogViewKind {
    #[default]
    Changelog,
    Ledger,
}

/// Which tasks to include. Empty means everything done since the last publish.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChangelogRange {
    /// Tasks done in a version after this one.
    #[serde(default)]
    #[ts(optional)]
    pub since_version: Option<String>,
    /// Tasks done on or after this date (`YYYY-MM-DD` or RFC 3339).
    #[serde(default)]
    #[ts(optional)]
    pub since_date: Option<String>,
    /// Target view (`changelog` by default, or `ledger`).
    #[serde(default)]
    #[ts(optional)]
    pub view: Option<ChangelogViewKind>,
    /// When `true`, ignores the last publish timestamp and returns all matching history.
    #[serde(default)]
    #[ts(optional)]
    pub all_history: Option<bool>,
    /// Optional subproject ID filter (`none` matches tasks without a subproject).
    #[serde(default)]
    #[ts(optional)]
    pub subproject: Option<String>,
    /// When `true` in `changelog` preview mode, also includes tasks currently in Review.
    #[serde(default)]
    #[ts(optional)]
    pub include_review: Option<bool>,
}

/// One task's line in the changelog or dev ledger.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChangelogItem {
    pub id: String,
    pub task_type: String,
    pub entry: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<String>,
    pub title: String,
    pub status_group: StatusGroup,
    #[serde(default = "default_true")]
    pub include_in_changelog: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subproject: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub labels: Vec<String>,
    pub done_version: Option<String>,
    pub closed_at: Option<String>,
}

/// The changelog or dev-ledger preview built for a project and range.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChangelogPreview {
    /// The project's current version, if its version file is set and readable.
    pub current_version: Option<String>,
    /// What the range starts after, in words (a version, a date, or nothing yet).
    pub since: Option<String>,
    pub items: Vec<ChangelogItem>,
    pub markdown: String,
}

/// A detected version file and the version read from it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DetectedVersion {
    pub source: VersionSource,
    pub version: String,
}

/// Byte span of a `## <version>` section inside a changelog Markdown file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangelogSectionSpan {
    pub version: String,
    pub start: usize,
    pub end: usize,
}

fn toml_version_regex() -> Regex {
    Regex::new(r#"(?m)^\s*version\s*=\s*"([^"]+)""#).expect("valid regex")
}

fn msbuild_version_regex() -> Regex {
    Regex::new(r"(?i)<Version>\s*([^<\s]+)\s*</Version>").expect("valid regex")
}

fn h2_version_regex() -> Regex {
    Regex::new(
        r"^##\s+(?:\[v?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)\]\([^)]*\)|v?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?))(?:\s*[·\-–]\s*\d{4}-\d{2}-\d{2})?\s*$",
    )
    .expect("valid regex")
}

/// Returns the configured display path (e.g. `CHANGELOG.md` or `DOCUMENTATION/User/Changelog.md`).
pub fn changelog_display_path(config: &ProjectConfig) -> String {
    config
        .changelog_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(CHANGELOG_FILE_NAME)
        .to_string()
}

/// Resolves and validates the project's user-facing changelog file path relative to `project_root`.
pub fn resolve_changelog_path(project_root: &Path, config: &ProjectConfig) -> KomaResult<PathBuf> {
    let raw = changelog_display_path(config);
    let rel = Path::new(&raw);
    if rel.is_absolute()
        || rel.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::Prefix(_) | Component::RootDir
            )
        })
    {
        return Err(KomaError::Validation(format!(
            "Changelog path must be a relative path inside the project: {raw}"
        )));
    }
    Ok(project_root.join(rel))
}

/// Reads the version from `source` under `project_root`; `None` when the file or version is missing.
pub fn read_version(project_root: &Path, source: &VersionSource) -> KomaResult<Option<String>> {
    let path = project_root.join(&source.path);
    let Ok(content) = fs::read_to_string(&path) else {
        return Ok(None);
    };
    let capture = |regex: &Regex| {
        regex.captures(&content).map(|caps| {
            caps.get(1)
                .or_else(|| caps.get(0))
                .map(|m| m.as_str().trim().to_string())
                .unwrap_or_default()
        })
    };
    if let Some(pattern) = source.pattern.as_deref().filter(|p| !p.trim().is_empty()) {
        let regex = Regex::new(pattern)
            .map_err(|err| KomaError::Validation(format!("Invalid version pattern: {err}")))?;
        return Ok(capture(&regex).filter(|v| !v.is_empty()));
    }
    let lower = source.path.to_ascii_lowercase();
    let version = if lower.ends_with(".json") {
        serde_json::from_str::<serde_json::Value>(&content)
            .ok()
            .and_then(|json| json.get("version")?.as_str().map(str::to_string))
    } else if lower.ends_with(".toml") {
        capture(&toml_version_regex())
    } else if lower.ends_with(".props") || lower.ends_with(".csproj") {
        capture(&msbuild_version_regex())
    } else {
        capture(&Regex::new(r"\d+\.\d+\.\d+[0-9A-Za-z.+-]*").expect("valid regex"))
    };
    Ok(version.filter(|v| !v.is_empty()))
}

/// The project's current version, when a version file is configured and readable.
pub fn project_version(project_root: &Path, config: &ProjectConfig) -> Option<String> {
    let source = config.version_source.as_ref()?;
    read_version(project_root, source).ok().flatten()
}

fn is_skipped_detect_dir(name: &str) -> bool {
    name.starts_with('.')
        || DETECT_SKIP_DIRS
            .iter()
            .any(|skip| name.eq_ignore_ascii_case(skip))
}

/// Finds a known version file at the project root or up to two folders down, preferring shallower matches.
pub fn detect_version_source(project_root: &Path) -> Option<DetectedVersion> {
    let mut level: Vec<String> = vec![String::new()];
    for depth in 0..=DETECT_MAX_DEPTH {
        for folder in &level {
            for file in DETECTED_FILES {
                let source = VersionSource {
                    path: format!("{folder}{file}"),
                    pattern: None,
                };
                if let Ok(Some(version)) = read_version(project_root, &source) {
                    return Some(DetectedVersion { source, version });
                }
            }
        }
        if depth == DETECT_MAX_DEPTH {
            break;
        }
        let mut next_level: Vec<String> = Vec::new();
        for folder in &level {
            let dir = if folder.is_empty() {
                project_root.to_path_buf()
            } else {
                project_root.join(folder)
            };
            if let Ok(entries) = fs::read_dir(dir) {
                let mut subfolders: Vec<String> = entries
                    .flatten()
                    .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
                    .map(|e| e.file_name().to_string_lossy().to_string())
                    .filter(|name| !is_skipped_detect_dir(name))
                    .collect();
                subfolders.sort();
                next_level.extend(
                    subfolders
                        .into_iter()
                        .map(|name| format!("{folder}{name}/")),
                );
            }
        }
        level = next_level;
    }
    None
}

/// Strips a single leading `v`/`V` and surrounding whitespace from a version string.
pub fn normalize_version(version: &str) -> &str {
    version.trim().trim_start_matches(['v', 'V'])
}

/// Parses `X.Y` or `X.Y.Z` (optional `v` prefix and prerelease suffix) into `(major, minor, patch)`.
pub fn parse_semver_triple(version: &str) -> Option<(u64, u64, u64)> {
    let bare = normalize_version(version)
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    let mut parts = bare.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = match parts.next() {
        Some(p) => p.parse::<u64>().ok()?,
        None => 0,
    };
    Some((major, minor, patch))
}

/// Splits `0.5.0-beta.1` into `0.5.0` and `beta.1`. Only letters start a pre-release, so a date (`2026-10-13`) has none.
fn split_pre_release(version: &str) -> (&str, Option<&str>) {
    match normalize_version(version).split_once('-') {
        Some((core, pre)) if pre.starts_with(|c: char| c.is_ascii_alphabetic()) => {
            (core, Some(pre))
        }
        _ => (normalize_version(version), None),
    }
}

/// Whether `version` comes before its stable version, as `0.5.0-beta.1` does before `0.5.0`.
pub fn is_pre_release(version: &str) -> bool {
    split_pre_release(version).1.is_some()
}

/// Compares versions number by number (`0.1.10` after `0.1.9`, `0.5.0-beta.10` after `0.5.0-beta.9`, and `0.5.0` after
/// all its betas), falling back to text.
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    let numbers = |text: &str| -> Vec<u64> {
        text.split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .filter_map(|p| p.parse().ok())
            .collect()
    };
    let ((core_a, pre_a), (core_b, pre_b)) = (split_pre_release(a), split_pre_release(b));
    let (pa, pb) = (numbers(core_a), numbers(core_b));
    if pa.is_empty() || pb.is_empty() {
        return a.cmp(b);
    }
    pa.cmp(&pb).then_with(|| match (pre_a, pre_b) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(x), Some(y)) => {
            let name = |pre: &str| pre.split('.').next().unwrap_or("").to_owned();
            name(x)
                .cmp(&name(y))
                .then_with(|| numbers(x).cmp(&numbers(y)))
        }
    })
}

/// Returns `true` when the item carries the `breaking-change` label (case-insensitive).
pub fn is_breaking_labels(labels: &[String]) -> bool {
    labels
        .iter()
        .any(|label| label.eq_ignore_ascii_case(LABEL_BREAKING_CHANGE))
}

fn item_group_key<'a>(task_type: &'a str, labels: &[String]) -> &'a str {
    if is_breaking_labels(labels) {
        LABEL_BREAKING_CHANGE
    } else {
        task_type
    }
}

/// Canonical `@fuzen/ui` heading for a group key.
fn category_heading(config: &ProjectConfig, key: &str) -> String {
    match key.to_ascii_lowercase().as_str() {
        "feature" => "Features".to_string(),
        "improvement" => "Improved".to_string(),
        "bug" => "Fixed".to_string(),
        LABEL_BREAKING_CHANGE => "Breaking".to_string(),
        _ => config
            .types
            .iter()
            .find(|t| t.id.eq_ignore_ascii_case(key))
            .map(|t| t.label.clone())
            .unwrap_or_else(|| key.to_string()),
    }
}

/// Canonical display order: Features, Improved, Fixed, Breaking, then other project types.
fn category_rank(config: &ProjectConfig, key: &str) -> usize {
    match key.to_ascii_lowercase().as_str() {
        "feature" => 0,
        "improvement" => 1,
        "bug" => 2,
        LABEL_BREAKING_CHANGE => 3,
        _ => {
            4 + config
                .types
                .iter()
                .position(|t| t.id.eq_ignore_ascii_case(key))
                .unwrap_or(usize::MAX - 4)
        }
    }
}

fn group_and_sort<'a, T>(
    config: &ProjectConfig,
    items: &'a [T],
    key_of: impl Fn(&'a T) -> &'a str,
) -> Vec<(&'a str, Vec<&'a T>)> {
    let mut groups: Vec<(&'a str, Vec<&'a T>)> = Vec::new();
    for item in items {
        let key = key_of(item);
        match groups.iter_mut().find(|(k, _)| k.eq_ignore_ascii_case(key)) {
            Some((_, list)) => list.push(item),
            None => groups.push((key, vec![item])),
        }
    }
    groups.sort_by_key(|(k, _)| category_rank(config, k));
    groups
}

/// Renders only the categorized section body (`### Features`, `### Improved`, `### Fixed`,
/// `### Breaking`, ...) with plain bullets and **no** task IDs or `## version` header.
pub fn render_section_body(config: &ProjectConfig, items: &[ChangelogItem]) -> String {
    if items.is_empty() {
        return String::new();
    }
    let groups = group_and_sort(config, items, |item| {
        item_group_key(&item.task_type, &item.labels)
    });
    let mut out = String::new();
    for (key, list) in groups {
        out.push_str(&format!("### {}\n\n", category_heading(config, key)));
        for item in list {
            let entry = item.entry.trim().replace('\n', " ");
            if let Some(icon) = item
                .icon
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                && !entry.contains("<!-- icon:")
            {
                out.push_str(&format!("- {entry} <!-- icon: {icon} -->\n"));
            } else {
                out.push_str(&format!("- {entry}\n"));
            }
        }
        out.push('\n');
    }
    out.trim_end().to_string()
}

/// Builds user-facing Markdown sections: one `## <version> - <date>` per version (newest first),
/// grouped by canonical `@fuzen/ui` categories with no task IDs.
pub fn render_markdown(
    config: &ProjectConfig,
    items: &[ChangelogItem],
    current_version: Option<&str>,
    today: &str,
) -> String {
    let unreleased = current_version.unwrap_or("Unreleased").to_string();
    let mut by_version: BTreeMap<String, Vec<ChangelogItem>> = BTreeMap::new();
    for item in items {
        let version = item
            .done_version
            .clone()
            .unwrap_or_else(|| unreleased.clone());
        by_version.entry(version).or_default().push(item.clone());
    }
    let mut versions: Vec<String> = by_version.keys().cloned().collect();
    versions.sort_by(|a, b| compare_versions(b, a));

    let mut out = String::new();
    for version in versions {
        let entries = &by_version[&version];
        let date = if Some(version.as_str()) == current_version || version == unreleased {
            today.to_string()
        } else {
            entries
                .iter()
                .filter_map(|i| i.closed_at.as_deref().map(|d| d.chars().take(10).collect()))
                .max()
                .unwrap_or_else(|| today.to_string())
        };
        let body = render_section_body(config, entries);
        if body.is_empty() {
            continue;
        }
        out.push_str(&format!("## {version} - {date}\n\n{body}\n\n"));
    }
    out
}

fn subproject_display_name(config: &ProjectConfig, subproject_id: &str) -> String {
    config
        .subprojects
        .iter()
        .find(|s| s.id.eq_ignore_ascii_case(subproject_id))
        .map(|s| s.name.clone())
        .unwrap_or_else(|| subproject_id.to_string())
}

/// Renders the uncollapsed chronological Dev Ledger for `.tasks/ledger.md` from all Done tasks.
pub fn render_dev_ledger(config: &ProjectConfig, rows: &[StoredTask]) -> String {
    let mut done_rows: Vec<&StoredTask> = rows
        .iter()
        .filter(|row| row.status_group == StatusGroup::Done)
        .collect();
    done_rows.sort_by(|a, b| {
        b.task
            .closed_at
            .cmp(&a.task.closed_at)
            .then_with(|| a.task.id.cmp(&b.task.id))
    });

    let mut out = String::from(
        "# Dev Ledger\n\n<!-- Auto-generated by Koma from .tasks/ — do not edit by hand. -->\n",
    );
    if done_rows.is_empty() {
        return out;
    }

    let mut by_version: BTreeMap<String, Vec<&StoredTask>> = BTreeMap::new();
    for row in done_rows {
        let key = row
            .task
            .done_version
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or("Unversioned")
            .to_string();
        by_version.entry(key).or_default().push(row);
    }

    let mut versions: Vec<String> = by_version.keys().cloned().collect();
    versions.sort_by(|a, b| match (a == "Unversioned", b == "Unversioned") {
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (true, true) => Ordering::Equal,
        (false, false) => compare_versions(b, a),
    });

    for version in versions {
        let entries = &by_version[&version];
        let date = entries
            .iter()
            .filter_map(|row| {
                row.task
                    .closed_at
                    .as_deref()
                    .map(|d| d.chars().take(10).collect::<String>())
            })
            .max();
        match date {
            Some(d) => out.push_str(&format!("\n## {version} - {d}\n\n")),
            None => out.push_str(&format!("\n## {version}\n\n")),
        }

        let groups = group_and_sort(config, entries, |row| {
            item_group_key(&row.task.task_type, &row.task.labels)
        });
        for (key, list) in groups {
            out.push_str(&format!("### {}\n\n", category_heading(config, key)));
            for row in list {
                let raw_entry = row
                    .task
                    .changelog_entry
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let text = raw_entry
                    .unwrap_or_else(|| row.task.title.trim())
                    .replace('\n', " ");
                let sub_prefix = row
                    .task
                    .subproject
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|id| format!("[{}] ", subproject_display_name(config, id)))
                    .unwrap_or_default();
                let internal_suffix = if !row.task.include_in_changelog || raw_entry.is_none() {
                    " *(internal)*"
                } else {
                    ""
                };
                out.push_str(&format!(
                    "- **{}** - {sub_prefix}{text}{internal_suffix}\n",
                    row.task.id
                ));
            }
            out.push('\n');
        }
    }

    format!("{}\n", out.trim_end())
}

/// Lists every `## <version>` section span inside `content` (byte offsets into `content`).
pub fn list_changelog_sections(content: &str) -> Vec<ChangelogSectionSpan> {
    let re = h2_version_regex();
    let mut headers: Vec<(usize, String)> = Vec::new();
    let mut offset = 0usize;
    for chunk in content.split_inclusive('\n') {
        let line = chunk.trim_end_matches(['\r', '\n']);
        if let Some(caps) = re.captures(line) {
            if let Some(version) = caps.get(1).or_else(|| caps.get(2)).map(|m| m.as_str()) {
                headers.push((offset, version.to_string()));
            }
        } else if line.starts_with("## ") {
            // Non-version `## ` heading still terminates the previous version section.
            headers.push((offset, String::new()));
        }
        offset += chunk.len();
    }
    // Handle last line when content has no trailing newline.
    if offset < content.len() {
        let line = content[offset..].trim_end_matches(['\r', '\n']);
        if let Some(caps) = re.captures(line) {
            if let Some(version) = caps.get(1).or_else(|| caps.get(2)).map(|m| m.as_str()) {
                headers.push((offset, version.to_string()));
            }
        } else if line.starts_with("## ") {
            headers.push((offset, String::new()));
        }
    }

    let mut spans = Vec::new();
    for i in 0..headers.len() {
        let (start, ref version) = headers[i];
        if version.is_empty() {
            continue;
        }
        let end = headers
            .get(i + 1)
            .map(|(next_start, _)| *next_start)
            .unwrap_or(content.len());
        spans.push(ChangelogSectionSpan {
            version: version.clone(),
            start,
            end,
        });
    }
    spans
}

/// Returns the sections a stable `target_version` replaces: its own betas, and for a `Minor` (`X.Y.0`) or `Major`
/// (`X.0.0`) also the patches since the previous Minor/Major section. A beta replaces nothing.
pub fn find_collapsible_patch_sections(content: &str, target_version: &str) -> Vec<String> {
    let Some((_, _, target_patch)) = parse_semver_triple(target_version) else {
        return Vec::new();
    };
    if is_pre_release(target_version) {
        return Vec::new();
    }

    let mut collapsible = Vec::new();
    for span in list_changelog_sections(content) {
        if compare_versions(&span.version, target_version) != Ordering::Less {
            continue;
        }
        let Some((_, _, patch)) = parse_semver_triple(&span.version) else {
            continue;
        };
        if is_pre_release(&span.version) || (patch > 0 && target_patch == 0) {
            collapsible.push(span.version);
        } else {
            // Reached the previous stable version, or the previous Minor/Major one.
            break;
        }
    }
    collapsible
}

/// Removes any sections matching `version` or `replace_versions`, then inserts `## {version} - {date}`
/// (if `body` is non-empty) at its SemVer-descending position while preserving the file header and
/// everything outside the replaced range.
pub fn upsert_changelog_section(
    existing: &str,
    version: &str,
    date: &str,
    body: &str,
    replace_versions: &[String],
) -> String {
    let normalized = existing.replace("\r\n", "\n");
    let target_norm = normalize_version(version);
    let replace_norms: Vec<&str> = replace_versions
        .iter()
        .map(|v| normalize_version(v))
        .collect();

    let spans = list_changelog_sections(&normalized);
    let mut removed_any = false;
    let mut kept = String::with_capacity(normalized.len());
    let mut cursor = 0usize;
    for span in &spans {
        let span_norm = normalize_version(&span.version);
        if span_norm.eq_ignore_ascii_case(target_norm)
            || replace_norms
                .iter()
                .any(|r| r.eq_ignore_ascii_case(span_norm))
        {
            kept.push_str(&normalized[cursor..span.start]);
            cursor = span.end;
            removed_any = true;
        }
    }
    kept.push_str(&normalized[cursor..]);

    let trimmed_body = body.trim();
    if trimmed_body.is_empty() {
        if !removed_any {
            return existing.to_string();
        }
        let collapsed = kept.trim_end();
        return if collapsed.is_empty() {
            String::new()
        } else {
            format!("{collapsed}\n")
        };
    }

    let section = format!("## {version} - {date}\n\n{trimmed_body}");
    if kept.trim().is_empty() {
        return format!("# Changelog\n\n{section}\n");
    }

    let remaining_spans = list_changelog_sections(&kept);
    if let Some(insert_before) = remaining_spans
        .iter()
        .find(|span| compare_versions(&span.version, version) == Ordering::Less)
    {
        let prefix = kept[..insert_before.start].trim_end();
        let suffix = kept[insert_before.start..]
            .trim_start_matches('\n')
            .trim_end();
        return format!("{prefix}\n\n{section}\n\n{suffix}\n");
    }

    if let Some(first_h2) = kept.find("\n## ") {
        // Place below all higher versions if target is older than every existing section.
        let prefix = kept.trim_end();
        let _ = first_h2;
        return format!("{prefix}\n\n{section}\n");
    }

    format!("{}\n\n{section}\n", kept.trim_end())
}

/// Inserts a section above the newest one in a changelog (after its title and intro).
pub fn insert_section(existing: &str, section: &str) -> String {
    let section = section.trim_end();
    match existing.find("\n## ") {
        Some(index) => format!(
            "{}\n{section}\n\n{}",
            &existing[..index + 1],
            &existing[index + 1..]
        ),
        None if existing.trim().is_empty() => format!("# Changelog\n\n{section}\n"),
        None => format!("{}\n\n{section}\n", existing.trim_end()),
    }
}

fn row_matches_subproject(row: &StoredTask, filter: Option<&str>) -> bool {
    let Some(target) = filter.map(str::trim).filter(|s| !s.is_empty()) else {
        return true;
    };
    if target.eq_ignore_ascii_case(SUBPROJECT_NONE) {
        return row
            .task
            .subproject
            .as_deref()
            .is_none_or(|s| s.trim().is_empty());
    }
    row.task
        .subproject
        .as_deref()
        .is_some_and(|s| s.eq_ignore_ascii_case(target))
}

fn row_to_changelog_item(row: &StoredTask, fallback_to_title: bool) -> Option<ChangelogItem> {
    let trimmed_entry = row
        .task
        .changelog_entry
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let entry = match (trimmed_entry, fallback_to_title) {
        (Some(e), _) => e.to_string(),
        (None, true) => row.task.title.trim().to_string(),
        (None, false) => return None,
    };
    Some(ChangelogItem {
        id: row.task.id.clone(),
        task_type: row.task.task_type.clone(),
        entry,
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
    /// Reads the project's current version from its version file.
    pub fn project_version(&self, project_uid: &str) -> KomaResult<Option<String>> {
        let project = self.require_project(project_uid)?;
        Ok(project_version(Path::new(&project.path), &project.config))
    }

    /// Finds a known version file in the project.
    pub fn detect_version_source(&self, project_uid: &str) -> KomaResult<Option<DetectedVersion>> {
        let project = self.require_project(project_uid)?;
        Ok(detect_version_source(Path::new(&project.path)))
    }

    /// The changelog or dev ledger preview for tasks in `range`.
    pub fn changelog_preview(
        &self,
        project_uid: &str,
        range: ChangelogRange,
    ) -> KomaResult<ChangelogPreview> {
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let config = &project.config;
        let current_version = project_version(root, config);
        let last_publish = config.changelog_publishes.last();
        let view = range.view.unwrap_or_default();
        let all_history = range.all_history.unwrap_or(false);
        let include_review =
            view == ChangelogViewKind::Changelog && range.include_review.unwrap_or(false);

        let since_version = range
            .since_version
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty());
        let since_date = range
            .since_date
            .as_deref()
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(str::to_string)
            .or_else(|| {
                (!all_history && view == ChangelogViewKind::Changelog && since_version.is_none())
                    .then(|| last_publish.map(|p| p.published_at.clone()))
                    .flatten()
            });

        let rows = self.db().list_project_tasks(&project.uid)?;
        let mut items: Vec<ChangelogItem> = rows
            .iter()
            .filter(|row| match view {
                ChangelogViewKind::Ledger => row.status_group == StatusGroup::Done,
                ChangelogViewKind::Changelog => {
                    row.status_group == StatusGroup::Done
                        || (include_review && row.status_group == StatusGroup::Review)
                }
            })
            .filter(|row| row_matches_subproject(row, range.subproject.as_deref()))
            .filter(|row| view == ChangelogViewKind::Ledger || row.task.include_in_changelog)
            .filter_map(|row| row_to_changelog_item(row, view == ChangelogViewKind::Ledger))
            .filter(|item| {
                if item.status_group == StatusGroup::Review {
                    return true;
                }
                match since_version {
                    Some(since) => item
                        .done_version
                        .as_deref()
                        .is_some_and(|v| compare_versions(v, since) == Ordering::Greater),
                    None => true,
                }
            })
            .filter(|item| {
                if item.status_group == StatusGroup::Review {
                    return true;
                }
                match &since_date {
                    Some(date) => item.closed_at.as_deref().is_some_and(|c| {
                        if date.len() == 10 {
                            &c[..c.len().min(10)] >= date.as_str()
                        } else {
                            c > date.as_str()
                        }
                    }),
                    None => true,
                }
            })
            .collect();
        items.sort_by(|a, b| b.closed_at.cmp(&a.closed_at).then_with(|| a.id.cmp(&b.id)));

        let since = match (since_version, &since_date) {
            (Some(version), _) => Some(version.to_string()),
            (None, Some(date)) => Some(date.chars().take(10).collect()),
            (None, None) => None,
        };
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let markdown = match view {
            ChangelogViewKind::Ledger => {
                let matching_ids: std::collections::HashSet<&str> =
                    items.iter().map(|i| i.id.as_str()).collect();
                let filtered_rows: Vec<StoredTask> = rows
                    .into_iter()
                    .filter(|r| matching_ids.contains(r.task.id.as_str()))
                    .collect();
                render_dev_ledger(config, &filtered_rows)
            }
            ChangelogViewKind::Changelog => {
                render_markdown(config, &items, current_version.as_deref(), &today)
            }
        };

        Ok(ChangelogPreview {
            current_version,
            since,
            items,
            markdown,
        })
    }

    /// Writes the user-facing section into the project's changelog file and remembers the publish.
    pub fn publish_changelog(
        &self,
        project_uid: &str,
        range: ChangelogRange,
    ) -> KomaResult<ChangelogPreview> {
        if range.view == Some(ChangelogViewKind::Ledger) {
            return Err(KomaError::Validation(
                "Cannot publish the dev ledger view into CHANGELOG.md".to_string(),
            ));
        }
        let mut publish_range = range;
        publish_range.include_review = Some(false);
        let preview = self.changelog_preview(project_uid, publish_range)?;
        if preview.items.is_empty() {
            return Err(KomaError::Validation(
                "No completed tasks with an included changelog entry in this range".to_string(),
            ));
        }
        let project = self.require_project(project_uid)?;
        let path = resolve_changelog_path(Path::new(&project.path), &project.config)?;
        let existing = fs::read_to_string(&path).unwrap_or_default();
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let version = preview.current_version.as_deref().unwrap_or("Unreleased");
        let body = render_section_body(&project.config, &preview.items);
        let updated = upsert_changelog_section(&existing, version, &today, &body, &[]);
        atomic_write_string(&path, &updated)?;

        let mut config = project.config.clone();
        config.changelog_publishes.push(ChangelogPublish {
            version: preview.current_version.clone(),
            published_at: now_rfc3339(),
        });
        self.update_project_config(&project.uid, config)?;
        Ok(preview)
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CreateTaskInput, UpdateTaskInput};

    #[test]
    fn versions_compare_numerically_and_sections_insert_above_the_newest() {
        assert_eq!(compare_versions("0.1.10", "0.1.9"), Ordering::Greater);
        assert_eq!(compare_versions("v1.2.0", "1.2.0"), Ordering::Equal);
        assert_eq!(parse_semver_triple("v1.3"), Some((1, 3, 0)));
        let ordered = [
            "0.4.9",
            "0.5.0-beta.1",
            "0.5.0-beta.9",
            "0.5.0-beta.10",
            "0.5.0",
            "0.5.1-beta.1",
        ];
        for pair in ordered.windows(2) {
            assert_eq!(
                compare_versions(pair[0], pair[1]),
                Ordering::Less,
                "{pair:?}"
            );
        }
        assert_eq!(
            compare_versions("2026-10-13", "2026-10-12"),
            Ordering::Greater
        );
        assert!(is_pre_release("v0.5.0-beta.1") && !is_pre_release("2026-10-13"));
    }

    #[test]
    fn a_stable_version_replaces_its_betas() {
        let content = "# Changelog\n\n## 0.5.0-beta.2 - 2027-01-03\n\nB2\n\n## 0.5.0-beta.1 - 2027-01-02\n\nB1\n\n## 0.4.1 - 2027-01-01\n\nP\n\n## 0.4.0 - 2026-12-30\n\nM\n";
        assert_eq!(
            find_collapsible_patch_sections(content, "0.5.0"),
            vec!["0.5.0-beta.2", "0.5.0-beta.1", "0.4.1"]
        );
        assert!(find_collapsible_patch_sections(content, "0.5.0-beta.3").is_empty());
        let patch = content.replace("0.5.0-beta", "0.4.2-beta");
        assert_eq!(
            find_collapsible_patch_sections(&patch, "0.4.2"),
            vec!["0.4.2-beta.2", "0.4.2-beta.1"]
        );
        let existing = "# Changelog\n\nIntro.\n\n## 0.1.0 - 2026-01-01\n\n- Old\n";
        let updated = insert_section(existing, "## 0.2.0 - 2026-02-01\n\n- New\n");
        assert!(updated.find("0.2.0").unwrap() < updated.find("0.1.0").unwrap());
        assert!(updated.starts_with("# Changelog\n\nIntro.\n"));
        assert!(insert_section("", "## 1.0.0\n").starts_with("# Changelog\n\n## 1.0.0"));
    }

    #[test]
    fn collapsible_patches_and_upsert_replace_intermediate_patches_cleanly() {
        let existing = "\
# Changelog

Notes.

## 0.2.3 - 2026-12-03

- Patch 3

## 0.2.2 · 2026-12-02

- Patch 2

## 0.2.1 - 2026-12-01

- Patch 1

## 0.2.0 - 2026-11-20

- Prior minor

## 0.1.5 - 2026-11-01

- Older patch
";
        assert_eq!(
            find_collapsible_patch_sections(existing, "0.2.4"),
            Vec::<String>::new()
        );
        let collapsible = find_collapsible_patch_sections(existing, "0.3.0");
        assert_eq!(collapsible, vec!["0.2.3", "0.2.2", "0.2.1"]);

        let merged = upsert_changelog_section(
            existing,
            "0.3.0",
            "2026-12-20",
            "### Features\n\n- **Rollups** - Merged patch notes.",
            &collapsible,
        );
        assert!(merged.contains("## 0.3.0 - 2026-12-20"));
        assert!(!merged.contains("## 0.2.3"));
        assert!(!merged.contains("## 0.2.2"));
        assert!(!merged.contains("## 0.2.1"));
        assert!(merged.contains("## 0.2.0 - 2026-11-20"));
        assert!(merged.contains("## 0.1.5 - 2026-11-01"));

        // In-place update replaces existing section without duplicating it.
        let edited = upsert_changelog_section(
            &merged,
            "0.3.0",
            "2026-12-20",
            "### Features\n\n- **Rollups** - Updated copy.",
            &[],
        );
        assert_eq!(edited.matches("## 0.3.0").count(), 1);
        assert!(edited.contains("Updated copy."));

        // Removing via empty body drops only that section.
        let removed = upsert_changelog_section(&edited, "0.3.0", "2026-12-20", "", &[]);
        assert!(!removed.contains("## 0.3.0"));
        assert!(removed.contains("## 0.2.0 - 2026-11-20"));
    }

    #[test]
    fn tasks_are_stamped_published_without_ids_and_synced_to_live_ledger() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Kotodama");
        let engine = Engine::open_in_memory().unwrap();
        let koto = engine.init_project(&root, "Kotodama", "KOTO").unwrap();
        fs::create_dir_all(root.join("app")).unwrap();
        fs::write(
            root.join("app/package.json"),
            r#"{"name":"x","version":"0.3.1"}"#,
        )
        .unwrap();

        let detected = engine.detect_version_source(&koto.uid).unwrap().unwrap();
        let mut config = koto.config.clone();
        config.version_source = Some(detected.source);
        engine.update_project_config(&koto.uid, config).unwrap();

        let make = |title: &str,
                    task_type: &str,
                    entry: Option<&str>,
                    include: bool,
                    labels: Vec<&str>| {
            let created = engine
                .create_task(CreateTaskInput {
                    project_uid: koto.uid.clone(),
                    title: title.to_string(),
                    task_type: Some(task_type.to_string()),
                    labels: Some(labels.into_iter().map(str::to_string).collect()),
                    changelog_entry: entry.map(str::to_string),
                    include_in_changelog: Some(include),
                    ..Default::default()
                })
                .unwrap();
            assert_eq!(created.task.created_version.as_deref(), Some("0.3.1"));
            engine
                .update_task(
                    &created.task.id,
                    None,
                    UpdateTaskInput {
                        status: Some("done".to_string()),
                        ..Default::default()
                    },
                )
                .unwrap()
        };

        let feature = make(
            "Gapless",
            "feature",
            Some("**Gapless Playback** - Smooth transitions between tracks."),
            true,
            vec![],
        );
        make("Crash", "bug", Some("No crash on resume."), true, vec![]);
        make(
            "Config migration",
            "improvement",
            Some("Migrated settings key."),
            true,
            vec![LABEL_BREAKING_CHANGE],
        );
        make(
            "Internal refactor",
            "task",
            Some("Cleaned up helper."),
            false,
            vec![],
        );
        make("Chore without entry", "chore", None, true, vec![]);

        // Live ledger preview renders every Done task and task IDs dynamically from SQLite.
        let ledger = engine
            .changelog_preview(
                &koto.uid,
                ChangelogRange {
                    view: Some(ChangelogViewKind::Ledger),
                    ..Default::default()
                },
            )
            .unwrap()
            .markdown;
        assert!(ledger.contains("KOTO-001"));
        assert!(ledger.contains("Internal refactor") || ledger.contains("Cleaned up helper."));
        assert!(ledger.contains("Chore without entry"));
        assert!(ledger.contains("*(internal)*"));
        assert!(!root.join(".tasks/ledger.md").exists());

        let preview = engine
            .changelog_preview(&koto.uid, ChangelogRange::default())
            .unwrap();
        assert_eq!(preview.items.len(), 3);
        let features = preview.markdown.find("### Features").unwrap();
        let fixes = preview.markdown.find("### Fixed").unwrap();
        let breaking = preview.markdown.find("### Breaking").unwrap();
        assert!(features < fixes && fixes < breaking);
        assert!(!preview.markdown.contains("KOTO-"));

        engine
            .publish_changelog(&koto.uid, ChangelogRange::default())
            .unwrap();
        let written = fs::read_to_string(root.join(CHANGELOG_FILE_NAME)).unwrap();
        assert!(written.starts_with("# Changelog\n\n## 0.3.1"));
        assert!(!written.contains("Cleaned up helper."));
        assert!(
            engine
                .changelog_preview(&koto.uid, ChangelogRange::default())
                .unwrap()
                .items
                .is_empty()
        );

        // Ledger preview returns all 5 Done tasks regardless of publish or opt-out.
        let ledger_preview = engine
            .changelog_preview(
                &koto.uid,
                ChangelogRange {
                    view: Some(ChangelogViewKind::Ledger),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(ledger_preview.items.len(), 5);

        // Reopening removes the task from the ledger view and clears done_version.
        let reopened = engine
            .update_task(
                &feature.task.id,
                None,
                UpdateTaskInput {
                    status: Some("pending".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(reopened.task.done_version, None);
        let ledger_after = engine
            .changelog_preview(
                &koto.uid,
                ChangelogRange {
                    view: Some(ChangelogViewKind::Ledger),
                    ..Default::default()
                },
            )
            .unwrap()
            .markdown;
        assert!(!ledger_after.contains(&feature.task.id));
    }

    #[test]
    fn custom_changelog_path_writes_target_and_rejects_traversal() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Kotodama");
        let engine = Engine::open_in_memory().unwrap();
        let project = engine.init_project(&root, "Kotodama", "KOTO").unwrap();
        let mut config = project.config.clone();
        config.changelog_path = Some("../escape.md".to_string());
        assert!(
            engine
                .update_project_config(&project.uid, config.clone())
                .is_err()
        );

        config.changelog_path = Some("DOCUMENTATION/User/Changelog.md".to_string());
        engine.update_project_config(&project.uid, config).unwrap();
        let t = engine
            .create_task(CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "User guide".to_string(),
                status: Some("done".to_string()),
                changelog_entry: Some("**User Guide** - Added manual link.".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert!(t.status_group == StatusGroup::Done);
        engine
            .publish_changelog(&project.uid, ChangelogRange::default())
            .unwrap();
        assert!(root.join("DOCUMENTATION/User/Changelog.md").is_file());
        assert!(!root.join("CHANGELOG.md").exists());
    }

    #[test]
    fn detect_version_source_walks_up_to_two_folders_with_depth_priority_and_skips() {
        let temp = TempDir::new().unwrap();

        // Skipped folders are ignored even when containing valid manifests.
        let skipped = temp.path().join("skipped");
        for rel in [
            "node_modules/pkg/package.json",
            "dist/app/package.json",
            ".venv/pkg/pyproject.toml",
            "android/app/package.json",
        ] {
            let full = skipped.join(rel);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            let content = if rel.ends_with(".toml") {
                "[project]\nversion = \"9.9.9\"\n"
            } else {
                r#"{"version":"9.9.9"}"#
            };
            fs::write(full, content).unwrap();
        }
        assert!(detect_version_source(&skipped).is_none());

        // Depth-2 detection works (e.g. kotodama/frontend/package.json).
        let nested = temp.path().join("nested");
        fs::create_dir_all(nested.join("kotodama/frontend")).unwrap();
        fs::write(
            nested.join("kotodama/frontend/package.json"),
            r#"{"name":"frontend","version":"1.4.1"}"#,
        )
        .unwrap();
        let found = detect_version_source(&nested).unwrap();
        assert_eq!(found.source.path, "kotodama/frontend/package.json");
        assert_eq!(found.version, "1.4.1");

        // Depth 1 beats depth 2.
        fs::create_dir_all(nested.join("app")).unwrap();
        fs::write(nested.join("app/package.json"), r#"{"version":"0.5.0"}"#).unwrap();
        let found = detect_version_source(&nested).unwrap();
        assert_eq!(found.source.path, "app/package.json");
        assert_eq!(found.version, "0.5.0");

        // Depth 0 beats depth 1.
        fs::write(nested.join("package.json"), r#"{"version":"1.0.0"}"#).unwrap();
        let found = detect_version_source(&nested).unwrap();
        assert_eq!(found.source.path, "package.json");
        assert_eq!(found.version, "1.0.0");
    }

    #[test]
    fn detect_and_read_msbuild_directory_build_props_version() {
        let temp = TempDir::new().unwrap();
        let props = r#"<Project>
  <PropertyGroup>
    <TargetFramework>net10.0-windows10.0.26100.0</TargetFramework>
    <Version>0.4.0</Version>
  </PropertyGroup>
</Project>
"#;
        fs::write(temp.path().join("Directory.Build.props"), props).unwrap();
        let found = detect_version_source(temp.path()).unwrap();
        assert_eq!(found.source.path, "Directory.Build.props");
        assert_eq!(found.version, "0.4.0");
        assert_eq!(
            read_version(temp.path(), &found.source).unwrap().as_deref(),
            Some("0.4.0")
        );
    }

    #[test]
    fn changelog_icon_validation_and_emission_keep_ledger_plain() {
        use crate::model::normalize_changelog_icon;

        assert_eq!(
            normalize_changelog_icon("  App-Window ").unwrap(),
            Some("app-window".to_string())
        );
        assert_eq!(
            normalize_changelog_icon("link-2").unwrap(),
            Some("link-2".to_string())
        );
        assert_eq!(normalize_changelog_icon("   ").unwrap(), None);
        for bad in ["bad_icon", "-leading", "trailing-", "a--b", "has space"] {
            assert!(
                normalize_changelog_icon(bad).is_err(),
                "expected invalid slug: {bad}"
            );
        }

        let dir = TempDir::new().unwrap();
        let root = dir.path().join("proj");
        let engine = Engine::open_in_memory().unwrap();
        let project = engine.init_project(&root, "Icons", "ICN").unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "Add icon".to_string(),
                status: Some("done".to_string()),
                changelog_entry: Some("**Icons** - Added entry icons.".to_string()),
                changelog_icon: Some("App-Window".to_string()),
                ..Default::default()
            })
            .unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "Already annotated".to_string(),
                status: Some("done".to_string()),
                changelog_entry: Some(
                    "**Custom** - Kept inline icon. <!-- icon: shield -->".to_string(),
                ),
                changelog_icon: Some("eye-off".to_string()),
                ..Default::default()
            })
            .unwrap();

        let preview = engine
            .changelog_preview(&project.uid, ChangelogRange::default())
            .unwrap();
        assert!(
            preview
                .markdown
                .contains("- **Icons** - Added entry icons. <!-- icon: app-window -->")
        );
        assert!(
            preview
                .markdown
                .contains("- **Custom** - Kept inline icon. <!-- icon: shield -->")
        );
        assert!(!preview.markdown.contains("eye-off"));

        let ledger = engine
            .changelog_preview(
                &project.uid,
                ChangelogRange {
                    view: Some(ChangelogViewKind::Ledger),
                    ..Default::default()
                },
            )
            .unwrap()
            .markdown;
        assert!(!ledger.contains("<!-- icon: app-window -->"));
        assert!(!ledger.contains("eye-off"));
    }
}
