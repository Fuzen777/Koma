//! GitHub Issues sync through the `gh` command already signed in on this PC (Koma never sees a
//! token). Open issues are pulled into Triage; a task goes to GitHub only when the user publishes
//! it. Linked tasks sync title, description and open/closed state both ways, latest edit winning,
//! with the losing version kept in a comment. Issue comments are mirrored read-only.

use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::model::{
    AddCommentInput, AuthorType, CreateTaskInput, ProjectConfig, StatusGroup, Task, TaskRecord,
    UpdateTaskInput,
};
use crate::synced_tasks::SharedField;

/// Author name of the notices sync writes.
pub const SYNC_AUTHOR: &str = "GitHub Sync";

/// A project's GitHub Issues settings; absent means the integration is off.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GithubSettings {
    /// `owner/name`.
    pub repo: String,
    /// Pull on launch and every few minutes instead of only from Sync.
    #[serde(default)]
    pub auto: bool,
}

/// The issue a task is linked to, with what both sides looked like at the last sync.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GithubLink {
    #[ts(type = "number")]
    pub number: u64,
    pub url: String,
    pub synced_at: String,
    pub synced_title: String,
    pub synced_body: String,
    pub synced_closed: bool,
}

/// A comment from the linked issue, shown apart from Koma comments.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GithubComment {
    #[ts(type = "number")]
    pub id: u64,
    pub author: String,
    pub body: String,
    pub created_at: String,
    pub url: String,
}

/// What one sync did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GithubSyncReport {
    pub imported: Vec<String>,
    pub updated_tasks: Vec<String>,
    #[ts(type = "Array<number>")]
    pub updated_issues: Vec<u64>,
    pub conflicts: Vec<String>,
}

/// Whether `gh` can be used, with a message for the UI when it cannot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GhStatus {
    pub available: bool,
    pub message: Option<String>,
}

/// Runs `gh` with arguments and optional stdin, returning stdout. Swappable for tests.
pub trait GhRunner: Send + Sync {
    fn run(&self, args: &[String], stdin: Option<&str>) -> KomaResult<String>;
}

/// The real `gh` on PATH.
pub struct SystemGh;

impl GhRunner for SystemGh {
    fn run(&self, args: &[String], stdin: Option<&str>) -> KomaResult<String> {
        let mut command = Command::new("gh");
        command
            .args(args)
            .stdin(if stdin.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn().map_err(|_| {
            KomaError::Validation(
                "The GitHub CLI (gh) was not found. Install it, then run gh auth login."
                    .to_string(),
            )
        })?;
        if let (Some(input), Some(mut pipe)) = (stdin, child.stdin.take()) {
            use std::io::Write;
            pipe.write_all(input.as_bytes())?;
        }
        let output = child.wait_with_output()?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(KomaError::Validation(format!("gh failed: {err}")));
        }
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }
}

/// `owner/name` from a GitHub remote URL (https or ssh), if it is one.
pub fn repo_from_remote(url: &str) -> Option<String> {
    let url = url.trim().trim_end_matches('/').trim_end_matches(".git");
    let rest = url
        .strip_prefix("https://github.com/")
        .or_else(|| url.strip_prefix("http://github.com/"))
        .or_else(|| url.strip_prefix("git@github.com:"))
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))?;
    let mut parts = rest.split('/');
    let (owner, name) = (parts.next()?, parts.next()?);
    (!owner.is_empty() && !name.is_empty() && parts.next().is_none())
        .then(|| format!("{owner}/{name}"))
}

/// The `origin` remote's GitHub repository, read from `.git/config`.
pub fn detect_repo(project_root: &Path) -> Option<String> {
    let config = fs::read_to_string(project_root.join(".git").join("config")).ok()?;
    let mut in_origin = false;
    for line in config.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_origin = line == "[remote \"origin\"]";
        } else if in_origin && let Some(url) = line.strip_prefix("url") {
            return repo_from_remote(url.trim_start().trim_start_matches('='));
        }
    }
    None
}

fn validate_repo(repo: &str) -> KomaResult<()> {
    let ok = repo.split('/').count() == 2
        && repo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'));
    if ok {
        Ok(())
    } else {
        Err(KomaError::Validation(format!(
            "'{repo}' is not a GitHub repository (owner/name)"
        )))
    }
}

/// Picks a project type from issue labels (bug, enhancement/feature, documentation).
pub fn guess_type(config: &ProjectConfig, labels: &[String]) -> Option<String> {
    let has_type = |id: &str| config.types.iter().any(|t| t.id.eq_ignore_ascii_case(id));
    for label in labels {
        let label = label.to_ascii_lowercase();
        let candidate = if label.contains("bug") {
            "bug"
        } else if label.contains("enhancement") || label.contains("feature") {
            "feature"
        } else if label.contains("doc") {
            "docs"
        } else {
            continue;
        };
        if has_type(candidate) {
            return Some(candidate.to_string());
        }
    }
    None
}

/// An issue as Koma reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Issue {
    number: u64,
    url: String,
    title: String,
    body: String,
    closed: bool,
    updated_at: String,
    labels: Vec<String>,
}

fn parse_issue(value: &Value) -> Option<Issue> {
    if value.get("pull_request").is_some() {
        return None;
    }
    Some(Issue {
        number: value.get("number")?.as_u64()?,
        url: value.get("html_url")?.as_str()?.to_string(),
        title: value.get("title")?.as_str()?.to_string(),
        body: value
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .replace("\r\n", "\n"),
        closed: value.get("state").and_then(Value::as_str) == Some("closed"),
        updated_at: value
            .get("updated_at")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        labels: value
            .get("labels")
            .and_then(Value::as_array)
            .map(|labels| {
                labels
                    .iter()
                    .filter_map(|l| l.get("name").and_then(Value::as_str).map(str::to_string))
                    .collect()
            })
            .unwrap_or_default(),
    })
}

/// `gh api --paginate` prints one JSON array per page; joins them.
fn parse_pages(text: &str) -> KomaResult<Vec<Value>> {
    let mut items = Vec::new();
    for page in serde_json::Deserializer::from_str(text).into_iter::<Value>() {
        match page? {
            Value::Array(values) => items.extend(values),
            other => items.push(other),
        }
    }
    Ok(items)
}

struct Gh<'a> {
    runner: &'a dyn GhRunner,
    repo: &'a str,
}

impl Gh<'_> {
    fn api(&self, path: &str, method: &str, body: Option<Value>) -> KomaResult<String> {
        let mut args = vec![
            "api".to_string(),
            format!("repos/{}/{path}", self.repo),
            "-X".to_string(),
            method.to_string(),
        ];
        let input = body.map(|b| b.to_string());
        if input.is_some() {
            args.extend(["--input".to_string(), "-".to_string()]);
        }
        if method == "GET" {
            args.push("--paginate".to_string());
        }
        self.runner.run(&args, input.as_deref())
    }

    fn issues(&self) -> KomaResult<Vec<Issue>> {
        let text = self.api("issues?state=all&per_page=100", "GET", None)?;
        Ok(parse_pages(&text)?.iter().filter_map(parse_issue).collect())
    }

    fn issue(&self, number: u64) -> KomaResult<Issue> {
        let text = self.api(&format!("issues/{number}"), "GET", None)?;
        parse_pages(&text)?
            .first()
            .and_then(parse_issue)
            .ok_or_else(|| KomaError::NotFound(format!("Issue #{number} not found")))
    }

    fn create(&self, title: &str, body: &str) -> KomaResult<Issue> {
        let text = self.api(
            "issues",
            "POST",
            Some(json!({ "title": title, "body": body })),
        )?;
        parse_issue(&serde_json::from_str(&text)?)
            .ok_or_else(|| KomaError::Validation("Unexpected reply from GitHub".to_string()))
    }

    fn update(&self, number: u64, title: &str, body: &str, closed: bool) -> KomaResult<Issue> {
        let state = if closed { "closed" } else { "open" };
        let text = self.api(
            &format!("issues/{number}"),
            "PATCH",
            Some(json!({ "title": title, "body": body, "state": state })),
        )?;
        parse_issue(&serde_json::from_str(&text)?)
            .ok_or_else(|| KomaError::Validation("Unexpected reply from GitHub".to_string()))
    }

    fn comments(&self, number: u64) -> KomaResult<Vec<GithubComment>> {
        let text = self.api(
            &format!("issues/{number}/comments?per_page=100"),
            "GET",
            None,
        )?;
        Ok(parse_pages(&text)?
            .iter()
            .filter_map(|c| {
                Some(GithubComment {
                    id: c.get("id")?.as_u64()?,
                    author: c
                        .get("user")
                        .and_then(|u| u.get("login"))
                        .and_then(Value::as_str)
                        .unwrap_or("unknown")
                        .to_string(),
                    body: c
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    created_at: c.get("created_at")?.as_str()?.to_string(),
                    url: c
                        .get("html_url")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                })
            })
            .collect())
    }

    fn post_comment(&self, number: u64, body: &str) -> KomaResult<u64> {
        let text = self.api(
            &format!("issues/{number}/comments"),
            "POST",
            Some(json!({ "body": body })),
        )?;
        let value: Value = serde_json::from_str(&text)?;
        value
            .get("id")
            .and_then(Value::as_u64)
            .ok_or_else(|| KomaError::Validation("Unexpected reply from GitHub".to_string()))
    }
}

fn link_from(issue: &Issue) -> GithubLink {
    GithubLink {
        number: issue.number,
        url: issue.url.clone(),
        synced_at: now_rfc3339(),
        synced_title: issue.title.clone(),
        synced_body: issue.body.clone(),
        synced_closed: issue.closed,
    }
}

fn is_done(record: &TaskRecord) -> bool {
    record.status_group == StatusGroup::Done
}

impl Engine {
    fn github_settings(&self, project_uid: &str) -> KomaResult<GithubSettings> {
        self.refuse_in_dev("never syncs with GitHub: a copied board points to the real issues")?;
        let project = self.require_project(project_uid)?;
        let settings = project.config.github.clone().ok_or_else(|| {
            KomaError::Validation(format!(
                "GitHub Issues sync is off for project '{}'",
                project.name
            ))
        })?;
        validate_repo(&settings.repo)?;
        Ok(settings)
    }

    /// Whether `gh` is installed and signed in.
    pub fn gh_status(&self, runner: &dyn GhRunner) -> GhStatus {
        match runner.run(&["auth".to_string(), "status".to_string()], None) {
            Ok(_) => GhStatus {
                available: true,
                message: None,
            },
            Err(err) => GhStatus {
                available: false,
                message: Some(err.to_string()),
            },
        }
    }

    /// The project's GitHub repository from its `origin` remote.
    pub fn detect_github_repo(&self, project_uid: &str) -> KomaResult<Option<String>> {
        let project = self.require_project(project_uid)?;
        Ok(detect_repo(Path::new(&project.path)))
    }

    fn status_for(&self, project_uid: &str, group: StatusGroup) -> KomaResult<Option<String>> {
        let project = self.require_project(project_uid)?;
        Ok(project
            .config
            .statuses
            .iter()
            .find(|s| s.group == group)
            .map(|s| s.id.clone()))
    }

    fn save_github_state(
        &self,
        record: &TaskRecord,
        link: Option<GithubLink>,
        comments: Option<Vec<GithubComment>>,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let row = self
            .db()
            .find_task_by_id_or_alias(&record.task.id, Some(&record.project_uid))?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{}' not found", record.task.id)))?;
        let project = self.require_project(&row.project_uid)?;
        let mut task: Task = row.task.clone();
        task.github = link;
        if let Some(comments) = comments {
            task.github_comments = comments;
        }
        task.validate()?;
        self.persist_task_mutation(&project, &row, &task, row.status_group)?;
        self.get_task(&task.id, Some(&project.uid))
    }

    /// Publishes a task as a new issue and links it. Only ever called for a user's explicit choice.
    pub fn github_publish(
        &self,
        runner: &dyn GhRunner,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<TaskRecord> {
        let record = self.get_task(id_or_alias, project_uid)?;
        if let Some(link) = &record.task.github {
            return Err(KomaError::Validation(format!(
                "{} is already linked to issue #{}",
                record.task.id, link.number
            )));
        }
        let settings = self.github_settings(&record.project_uid)?;
        let gh = Gh {
            runner,
            repo: &settings.repo,
        };
        let mut issue = gh.create(&record.task.title, &record.task.description)?;
        if is_done(&record) {
            issue = gh.update(issue.number, &issue.title, &issue.body, true)?;
        }
        self.save_github_state(&record, Some(link_from(&issue)), None)
    }

    /// Posts one Koma comment to the linked issue and remembers that it was posted.
    pub fn github_post_comment(
        &self,
        runner: &dyn GhRunner,
        id_or_alias: &str,
        project_uid: Option<&str>,
        comment_id: &str,
    ) -> KomaResult<TaskRecord> {
        let record = self.get_task(id_or_alias, project_uid)?;
        let link = record.task.github.clone().ok_or_else(|| {
            KomaError::Validation(format!("{} is not linked to an issue", record.task.id))
        })?;
        let comment = record
            .task
            .comments
            .iter()
            .find(|c| c.id == comment_id)
            .ok_or_else(|| KomaError::NotFound(format!("Comment '{comment_id}' not found")))?;
        if comment.github_comment_id.is_some() {
            return Ok(record);
        }
        let settings = self.github_settings(&record.project_uid)?;
        let gh = Gh {
            runner,
            repo: &settings.repo,
        };
        let github_id = gh.post_comment(link.number, &comment.body)?;

        let _guard = self.lock_io()?;
        let row = self
            .db()
            .find_task_by_id_or_alias(&record.task.id, Some(&record.project_uid))?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{}' not found", record.task.id)))?;
        let project = self.require_project(&row.project_uid)?;
        let mut task = row.task.clone();
        if let Some(stored) = task.comments.iter_mut().find(|c| c.id == comment_id) {
            stored.github_comment_id = Some(github_id);
        }
        self.persist_task_mutation(&project, &row, &task, row.status_group)?;
        self.get_task(&task.id, Some(&project.uid))
    }

    /// Pulls open issues into Triage and syncs every linked task both ways.
    pub fn github_sync(
        &self,
        runner: &dyn GhRunner,
        project_uid: &str,
    ) -> KomaResult<GithubSyncReport> {
        let settings = self.github_settings(project_uid)?;
        let gh = Gh {
            runner,
            repo: &settings.repo,
        };
        let project = self.require_project(project_uid)?;
        let issues = gh.issues()?;
        let mut report = GithubSyncReport::default();
        let linked: Vec<TaskRecord> = self
            .db()
            .list_project_tasks(project_uid)?
            .into_iter()
            .map(crate::db::StoredTask::into_record)
            .filter(|r| r.task.github.is_some())
            .collect();

        for issue in &issues {
            if linked.iter().any(|r| {
                r.task
                    .github
                    .as_ref()
                    .is_some_and(|l| l.number == issue.number)
            }) || issue.closed
            {
                continue;
            }
            let triage = self.status_for(project_uid, StatusGroup::Triage)?;
            let created = self.create_task(CreateTaskInput {
                project_uid: project_uid.to_string(),
                title: issue.title.clone(),
                description: Some(issue.body.clone()),
                task_type: guess_type(&project.config, &issue.labels),
                status: triage,
                ..Default::default()
            })?;
            let comments = gh.comments(issue.number)?;
            self.save_github_state(&created, Some(link_from(issue)), Some(comments))?;
            report.imported.push(created.task.id);
        }

        for record in linked {
            let Some(link) = record.task.github.clone() else {
                continue;
            };
            let issue = match issues.iter().find(|i| i.number == link.number) {
                Some(issue) => issue.clone(),
                None => gh.issue(link.number)?,
            };
            self.sync_linked(&gh, &record, &link, &issue, &mut report)?;
        }
        Ok(report)
    }

    fn sync_linked(
        &self,
        gh: &Gh<'_>,
        record: &TaskRecord,
        link: &GithubLink,
        issue: &Issue,
        report: &mut GithubSyncReport,
    ) -> KomaResult<()> {
        let task = &record.task;
        let local_changed = task.title != link.synced_title
            || task.description != link.synced_body
            || is_done(record) != link.synced_closed;
        let remote_changed = issue.title != link.synced_title
            || issue.body != link.synced_body
            || issue.closed != link.synced_closed;
        let local_wins = match (local_changed, remote_changed) {
            (false, false) => None,
            (true, false) => Some(true),
            (false, true) => Some(false),
            // Both changed: the latest edit wins and the other version is kept in a notice.
            (true, true) => Some(task.updated_at.as_str() >= issue.updated_at.as_str()),
        };

        let mut current = record.clone();
        let mut final_issue = issue.clone();
        match local_wins {
            Some(true) => {
                final_issue = gh.update(
                    issue.number,
                    &task.title,
                    &task.description,
                    is_done(record),
                )?;
                report.updated_issues.push(issue.number);
                if remote_changed {
                    report.conflicts.push(task.id.clone());
                    current = self.add_comment(
                        &task.id,
                        Some(&record.project_uid),
                        AddCommentInput {
                            author: SYNC_AUTHOR.to_string(),
                            author_type: AuthorType::Agent,
                            body: format!(
                                "Both Koma and GitHub changed this task; Koma's newer edit was kept. GitHub had:\n\n**{}**\n\n{}",
                                issue.title, issue.body
                            ),
                            files: Vec::new(),
                            reasoning_effort: None,
                        },
                    )?;
                }
            }
            Some(false) => {
                if local_changed {
                    report.conflicts.push(task.id.clone());
                    self.add_comment(
                        &task.id,
                        Some(&record.project_uid),
                        AddCommentInput {
                            author: SYNC_AUTHOR.to_string(),
                            author_type: AuthorType::Agent,
                            body: format!(
                                "Both Koma and GitHub changed this task; GitHub's newer edit was kept. Koma had:\n\n**{}**\n\n{}",
                                task.title, task.description
                            ),
                            files: Vec::new(),
                            reasoning_effort: None,
                        },
                    )?;
                }
                let status = if issue.closed != is_done(record) {
                    let group = if issue.closed {
                        StatusGroup::Done
                    } else {
                        StatusGroup::Triage
                    };
                    self.status_for(&record.project_uid, group)?
                } else {
                    None
                };
                // Shared text only changes in Koma; the next sync sends it back to the issue.
                let synced = self.synced_template_of(task)?;
                let takes = |field| {
                    !synced
                        .as_ref()
                        .is_some_and(|template| template.shares(field))
                };
                current = self.update_task(
                    &task.id,
                    Some(&record.project_uid),
                    UpdateTaskInput {
                        title: takes(SharedField::Title).then(|| issue.title.clone()),
                        description: takes(SharedField::Description).then(|| issue.body.clone()),
                        status,
                        ..Default::default()
                    },
                )?;
                report.updated_tasks.push(task.id.clone());
            }
            None => {}
        }
        let comments = gh.comments(issue.number)?;
        self.save_github_state(&current, Some(link_from(&final_issue)), Some(comments))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use tempfile::TempDir;

    use super::*;
    use crate::model::UpdateTaskInput;

    /// A fake GitHub: issues and comments in memory, answering the `gh api` calls Koma makes.
    #[derive(Default)]
    struct FakeGh {
        issues: Mutex<Vec<Value>>,
        comments: Mutex<Vec<(u64, Value)>>,
        clock: Mutex<u32>,
    }

    impl FakeGh {
        fn tick(&self) -> String {
            let mut clock = self.clock.lock().unwrap();
            *clock += 1;
            format!("2099-01-01T00:00:{:02}Z", *clock)
        }

        fn add_issue(&self, title: &str, body: &str, closed: bool, labels: &[&str]) -> u64 {
            let mut issues = self.issues.lock().unwrap();
            let number = issues.len() as u64 + 1;
            issues.push(json!({
                "number": number,
                "html_url": format!("https://github.com/o/r/issues/{number}"),
                "title": title,
                "body": body,
                "state": if closed { "closed" } else { "open" },
                "updated_at": self.tick(),
                "labels": labels.iter().map(|l| json!({ "name": l })).collect::<Vec<_>>(),
            }));
            number
        }

        fn edit_issue(&self, number: u64, title: Option<&str>, closed: Option<bool>) {
            let stamp = self.tick();
            let mut issues = self.issues.lock().unwrap();
            let issue = &mut issues[number as usize - 1];
            if let Some(title) = title {
                issue["title"] = json!(title);
            }
            if let Some(closed) = closed {
                issue["state"] = json!(if closed { "closed" } else { "open" });
            }
            issue["updated_at"] = json!(stamp);
        }
    }

    impl GhRunner for FakeGh {
        fn run(&self, args: &[String], stdin: Option<&str>) -> KomaResult<String> {
            if args.first().map(String::as_str) == Some("auth") {
                return Ok(String::new());
            }
            let path = args[1].trim_start_matches("repos/o/r/");
            let method = args[3].as_str();
            let body: Value = stdin
                .map(|s| serde_json::from_str(s).unwrap())
                .unwrap_or_default();
            let segments: Vec<&str> = path.split('?').next().unwrap().split('/').collect();
            match (method, segments.as_slice()) {
                ("GET", ["issues"]) => {
                    Ok(Value::Array(self.issues.lock().unwrap().clone()).to_string())
                }
                ("POST", ["issues"]) => {
                    let n = self.add_issue(
                        body["title"].as_str().unwrap(),
                        body["body"].as_str().unwrap(),
                        false,
                        &[],
                    );
                    Ok(self.issues.lock().unwrap()[n as usize - 1].to_string())
                }
                ("GET", ["issues", n]) => {
                    Ok(self.issues.lock().unwrap()[n.parse::<usize>().unwrap() - 1].to_string())
                }
                ("PATCH", ["issues", n]) => {
                    let stamp = self.tick();
                    let mut issues = self.issues.lock().unwrap();
                    let issue = &mut issues[n.parse::<usize>().unwrap() - 1];
                    issue["title"] = body["title"].clone();
                    issue["body"] = body["body"].clone();
                    issue["state"] = body["state"].clone();
                    issue["updated_at"] = json!(stamp);
                    Ok(issue.to_string())
                }
                ("GET", ["issues", n, "comments"]) => {
                    let n: u64 = n.parse().unwrap();
                    let list: Vec<Value> = self
                        .comments
                        .lock()
                        .unwrap()
                        .iter()
                        .filter(|(issue, _)| *issue == n)
                        .map(|(_, c)| c.clone())
                        .collect();
                    Ok(Value::Array(list).to_string())
                }
                ("POST", ["issues", n, "comments"]) => {
                    let n: u64 = n.parse().unwrap();
                    let mut comments = self.comments.lock().unwrap();
                    let id = comments.len() as u64 + 100;
                    let comment = json!({
                        "id": id,
                        "user": { "login": "Fuzen777" },
                        "body": body["body"],
                        "created_at": "2099-01-01T00:00:00Z",
                        "html_url": "https://github.com/o/r/issues/1#c",
                    });
                    comments.push((n, comment.clone()));
                    Ok(comment.to_string())
                }
                other => panic!("unexpected gh call {other:?}"),
            }
        }
    }

    fn setup() -> (TempDir, Engine, String) {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let root = temp.path().join("Koma");
        let project = engine.init_project(&root, "Koma", "KOMA").unwrap();
        let mut config = project.config.clone();
        config.github = Some(GithubSettings {
            repo: "o/r".to_string(),
            auto: false,
        });
        engine.update_project_config(&project.uid, config).unwrap();
        (temp, engine, project.uid)
    }

    #[test]
    fn remotes_parse_into_owner_and_name() {
        assert_eq!(
            repo_from_remote("https://github.com/Fuzen777/Koma.git").as_deref(),
            Some("Fuzen777/Koma")
        );
        assert_eq!(
            repo_from_remote("git@github.com:Fuzen777/Koma.git").as_deref(),
            Some("Fuzen777/Koma")
        );
        assert_eq!(repo_from_remote("https://gitlab.com/a/b"), None);
    }

    #[test]
    fn open_issues_are_pulled_once_and_linked_tasks_sync_both_ways() {
        let (_temp, engine, uid) = setup();
        let gh = FakeGh::default();
        gh.add_issue("Crash on resume", "Steps", false, &["bug"]);
        gh.add_issue("Old closed", "", true, &[]);
        let pr_free = gh.add_issue("Add dark mode", "Please", false, &["enhancement"]);
        gh.comments.lock().unwrap().push((
            1,
            json!({"id": 7, "user": {"login": "someone"}, "body": "Same here", "created_at": "2099-01-01T00:00:00Z", "html_url": "u"}),
        ));

        let report = engine.github_sync(&gh, &uid).unwrap();
        assert_eq!(report.imported.len(), 2);
        let crash = engine.get_task(&report.imported[0], None).unwrap();
        assert_eq!(crash.task.task_type, "bug");
        assert_eq!(crash.status_group, StatusGroup::Triage);
        assert_eq!(crash.task.github.as_ref().unwrap().number, 1);
        assert_eq!(crash.task.github_comments[0].body, "Same here");
        let dark = engine.get_task(&report.imported[1], None).unwrap();
        assert_eq!(dark.task.github.as_ref().unwrap().number, pr_free);

        // Pulling again imports nothing, even after a rename on GitHub, and applies the rename.
        gh.edit_issue(1, Some("Crash when resuming"), None);
        let again = engine.github_sync(&gh, &uid).unwrap();
        assert!(again.imported.is_empty());
        assert_eq!(
            engine.get_task(&crash.task.id, None).unwrap().task.title,
            "Crash when resuming"
        );

        // Done in Koma closes the issue; closing on GitHub moves the task to Done.
        engine
            .update_task(
                &crash.task.id,
                None,
                UpdateTaskInput {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        engine.github_sync(&gh, &uid).unwrap();
        assert_eq!(gh.issues.lock().unwrap()[0]["state"], "closed");
        gh.edit_issue(pr_free, None, Some(true));
        engine.github_sync(&gh, &uid).unwrap();
        assert_eq!(
            engine.get_task(&dark.task.id, None).unwrap().status_group,
            StatusGroup::Done
        );
    }

    #[test]
    fn publishing_is_explicit_conflicts_keep_the_loser_and_comments_post_on_request() {
        let (_temp, engine, uid) = setup();
        let gh = FakeGh::default();
        let private = engine
            .create_task(CreateTaskInput {
                project_uid: uid.clone(),
                title: "Private".to_string(),
                ..Default::default()
            })
            .unwrap();
        let public = engine
            .create_task(CreateTaskInput {
                project_uid: uid.clone(),
                title: "Public".to_string(),
                description: Some("Body".to_string()),
                ..Default::default()
            })
            .unwrap();
        engine.github_sync(&gh, &uid).unwrap();
        assert!(gh.issues.lock().unwrap().is_empty());

        let published = engine.github_publish(&gh, &public.task.id, None).unwrap();
        assert_eq!(published.task.github.as_ref().unwrap().number, 1);
        assert!(engine.github_publish(&gh, &public.task.id, None).is_err());
        assert_eq!(gh.issues.lock().unwrap().len(), 1);
        assert!(
            engine
                .get_task(&private.task.id, None)
                .unwrap()
                .task
                .github
                .is_none()
        );

        // Both sides edit; GitHub's edit is newer (its clock is in 2099), so it wins.
        engine
            .update_task(
                &public.task.id,
                None,
                UpdateTaskInput {
                    title: Some("Public (Koma)".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        gh.edit_issue(1, Some("Public (GitHub)"), None);
        let report = engine.github_sync(&gh, &uid).unwrap();
        assert_eq!(report.conflicts, vec![public.task.id.clone()]);
        let after = engine.get_task(&public.task.id, None).unwrap();
        assert_eq!(after.task.title, "Public (GitHub)");
        assert!(
            after
                .task
                .comments
                .iter()
                .any(|c| c.body.contains("Public (Koma)"))
        );

        // A Koma comment goes to GitHub only when posted, once.
        let commented = engine
            .add_comment(
                &public.task.id,
                None,
                AddCommentInput {
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    body: "Shipping soon".to_string(),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();
        let comment_id = commented.task.comments.last().unwrap().id.clone();
        let posted = engine
            .github_post_comment(&gh, &public.task.id, None, &comment_id)
            .unwrap();
        assert!(
            posted
                .task
                .comments
                .last()
                .unwrap()
                .github_comment_id
                .is_some()
        );
        engine
            .github_post_comment(&gh, &public.task.id, None, &comment_id)
            .unwrap();
        assert_eq!(gh.comments.lock().unwrap().len(), 1);
    }

    /// Live test against a throwaway repository through the real `gh`. Never runs by default:
    /// `KOMA_LIVE_GH_REPO=owner/name cargo test -p koma-core live_github -- --ignored`.
    #[test]
    #[ignore]
    fn live_github_round_trip() {
        let Ok(repo) = std::env::var("KOMA_LIVE_GH_REPO") else {
            return;
        };
        let gh_cli = |args: &[&str]| {
            SystemGh
                .run(
                    &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(),
                    None,
                )
                .unwrap()
        };
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let project = engine
            .init_project(&temp.path().join("Live"), "Live", "LIVE")
            .unwrap();
        let mut config = project.config.clone();
        config.github = Some(GithubSettings {
            repo: repo.clone(),
            auto: false,
        });
        engine.update_project_config(&project.uid, config).unwrap();
        let uid = project.uid;

        let first = engine.github_sync(&SystemGh, &uid).unwrap();
        eprintln!("first sync: {first:?}");
        let tasks: Vec<TaskRecord> = engine
            .list_tasks(crate::model::TaskFilter {
                project_uid: Some(uid.clone()),
                ..Default::default()
            })
            .unwrap();
        let by_number = |n: u64| {
            engine
                .list_tasks(crate::model::TaskFilter {
                    project_uid: Some(uid.clone()),
                    include_archived: Some(true),
                    ..Default::default()
                })
                .unwrap()
                .into_iter()
                .find(|t| t.task.github.as_ref().is_some_and(|l| l.number == n))
                .unwrap()
        };
        assert_eq!(tasks.len(), first.imported.len());
        let crash = by_number(1);
        assert_eq!(crash.task.task_type, "bug");

        gh_cli(&[
            "issue",
            "edit",
            "1",
            "-R",
            &repo,
            "--title",
            "Crash when resuming",
        ]);
        let second = engine.github_sync(&SystemGh, &uid).unwrap();
        eprintln!("rename sync: {second:?}");
        assert!(second.imported.is_empty());
        assert_eq!(by_number(1).task.title, "Crash when resuming");

        let local = engine
            .create_task(CreateTaskInput {
                project_uid: uid.clone(),
                title: "Published from Koma".to_string(),
                description: Some("Live test".to_string()),
                ..Default::default()
            })
            .unwrap();
        let published = engine
            .github_publish(&SystemGh, &local.task.id, None)
            .unwrap();
        let number = published.task.github.as_ref().unwrap().number;
        eprintln!("published as #{number}");

        engine
            .update_task(
                &crash.task.id,
                None,
                UpdateTaskInput {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        gh_cli(&["issue", "close", "2", "-R", &repo]);
        gh_cli(&[
            "issue",
            "comment",
            &number.to_string(),
            "-R",
            &repo,
            "--body",
            "Comment from GitHub",
        ]);
        let third = engine.github_sync(&SystemGh, &uid).unwrap();
        eprintln!("close sync: {third:?}");
        assert_eq!(by_number(2).status_group, StatusGroup::Done);
        let issue1 = gh_cli(&["issue", "view", "1", "-R", &repo, "--json", "state"]);
        assert!(issue1.contains("CLOSED"), "{issue1}");
        assert!(
            by_number(number)
                .task
                .github_comments
                .iter()
                .any(|c| c.body == "Comment from GitHub")
        );

        let commented = engine
            .add_comment(
                &local.task.id,
                None,
                AddCommentInput {
                    author: "Claude".to_string(),
                    author_type: AuthorType::Agent,
                    body: "Comment from Koma".to_string(),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();
        let comment_id = commented.task.comments.last().unwrap().id.clone();
        engine
            .github_post_comment(&SystemGh, &local.task.id, None, &comment_id)
            .unwrap();
        let comments = gh_cli(&[
            "issue",
            "view",
            &number.to_string(),
            "-R",
            &repo,
            "--json",
            "comments",
        ]);
        assert!(comments.contains("Comment from Koma"), "{comments}");
    }
}
