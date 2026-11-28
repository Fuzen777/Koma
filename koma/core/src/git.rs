//! Lightweight `.git/HEAD` reader for branch-aware divergence detection without spawning `git.exe`.

use std::fs;
use std::path::{Path, PathBuf};

/// Reads the current Git branch name (or short 12-char detached HEAD SHA) for `start_path`.
/// Returns `None` if `start_path` is not inside a Git repository or `HEAD` cannot be read.
pub fn read_current_branch(start_path: &Path) -> Option<String> {
    let head_path = find_head_file(start_path)?;
    let raw = fs::read_to_string(head_path).ok()?;
    parse_head_content(&raw)
}

fn find_head_file(start_path: &Path) -> Option<PathBuf> {
    let base = if start_path.is_file() {
        start_path.parent()?
    } else {
        start_path
    };

    for ancestor in base.ancestors() {
        let dot_git = ancestor.join(".git");
        if dot_git.is_dir() {
            let head = dot_git.join("HEAD");
            if head.is_file() {
                return Some(head);
            }
        } else if dot_git.is_file() {
            let raw = fs::read_to_string(&dot_git).ok()?;
            for line in raw.lines() {
                if let Some(rest) = line.trim().strip_prefix("gitdir:") {
                    let gitdir_raw = Path::new(rest.trim());
                    let gitdir = if gitdir_raw.is_relative() {
                        ancestor.join(gitdir_raw)
                    } else {
                        gitdir_raw.to_path_buf()
                    };
                    let head = gitdir.join("HEAD");
                    if head.is_file() {
                        return Some(head);
                    }
                }
            }
        }
    }

    None
}

fn parse_head_content(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Some(branch) = trimmed.strip_prefix("ref: refs/heads/") {
        let branch = branch.trim();
        return (!branch.is_empty()).then(|| branch.to_string());
    }
    if let Some(other_ref) = trimmed.strip_prefix("ref: ") {
        let other_ref = other_ref.trim();
        return (!other_ref.is_empty()).then(|| other_ref.to_string());
    }
    if trimmed.len() >= 7 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(trimmed.chars().take(12).collect());
    }
    None
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn reads_branch_names_detached_head_and_worktree_pointers() {
        let temp = TempDir::new().unwrap();
        let repo = temp.path().join("repo");
        let git_dir = repo.join(".git");
        let nested = repo.join("src").join("nested");
        fs::create_dir_all(&git_dir).unwrap();
        fs::create_dir_all(&nested).unwrap();

        fs::write(git_dir.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        assert_eq!(read_current_branch(&nested).as_deref(), Some("main"));

        fs::write(git_dir.join("HEAD"), "ref: refs/heads/feat/ui\n").unwrap();
        assert_eq!(read_current_branch(&repo).as_deref(), Some("feat/ui"));

        fs::write(
            git_dir.join("HEAD"),
            "0123456789abcdef0123456789abcdef01234567\n",
        )
        .unwrap();
        assert_eq!(read_current_branch(&repo).as_deref(), Some("0123456789ab"));

        // Worktree `.git` pointer file.
        let worktree = temp.path().join("wt");
        let external_git = temp.path().join("worktrees").join("wt1");
        fs::create_dir_all(&worktree).unwrap();
        fs::create_dir_all(&external_git).unwrap();
        fs::write(external_git.join("HEAD"), "ref: refs/heads/wt-branch\n").unwrap();
        fs::write(
            worktree.join(".git"),
            format!("gitdir: {}\n", external_git.display()),
        )
        .unwrap();
        assert_eq!(read_current_branch(&worktree).as_deref(), Some("wt-branch"));

        // Outside Git returns None.
        let non_git = temp.path().join("plain");
        fs::create_dir_all(&non_git).unwrap();
        assert_eq!(read_current_branch(&non_git), None);
    }
}
