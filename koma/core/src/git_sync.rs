//! Git state and syncing of the tracked projects' repositories, through the `git` on PATH and the
//! sign-in it already has. Nothing here commits, forces, discards or resolves anything: a pull only
//! fast-forwards, a push never overwrites, and whatever else comes up is reported instead.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use regex::Regex;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};

const LOCAL_TIMEOUT: Duration = Duration::from_secs(20);
const NETWORK_TIMEOUT: Duration = Duration::from_secs(120);

/// Where a repository stands against its remote, as of the last fetch.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitStatus {
    /// Current branch; `None` on a detached HEAD.
    pub branch: Option<String>,
    /// The remote branch it follows, e.g. `origin/main`; `None` when it follows none.
    pub upstream: Option<String>,
    pub has_remote: bool,
    /// Changed, staged and untracked files.
    pub uncommitted: u32,
    /// Commits to push.
    pub ahead: u32,
    /// Commits to pull.
    pub behind: u32,
}

/// One repository and the tracked projects in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitRepository {
    pub root: String,
    pub project_uids: Vec<String>,
    pub status: GitStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GitAction {
    Fetch,
    Pull,
    Push,
    /// Fetches, then pulls or pushes, whichever is needed.
    Sync,
}

fn problem(message: impl Into<String>) -> KomaError {
    KomaError::Validation(message.into())
}

/// Ends a process and the ones it started (Git runs its network helpers as children).
fn stop_process_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let mut taskkill = Command::new("taskkill");
        taskkill
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        hide_console(&mut taskkill);
        let _ = taskkill.status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

fn read_back(file: &mut File) -> String {
    let mut bytes = Vec::new();
    let _ = file.seek(SeekFrom::Start(0));
    let _ = file.read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Runs `git` in `folder` without ever prompting. Its output goes to files rather than pipes, so a
/// helper that outlives a stopped Git can't keep this waiting.
fn run_git(folder: &Path, args: &[&str], timeout: Duration) -> KomaResult<String> {
    let mut stdout = tempfile::tempfile()?;
    let mut stderr = tempfile::tempfile()?;
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(folder)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("SSH_ASKPASS_REQUIRE", "never")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(stdout.try_clone()?)
        .stderr(stderr.try_clone()?);
    hide_console(&mut command);
    let mut child = command
        .spawn()
        .map_err(|_| problem("Git wasn't found. Install it, then try again."))?;

    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() >= timeout {
            stop_process_tree(&mut child);
            return Err(problem(format!(
                "Git took longer than {} seconds, so it was stopped. Try again, or run it in a terminal to see why.",
                timeout.as_secs()
            )));
        }
        std::thread::sleep(Duration::from_millis(15));
    };
    if status.success() {
        Ok(read_back(&mut stdout))
    } else {
        Err(problem(explain_git_error(&read_back(&mut stderr))))
    }
}

/// Git's error in plain words when it is a common one, else its own last lines without any
/// sign-in that a remote's address may hold.
fn explain_git_error(stderr: &str) -> String {
    let lower = stderr.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|needle| lower.contains(needle));
    if has(&[
        "could not read username",
        "could not read password",
        "authentication failed",
        "terminal prompts disabled",
        "permission denied (publickey",
        "user interactivity has been disabled",
    ]) {
        return "Git needs you to sign in. Fetch or push once in a terminal, then try again."
            .to_string();
    }
    if has(&[
        "could not resolve host",
        "couldn't connect to server",
        "failed to connect to",
        "connection timed out",
        "could not resolve hostname",
    ]) {
        return "Couldn't reach the remote. Check your connection, then try again.".to_string();
    }
    if has(&["would be overwritten by merge"]) {
        return "Uncommitted changes touch files this pull would update. Commit them, then try again."
            .to_string();
    }
    if has(&["[rejected]", "non-fast-forward", "fetch first"]) {
        return "The remote has commits this PC doesn't have yet. Pull them, then push again."
            .to_string();
    }
    static CREDENTIALS: OnceLock<Regex> = OnceLock::new();
    let credentials =
        CREDENTIALS.get_or_init(|| Regex::new(r"://[^/\s@]+@").expect("valid credentials pattern"));
    let lines: Vec<&str> = stderr
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with("hint:"))
        .collect();
    let shown = lines[lines.len().saturating_sub(3)..].join(" ");
    if shown.is_empty() {
        return "Git failed without saying why. Run it in a terminal to see more.".to_string();
    }
    credentials.replace_all(&shown, "://").into_owned()
}

/// Reads `git status --porcelain=v2 --branch`.
fn parse_status(output: &str, has_remote: bool) -> GitStatus {
    let mut status = GitStatus {
        has_remote,
        ..GitStatus::default()
    };
    let mut upstream = None;
    let mut counted = false;
    for line in output.lines() {
        if let Some(head) = line.strip_prefix("# branch.head ") {
            status.branch = (head != "(detached)").then(|| head.to_string());
        } else if let Some(name) = line.strip_prefix("# branch.upstream ") {
            upstream = Some(name.to_string());
        } else if let Some(counts) = line.strip_prefix("# branch.ab ") {
            counted = true;
            for count in counts.split_whitespace() {
                let number = count[1..].parse().unwrap_or(0);
                if count.starts_with('+') {
                    status.ahead = number;
                } else {
                    status.behind = number;
                }
            }
        } else if !line.starts_with('#') && !line.is_empty() {
            status.uncommitted += 1;
        }
    }
    // Without counts, the remote branch it followed is gone.
    status.upstream = upstream.filter(|_| counted);
    status
}

/// The top folder of the repository `folder` is in, or `None` outside one.
fn repository_root(folder: &Path) -> Option<PathBuf> {
    // Reading HEAD first spares starting Git for folders outside any repository.
    crate::git::read_current_branch(folder)?;
    let output = run_git(folder, &["rev-parse", "--show-toplevel"], LOCAL_TIMEOUT).ok()?;
    let root = output.trim();
    (!root.is_empty()).then(|| PathBuf::from(root))
}

fn read_status(root: &Path) -> KomaResult<GitStatus> {
    let has_remote = !run_git(root, &["remote"], LOCAL_TIMEOUT)?.trim().is_empty();
    let output = run_git(
        root,
        &["status", "--porcelain=v2", "--branch"],
        LOCAL_TIMEOUT,
    )?;
    Ok(parse_status(&output, has_remote))
}

fn fetch(root: &Path) -> KomaResult<GitStatus> {
    if !read_status(root)?.has_remote {
        return Err(problem("This repository has no remote."));
    }
    run_git(root, &["fetch", "--quiet"], NETWORK_TIMEOUT)?;
    read_status(root)
}

/// The current branch, when it follows a remote one.
fn followed_branch(status: &GitStatus) -> KomaResult<&str> {
    let branch = status
        .branch
        .as_deref()
        .ok_or_else(|| problem("No branch is checked out here. Check one out, then try again."))?;
    if status.upstream.is_none() {
        return Err(problem(format!(
            "{branch} doesn't follow a remote branch yet. Push it once in a terminal to set that up."
        )));
    }
    Ok(branch)
}

fn refuse_if_diverged(status: &GitStatus) -> KomaResult<()> {
    if status.ahead > 0 && status.behind > 0 {
        return Err(problem(format!(
            "This PC and the remote both have new commits ({} to push, {} to pull). Merge or rebase them in a terminal.",
            status.ahead, status.behind
        )));
    }
    Ok(())
}

fn fast_forward(root: &Path) -> KomaResult<()> {
    run_git(
        root,
        &[
            "-c",
            "merge.autostash=false",
            "merge",
            "--ff-only",
            "--quiet",
            "@{upstream}",
        ],
        LOCAL_TIMEOUT,
    )
    .map(|_| ())
}

/// Pushes the branch to the one it follows. The explicit target keeps a repository's own push
/// settings from adding other branches, tags or a forced update.
fn push(root: &Path, branch: &str) -> KomaResult<()> {
    let setting = |name: &str| {
        run_git(
            root,
            &["config", "--get", &format!("branch.{branch}.{name}")],
            LOCAL_TIMEOUT,
        )
        .map(|value| value.trim().to_string())
    };
    let remote = setting("remote")?;
    let target = setting("merge")?;
    run_git(
        root,
        &[
            "push",
            "--quiet",
            "--no-follow-tags",
            &remote,
            &format!("refs/heads/{branch}:{target}"),
        ],
        NETWORK_TIMEOUT,
    )
    .map(|_| ())
}

fn run_action(root: &Path, action: GitAction) -> KomaResult<GitStatus> {
    let status = fetch(root)?;
    if action == GitAction::Fetch {
        return Ok(status);
    }
    let branch = followed_branch(&status)?;
    refuse_if_diverged(&status)?;
    if status.behind > 0 {
        if action == GitAction::Push {
            return Err(problem(
                "The remote has commits this PC doesn't have yet. Pull them first.",
            ));
        }
        fast_forward(root)?;
    } else if status.ahead > 0 && action != GitAction::Pull {
        push(root, branch)?;
    }
    read_status(root)
}

impl Engine {
    /// The repositories of the projects that aren't archived, without contacting any remote.
    /// Folders outside Git, or that Git can't read, are left out.
    pub fn git_repositories(&self) -> KomaResult<Vec<GitRepository>> {
        let projects: Vec<(String, PathBuf)> = self
            .list_projects_summary()?
            .into_iter()
            .filter(|project| !project.is_archived && project.path_exists)
            .map(|project| (project.uid, PathBuf::from(project.path)))
            .collect();
        let roots: Vec<Option<PathBuf>> = std::thread::scope(|scope| {
            let lookups: Vec<_> = projects
                .iter()
                .map(|(_, folder)| scope.spawn(move || repository_root(folder)))
                .collect();
            lookups
                .into_iter()
                .map(|lookup| lookup.join().ok().flatten())
                .collect()
        });
        let mut by_root: BTreeMap<PathBuf, Vec<String>> = BTreeMap::new();
        for ((uid, _), root) in projects.into_iter().zip(roots) {
            if let Some(root) = root {
                by_root.entry(root).or_default().push(uid);
            }
        }
        Ok(std::thread::scope(|scope| {
            let reads: Vec<_> = by_root
                .into_iter()
                .map(|(root, project_uids)| {
                    scope.spawn(move || {
                        let status = read_status(&root).ok()?;
                        Some(GitRepository {
                            root: root.to_string_lossy().into_owned(),
                            project_uids,
                            status,
                        })
                    })
                })
                .collect();
            reads
                .into_iter()
                .filter_map(|read| read.join().ok().flatten())
                .collect()
        }))
    }

    /// Fetches, pulls, pushes or syncs the repository a project is in, and returns where it stands.
    pub fn git_action(&self, project_uid: &str, action: GitAction) -> KomaResult<GitStatus> {
        self.refuse_in_dev("never changes Git repositories")?;
        let project = self.require_project(project_uid)?;
        let root = repository_root(Path::new(&project.path))
            .ok_or_else(|| problem("This project isn't in a Git repository."))?;
        run_action(&root, action)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use tempfile::TempDir;

    use super::*;

    fn git(folder: &Path, args: &[&str]) -> String {
        let mut full = vec![
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "-c",
            "commit.gpgsign=false",
        ];
        full.extend_from_slice(args);
        run_git(folder, &full, LOCAL_TIMEOUT).unwrap()
    }

    fn commit(folder: &Path, file: &str, text: &str) {
        fs::write(folder.join(file), text).unwrap();
        git(folder, &["add", "-A"]);
        git(folder, &["commit", "-q", "-m", file]);
    }

    /// A bare remote and two clones of it, both on `main` with one commit.
    fn remote_and_clones(temp: &TempDir) -> (PathBuf, PathBuf) {
        let base = temp.path();
        git(base, &["init", "-q", "--bare", "-b", "main", "remote.git"]);
        git(base, &["clone", "-q", "remote.git", "here"]);
        let here = base.join("here");
        git(&here, &["checkout", "-q", "-B", "main"]);
        commit(&here, "first.txt", "1");
        git(&here, &["push", "-q", "-u", "origin", "main"]);
        git(base, &["clone", "-q", "remote.git", "elsewhere"]);
        (here, base.join("elsewhere"))
    }

    #[test]
    fn reads_branch_changes_and_counts() {
        let status = parse_status(
            "# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -3\n1 .M N... file\n? new\n",
            true,
        );
        assert_eq!(status.branch.as_deref(), Some("main"));
        assert_eq!(status.upstream.as_deref(), Some("origin/main"));
        assert_eq!((status.ahead, status.behind, status.uncommitted), (2, 3, 2));

        let gone = parse_status("# branch.head x\n# branch.upstream origin/x\n", true);
        assert_eq!(gone.upstream, None);
        assert_eq!(
            parse_status("# branch.head (detached)\n", false).branch,
            None
        );
    }

    #[test]
    fn explains_common_errors_and_hides_sign_ins() {
        assert!(explain_git_error("fatal: could not read Username for 'x'").contains("sign in"));
        assert!(explain_git_error("fatal: Could not resolve host: x").contains("connection"));
        let raw = explain_git_error("fatal: unable to access 'https://me:secret@host/x.git/': odd");
        assert!(!raw.contains("secret") && raw.contains("host/x.git"));
    }

    #[test]
    fn syncs_forward_both_ways_and_stops_when_both_sides_moved() {
        let temp = TempDir::new().unwrap();
        let (here, elsewhere) = remote_and_clones(&temp);

        commit(&here, "second.txt", "2");
        assert_eq!(read_status(&here).unwrap().ahead, 1);
        let pushed = run_action(&here, GitAction::Push).unwrap();
        assert_eq!((pushed.ahead, pushed.behind), (0, 0));

        assert_eq!(run_action(&elsewhere, GitAction::Fetch).unwrap().behind, 1);
        assert!(!elsewhere.join("second.txt").exists());
        assert_eq!(run_action(&elsewhere, GitAction::Pull).unwrap().behind, 0);
        assert!(elsewhere.join("second.txt").exists());

        // Both sides move: nothing is pushed, merged or lost.
        commit(&elsewhere, "theirs.txt", "3");
        run_action(&elsewhere, GitAction::Sync).unwrap();
        commit(&here, "ours.txt", "3");
        for action in [GitAction::Pull, GitAction::Push, GitAction::Sync] {
            let error = run_action(&here, action).unwrap_err().to_string();
            assert!(error.contains("both have new commits"), "{error}");
        }
        let status = read_status(&here).unwrap();
        assert_eq!((status.ahead, status.behind), (1, 1));
        assert!(!here.join("theirs.txt").exists());
    }

    #[test]
    fn a_pull_keeps_uncommitted_changes_it_would_overwrite() {
        let temp = TempDir::new().unwrap();
        let (here, elsewhere) = remote_and_clones(&temp);
        commit(&elsewhere, "first.txt", "theirs");
        run_action(&elsewhere, GitAction::Push).unwrap();

        fs::write(here.join("first.txt"), "mine").unwrap();
        let error = run_action(&here, GitAction::Pull).unwrap_err().to_string();
        assert!(error.contains("Uncommitted changes"), "{error}");
        assert_eq!(fs::read_to_string(here.join("first.txt")).unwrap(), "mine");
    }

    #[test]
    fn groups_projects_by_repository_and_reports_local_only_ones() {
        let temp = TempDir::new().unwrap();
        let repo = temp.path().join("repo");
        fs::create_dir_all(repo.join("sub")).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]);
        commit(&repo, "a.txt", "a");
        let engine = Engine::open_in_memory().unwrap();
        let top = engine.init_project(&repo, "Top", "TOP").unwrap();
        let sub = engine
            .init_project(&repo.join("sub"), "Sub", "SUBP")
            .unwrap();
        engine
            .init_project(&temp.path().join("plain"), "Plain", "PLAIN")
            .unwrap();

        let repositories = engine.git_repositories().unwrap();
        assert_eq!(repositories.len(), 1);
        assert_eq!(repositories[0].project_uids.len(), 2);
        assert!(repositories[0].project_uids.contains(&top.uid));
        assert!(!repositories[0].status.has_remote);
        let error = engine
            .git_action(&sub.uid, GitAction::Sync)
            .unwrap_err()
            .to_string();
        assert!(error.contains("no remote"), "{error}");
    }
}
