//! Koma's section in a project's `AGENTS.md`: a clearly delimited block that Koma can add,
//! refresh or leave alone, without touching anything else in the file.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::KomaResult;

pub const AGENTS_MD_FILE: &str = "AGENTS.md";
const SECTION_START: &str = "<!-- koma:start -->";
const SECTION_END: &str = "<!-- koma:end -->";

/// The instructions Koma adds for agents working in a tracked project.
pub const AGENTS_MD_SECTION_BODY: &str = "## Issue Tracking (Koma)

- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.
- Use the `koma` MCP server (`koma mcp`) for structured updates and comments.
- Log implementation notes with `koma_add_comment` (`author_type: \"agent\"`) instead of overwriting descriptions.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments and checks only through Koma (MCP or CLI); never edit `.tasks/` files by hand, as that causes sync divergences.";

/// What writing Koma's section would do to a project's `AGENTS.md`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AgentsMdAction {
    /// No `AGENTS.md` yet: it would be created with the section.
    Create,
    /// The file exists without a Koma section: the section would be appended.
    Append,
    /// The file has an older Koma section: it would be replaced.
    Update,
    /// The file already has the current section.
    Unchanged,
}

/// Preview of Koma's `AGENTS.md` section for one project, shown before anything is written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AgentsMdPreview {
    pub path: String,
    pub action: AgentsMdAction,
    /// The exact block Koma would write, markers included.
    pub section: String,
}

fn section_block() -> String {
    format!("{SECTION_START}\n{AGENTS_MD_SECTION_BODY}\n{SECTION_END}")
}

fn agents_md_path(project_root: &Path) -> PathBuf {
    project_root.join(AGENTS_MD_FILE)
}

/// Byte range of an existing Koma section (start marker through end marker), if any.
fn find_section(content: &str) -> Option<(usize, usize)> {
    let start = content.find(SECTION_START)?;
    let end_marker = content[start..].find(SECTION_END)? + start;
    Some((start, end_marker + SECTION_END.len()))
}

fn plan(content: Option<&str>) -> (AgentsMdAction, Option<String>) {
    let block = section_block();
    match content {
        None => (AgentsMdAction::Create, Some(format!("{block}\n"))),
        Some(text) => match find_section(text) {
            Some((start, end)) if text[start..end] == block => (AgentsMdAction::Unchanged, None),
            Some((start, end)) => (
                AgentsMdAction::Update,
                Some(format!("{}{block}{}", &text[..start], &text[end..])),
            ),
            None => {
                let separator = if text.is_empty() || text.ends_with("\n\n") {
                    ""
                } else if text.ends_with('\n') {
                    "\n"
                } else {
                    "\n\n"
                };
                (
                    AgentsMdAction::Append,
                    Some(format!("{text}{separator}{block}\n")),
                )
            }
        },
    }
}

fn read_existing(path: &Path) -> KomaResult<Option<String>> {
    if path.is_file() {
        Ok(Some(fs::read_to_string(path)?))
    } else {
        Ok(None)
    }
}

/// Shows what writing Koma's section to `<project_root>/AGENTS.md` would do, without writing.
pub fn preview_agents_md(project_root: &Path) -> KomaResult<AgentsMdPreview> {
    let path = agents_md_path(project_root);
    let existing = read_existing(&path)?;
    let (action, _) = plan(existing.as_deref());
    Ok(AgentsMdPreview {
        path: path.to_string_lossy().to_string(),
        action,
        section: section_block(),
    })
}

/// Creates `AGENTS.md`, appends Koma's section, or refreshes an older one. Everything outside the
/// section's markers is left as it was.
pub fn write_agents_md(project_root: &Path) -> KomaResult<AgentsMdPreview> {
    let path = agents_md_path(project_root);
    let existing = read_existing(&path)?;
    let (_, next) = plan(existing.as_deref());
    if let Some(content) = next {
        fs::write(&path, content)?;
    }
    preview_agents_md(project_root)
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn creates_appends_updates_and_leaves_the_rest_alone() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        assert_eq!(
            preview_agents_md(root).unwrap().action,
            AgentsMdAction::Create
        );
        write_agents_md(root).unwrap();
        assert_eq!(
            preview_agents_md(root).unwrap().action,
            AgentsMdAction::Unchanged
        );

        let path = root.join(AGENTS_MD_FILE);
        fs::write(&path, "# Rules\n\nKeep this.").unwrap();
        assert_eq!(
            preview_agents_md(root).unwrap().action,
            AgentsMdAction::Append
        );
        write_agents_md(root).unwrap();
        let appended = fs::read_to_string(&path).unwrap();
        assert!(appended.starts_with("# Rules\n\nKeep this.\n\n<!-- koma:start -->"));

        let stale = appended.replace("koma prime", "koma old-command");
        fs::write(&path, format!("{stale}\nAfter the section.\n")).unwrap();
        assert_eq!(
            preview_agents_md(root).unwrap().action,
            AgentsMdAction::Update
        );
        write_agents_md(root).unwrap();
        let updated = fs::read_to_string(&path).unwrap();
        assert!(updated.contains("koma prime") && !updated.contains("old-command"));
        assert!(updated.starts_with("# Rules\n\nKeep this.\n\n"));
        assert!(updated.ends_with("<!-- koma:end -->\n\nAfter the section.\n"));
    }
}
