//! Changelog Helper: reads the project's version from its version file, stamps it on tasks when
//! they are created and done, and builds or writes a changelog section from the Changelog Entry
//! of tasks completed in a range (since the last publish by default).

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use regex::Regex;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::model::{ChangelogPublish, ProjectConfig, StatusGroup, VersionSource};

/// File the publish writes into, at the project root.
pub const CHANGELOG_FILE_NAME: &str = "CHANGELOG.md";
/// Version files tried, in order, when detecting (the root first, then one folder down).
const DETECTED_FILES: [&str; 3] = ["package.json", "Cargo.toml", "pyproject.toml"];

/// Which completed tasks to include. Empty means everything done since the last publish.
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
}

/// One task's line in the changelog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChangelogItem {
    pub id: String,
    pub task_type: String,
    pub entry: String,
    pub done_version: Option<String>,
    pub closed_at: Option<String>,
}

/// The changelog section a publish would write, with the entries it came from.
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

fn toml_version_regex() -> Regex {
    Regex::new(r#"(?m)^\s*version\s*=\s*"([^"]+)""#).expect("valid regex")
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

/// Finds a known version file at the project root or one folder down.
pub fn detect_version_source(project_root: &Path) -> Option<DetectedVersion> {
    let mut folders = vec![String::new()];
    if let Ok(entries) = fs::read_dir(project_root) {
        let mut subfolders: Vec<String> = entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|name| !name.starts_with('.') && name != "node_modules" && name != "target")
            .collect();
        subfolders.sort();
        folders.extend(subfolders.into_iter().map(|name| format!("{name}/")));
    }
    for folder in folders {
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
    None
}

/// Compares versions number by number (`0.1.10` after `0.1.9`), falling back to text.
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    let parts = |v: &str| -> Vec<u64> {
        v.trim_start_matches(['v', 'V'])
            .split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .filter_map(|p| p.parse().ok())
            .collect()
    };
    let (pa, pb) = (parts(a), parts(b));
    if pa.is_empty() || pb.is_empty() {
        return a.cmp(b);
    }
    pa.cmp(&pb)
}

/// Heading for a type's group: Features, Improvements and Fixes for the standard types.
fn type_heading(config: &ProjectConfig, type_id: &str) -> String {
    match type_id.to_ascii_lowercase().as_str() {
        "feature" => "Features".to_string(),
        "improvement" => "Improvements".to_string(),
        "bug" => "Fixes".to_string(),
        _ => config
            .types
            .iter()
            .find(|t| t.id.eq_ignore_ascii_case(type_id))
            .map(|t| t.label.clone())
            .unwrap_or_else(|| type_id.to_string()),
    }
}

/// Order of type groups: Features, Improvements, Fixes, then the project's other types in order.
fn type_rank(config: &ProjectConfig, type_id: &str) -> usize {
    match type_id.to_ascii_lowercase().as_str() {
        "feature" => 0,
        "improvement" => 1,
        "bug" => 2,
        _ => {
            3 + config
                .types
                .iter()
                .position(|t| t.id.eq_ignore_ascii_case(type_id))
                .unwrap_or(usize::MAX - 3)
        }
    }
}

/// Builds the Markdown: one section per version (newest first), grouped by type. Entries name
/// their task (`- KOMA-012. …`) when the existing changelog already does.
pub fn render_markdown(
    config: &ProjectConfig,
    items: &[ChangelogItem],
    current_version: Option<&str>,
    today: &str,
    with_ids: bool,
) -> String {
    let unreleased = current_version.unwrap_or("Unreleased").to_string();
    let mut by_version: BTreeMap<String, Vec<&ChangelogItem>> = BTreeMap::new();
    for item in items {
        let version = item
            .done_version
            .clone()
            .unwrap_or_else(|| unreleased.clone());
        by_version.entry(version).or_default().push(item);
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
        out.push_str(&format!("## {version} - {date}\n\n"));
        let mut groups: Vec<(&str, Vec<&&ChangelogItem>)> = Vec::new();
        for item in entries {
            match groups
                .iter_mut()
                .find(|(t, _)| t.eq_ignore_ascii_case(&item.task_type))
            {
                Some((_, list)) => list.push(item),
                None => groups.push((item.task_type.as_str(), vec![item])),
            }
        }
        groups.sort_by_key(|(t, _)| type_rank(config, t));
        for (task_type, list) in groups {
            out.push_str(&format!("### {}\n\n", type_heading(config, task_type)));
            for item in list {
                let entry = item.entry.trim().replace('\n', " ");
                if with_ids {
                    out.push_str(&format!("- {}. {entry}\n", item.id));
                } else {
                    out.push_str(&format!("- {entry}\n"));
                }
            }
            out.push('\n');
        }
    }
    out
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

fn existing_uses_ids(existing: &str, prefix: &str) -> bool {
    let needle = format!("- {prefix}-");
    existing
        .lines()
        .any(|line| line.trim_start().starts_with(&needle))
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

    /// The changelog section for completed tasks with an entry in `range`.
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
                (since_version.is_none())
                    .then(|| last_publish.map(|p| p.published_at.clone()))
                    .flatten()
            });

        let mut items: Vec<ChangelogItem> = self
            .db()
            .list_project_tasks(&project.uid)?
            .into_iter()
            .filter(|row| row.status_group == StatusGroup::Done)
            .filter_map(|row| {
                let entry = row.task.changelog_entry.clone()?;
                if entry.trim().is_empty() {
                    return None;
                }
                Some(ChangelogItem {
                    id: row.task.id.clone(),
                    task_type: row.task.task_type.clone(),
                    entry,
                    done_version: row.task.done_version.clone(),
                    closed_at: row.task.closed_at.clone(),
                })
            })
            .filter(|item| match since_version {
                Some(since) => item
                    .done_version
                    .as_deref()
                    .is_some_and(|v| compare_versions(v, since) == Ordering::Greater),
                None => true,
            })
            .filter(|item| match &since_date {
                Some(date) => item.closed_at.as_deref().is_some_and(|c| {
                    if date.len() == 10 {
                        &c[..c.len().min(10)] >= date.as_str()
                    } else {
                        c > date.as_str()
                    }
                }),
                None => true,
            })
            .collect();
        items.sort_by(|a, b| b.closed_at.cmp(&a.closed_at));

        let since = match (since_version, &since_date) {
            (Some(version), _) => Some(version.to_string()),
            (None, Some(date)) => Some(date.chars().take(10).collect()),
            (None, None) => None,
        };
        let existing = fs::read_to_string(root.join(CHANGELOG_FILE_NAME)).unwrap_or_default();
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let markdown = render_markdown(
            config,
            &items,
            current_version.as_deref(),
            &today,
            existing_uses_ids(&existing, &config.prefix),
        );
        Ok(ChangelogPreview {
            current_version,
            since,
            items,
            markdown,
        })
    }

    /// Writes the section into the project's CHANGELOG.md and remembers the publish.
    pub fn publish_changelog(
        &self,
        project_uid: &str,
        range: ChangelogRange,
    ) -> KomaResult<ChangelogPreview> {
        let preview = self.changelog_preview(project_uid, range)?;
        if preview.items.is_empty() {
            return Err(KomaError::Validation(
                "No completed tasks with a changelog entry in this range".to_string(),
            ));
        }
        let project = self.require_project(project_uid)?;
        let path = Path::new(&project.path).join(CHANGELOG_FILE_NAME);
        let existing = fs::read_to_string(&path).unwrap_or_default();
        fs::write(&path, insert_section(&existing, &preview.markdown))?;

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
        let existing = "# Changelog\n\nIntro.\n\n## 0.1.0 - 2026-01-01\n\n- Old\n";
        let updated = insert_section(existing, "## 0.2.0 - 2026-02-01\n\n- New\n");
        assert!(updated.find("0.2.0").unwrap() < updated.find("0.1.0").unwrap());
        assert!(updated.starts_with("# Changelog\n\nIntro.\n"));
        assert!(insert_section("", "## 1.0.0\n").starts_with("# Changelog\n\n## 1.0.0"));
    }

    #[test]
    fn tasks_are_stamped_and_published_since_the_last_publish() {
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
        assert_eq!(detected.source.path, "app/package.json");
        assert_eq!(detected.version, "0.3.1");
        let mut config = koto.config.clone();
        config.version_source = Some(detected.source);
        engine.update_project_config(&koto.uid, config).unwrap();

        let make = |title: &str, task_type: &str, entry: Option<&str>| {
            let created = engine
                .create_task(CreateTaskInput {
                    project_uid: koto.uid.clone(),
                    title: title.to_string(),
                    task_type: Some(task_type.to_string()),
                    changelog_entry: entry.map(str::to_string),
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
        let feature = make("Gapless", "feature", Some("Gapless playback."));
        assert_eq!(feature.task.done_version.as_deref(), Some("0.3.1"));
        make("Crash", "bug", Some("No crash on resume."));
        make("Chore", "task", None);

        let preview = engine
            .changelog_preview(&koto.uid, ChangelogRange::default())
            .unwrap();
        assert_eq!(preview.items.len(), 2);
        let features = preview.markdown.find("### Features").unwrap();
        let fixes = preview.markdown.find("### Fixes").unwrap();
        assert!(preview.markdown.starts_with("## 0.3.1 - "));
        assert!(features < fixes);
        assert!(preview.markdown.contains("- Gapless playback.\n"));

        engine
            .publish_changelog(&koto.uid, ChangelogRange::default())
            .unwrap();
        let written = fs::read_to_string(root.join(CHANGELOG_FILE_NAME)).unwrap();
        assert!(written.starts_with("# Changelog\n\n## 0.3.1"));
        // Everything is published, so the next default range is empty.
        assert!(
            engine
                .changelog_preview(&koto.uid, ChangelogRange::default())
                .unwrap()
                .items
                .is_empty()
        );
        let by_version = engine
            .changelog_preview(
                &koto.uid,
                ChangelogRange {
                    since_version: Some("0.3.0".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(by_version.items.len(), 2);

        // Reopening clears the done version.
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
    }
}
