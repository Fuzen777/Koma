//! "Similar tasks": one lookup shared by New Task, MCP/CLI create, the drawer and the duplicates
//! audit. FTS5 finds candidates by title and description words; a title-word overlap score keeps
//! only real look-alikes. Pairs linked as Related or marked Not a Duplicate are never suggested.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::StoredTask;
use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::id::normalize_lookup_key;
use crate::model::{StatusGroup, Task, TaskPreview};

/// Default number of suggestions.
pub const DEFAULT_SIMILAR_LIMIT: u32 = 5;
/// Minimum score for a suggestion (share of the query's title words found in the candidate).
const MIN_SCORE: f64 = 0.5;
/// FTS candidates examined before scoring.
const CANDIDATE_POOL: u32 = 60;
/// Words carrying no meaning for matching.
const STOP_WORDS: [&str; 24] = [
    "the", "and", "for", "with", "from", "that", "this", "into", "when", "then", "than", "are",
    "was", "not", "but", "all", "any", "can", "has", "have", "its", "our", "you", "your",
];

/// What to compare against: a title (required) and optional description.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SimilarTasksQuery {
    pub title: String,
    #[serde(default)]
    #[ts(optional)]
    pub description: Option<String>,
    /// Project searched first; other projects follow.
    #[serde(default)]
    #[ts(optional)]
    pub project_uid: Option<String>,
    /// Task the suggestions are for (left out, with its Related and Not a Duplicate links).
    #[serde(default)]
    #[ts(optional)]
    pub exclude_id: Option<String>,
    /// Only look inside `project_uid`.
    #[serde(default)]
    #[ts(optional)]
    pub same_project_only: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub limit: Option<u32>,
}

/// One suggestion: the task's preview and how closely its title matches (0 to 1).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SimilarTask {
    pub task: TaskPreview,
    pub score: f64,
}

/// A suspected duplicate pair found by the project-wide audit.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DuplicatePair {
    pub first: TaskPreview,
    pub second: TaskPreview,
    pub score: f64,
}

/// Lowercase meaningful words (three characters or more, no stop words), in order, without repeats.
pub fn meaningful_words(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    text.split(|ch: char| !ch.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|word| word.chars().count() >= 3 && !STOP_WORDS.contains(&word.as_str()))
        .filter(|word| seen.insert(word.clone()))
        .collect()
}

/// Share of the query's title words that also appear in the candidate's title (prefix match, so
/// "sorting" meets "sort").
pub fn title_overlap(query_words: &[String], candidate_title: &str) -> f64 {
    if query_words.is_empty() {
        return 0.0;
    }
    let candidate = meaningful_words(candidate_title);
    let shared = query_words
        .iter()
        .filter(|q| {
            candidate
                .iter()
                .any(|c| c.starts_with(q.as_str()) || q.starts_with(c.as_str()))
        })
        .count();
    shared as f64 / query_words.len() as f64
}

fn fts_expression(words: &[String]) -> Option<String> {
    if words.is_empty() {
        return None;
    }
    let terms: Vec<String> = words.iter().map(|w| format!("\"{w}\"*")).collect();
    Some(format!("{{title description}} : ({})", terms.join(" OR ")))
}

fn same_id(a: &str, b: &str) -> bool {
    match (normalize_lookup_key(a), normalize_lookup_key(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => a.eq_ignore_ascii_case(b),
    }
}

/// Whether two tasks are linked as Related or marked Not a Duplicate (on either side).
pub fn pair_is_settled(a: &Task, b: &Task) -> bool {
    let lists = |from: &Task, to: &Task| {
        from.related
            .iter()
            .chain(&from.not_duplicates)
            .any(|id| same_id(id, &to.id) || to.aliases.iter().any(|alias| same_id(id, alias)))
    };
    lists(a, b) || lists(b, a)
}

impl Engine {
    /// Ranked look-alikes for a title (and description): same project first, open before done.
    pub fn similar_tasks(&self, query: SimilarTasksQuery) -> KomaResult<Vec<SimilarTask>> {
        let words = meaningful_words(&query.title);
        let Some(expression) = fts_expression(&words) else {
            return Ok(Vec::new());
        };
        let excluded = match &query.exclude_id {
            Some(id) => Some(self.get_task(id, query.project_uid.as_deref())?.task),
            None => None,
        };
        let same_only = query.same_project_only.unwrap_or(false);
        if same_only && query.project_uid.is_none() {
            return Err(KomaError::Validation(
                "same_project_only needs a project".to_string(),
            ));
        }

        let candidates = self.db().fts_candidates(&expression, CANDIDATE_POOL)?;
        let mut scored: Vec<(StoredTask, f64)> = candidates
            .into_iter()
            .filter(|row| {
                !same_only || query.project_uid.as_deref() == Some(row.project_uid.as_str())
            })
            .filter(|row| match &excluded {
                Some(task) => !same_id(&row.task.id, &task.id) && !pair_is_settled(task, &row.task),
                None => true,
            })
            .map(|row| {
                let score = title_overlap(&words, &row.task.title);
                (row, score)
            })
            .filter(|(_, score)| *score >= MIN_SCORE)
            .collect();

        let home = query.project_uid.clone();
        scored.sort_by(|(a, sa), (b, sb)| {
            let rank = |row: &StoredTask| {
                (
                    home.as_deref() != Some(row.project_uid.as_str()),
                    row.status_group == StatusGroup::Done,
                )
            };
            rank(a)
                .cmp(&rank(b))
                .then(sb.partial_cmp(sa).unwrap_or(std::cmp::Ordering::Equal))
        });
        scored.truncate(query.limit.unwrap_or(DEFAULT_SIMILAR_LIMIT) as usize);

        scored
            .into_iter()
            .map(|(row, score)| {
                Ok(SimilarTask {
                    task: self.preview_of(&row)?,
                    score: (score * 100.0).round() / 100.0,
                })
            })
            .collect()
    }

    /// Project-wide scan for suspected duplicate pairs among open tasks, most alike first.
    pub fn find_duplicates(&self, project_uid: &str) -> KomaResult<Vec<DuplicatePair>> {
        let project = self.require_project(project_uid)?;
        let open: Vec<StoredTask> = self
            .db()
            .list_project_tasks(&project.uid)?
            .into_iter()
            .filter(|row| row.status_group != StatusGroup::Done)
            .collect();
        let mut seen: HashSet<(String, String)> = HashSet::new();
        let mut pairs = Vec::new();
        for row in &open {
            let matches = self.similar_tasks(SimilarTasksQuery {
                title: row.task.title.clone(),
                project_uid: Some(project.uid.clone()),
                exclude_id: Some(row.task.id.clone()),
                same_project_only: Some(true),
                limit: Some(10),
                ..Default::default()
            })?;
            for found in matches {
                if found.task.status_group == StatusGroup::Done {
                    continue;
                }
                let key = if row.task.id < found.task.id {
                    (row.task.id.clone(), found.task.id.clone())
                } else {
                    (found.task.id.clone(), row.task.id.clone())
                };
                if seen.insert(key) {
                    pairs.push(DuplicatePair {
                        first: self.preview_of(row)?,
                        second: found.task,
                        score: found.score,
                    });
                }
            }
        }
        pairs.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Ok(pairs)
    }

    /// Records that two tasks are not duplicates, so neither is suggested for the other again.
    pub fn dismiss_duplicate(
        &self,
        id_or_alias: &str,
        other_id: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<crate::model::TaskRecord> {
        let _guard = self.lock_io()?;
        let row = self
            .db()
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
        let other = self
            .db()
            .find_task_by_id_or_alias(other_id, None)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{other_id}' not found")))?;
        let project = self.require_project(&row.project_uid)?;
        let mut task = row.task.clone();
        if !pair_is_settled(&task, &other.task) {
            task.not_duplicates.push(other.task.id.clone());
            task.updated_at = crate::engine::now_rfc3339();
            task.validate()?;
            self.persist_task_mutation(&project, &row, &task, row.status_group)?;
        }
        self.get_task(&task.id, Some(&project.uid))
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CreateTaskInput, UpdateTaskInput};

    #[test]
    fn words_and_overlap_ignore_noise() {
        assert_eq!(
            meaningful_words("Add the Sort-By menu to the board"),
            vec!["add", "sort", "menu", "board"]
        );
        let words = meaningful_words("Sorting board cards");
        assert!(title_overlap(&words, "Sort the board by priority") > 0.6);
        assert!(title_overlap(&words, "Export settings") < 0.1);
    }

    #[test]
    fn suggestions_rank_open_same_project_tasks_and_skip_settled_pairs() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koto = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        let tsun = engine
            .init_project(&temp.path().join("Tsundoku"), "Tsundoku", "TSUN")
            .unwrap();
        let create = |project: &str, title: &str| {
            engine
                .create_task(CreateTaskInput {
                    project_uid: project.to_string(),
                    title: title.to_string(),
                    ..Default::default()
                })
                .unwrap()
        };
        let a = create(&koto.uid, "Gapless playback between album tracks");
        let b = create(&koto.uid, "Gapless playback stutters between tracks");
        let other = create(&tsun.uid, "Gapless playback for audiobooks tracks");
        create(&koto.uid, "Export settings to JSON");
        let done = create(&koto.uid, "Gapless playback tracks prototype");
        engine
            .update_task(
                &done.task.id,
                None,
                UpdateTaskInput {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let found = engine
            .similar_tasks(SimilarTasksQuery {
                title: "Gapless playback between tracks".to_string(),
                project_uid: Some(koto.uid.clone()),
                ..Default::default()
            })
            .unwrap();
        let ids: Vec<&str> = found.iter().map(|s| s.task.id.as_str()).collect();
        assert_eq!(ids[..2], [a.task.id.as_str(), b.task.id.as_str()]);
        assert_eq!(ids[2], done.task.id);
        assert_eq!(ids[3], other.task.id);
        assert!(!ids.contains(&"KOTO-003"));

        let pairs = engine.find_duplicates(&koto.uid).unwrap();
        assert_eq!(pairs.len(), 1);
        assert_eq!(pairs[0].first.id, a.task.id);

        engine
            .dismiss_duplicate(&a.task.id, &b.task.id, None)
            .unwrap();
        assert!(engine.find_duplicates(&koto.uid).unwrap().is_empty());
        let for_a = engine
            .similar_tasks(SimilarTasksQuery {
                title: a.task.title.clone(),
                project_uid: Some(koto.uid.clone()),
                exclude_id: Some(a.task.id.clone()),
                ..Default::default()
            })
            .unwrap();
        assert!(for_a.iter().all(|s| s.task.id != b.task.id));
    }
}
