//! Koma's section in a project's `AGENTS.md`: a clearly delimited block that Koma can add,
//! refresh or leave alone, without touching anything else in the file.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::KomaResult;

pub const AGENTS_MD_FILE: &str = "AGENTS.md";
/// Claude Code reads this file, not AGENTS.md; an `@AGENTS.md` line imports it.
pub const CLAUDE_MD_FILE: &str = "CLAUDE.md";
const CLAUDE_MD_IMPORT: &str = "@AGENTS.md";
const SECTION_START: &str = "<!-- koma:start -->";
const SECTION_END: &str = "<!-- koma:end -->";

/// The instructions Koma adds for agents working in a tracked project.
pub const AGENTS_MD_SECTION_BODY: &str = "## Issue Tracking (Koma)

- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.
- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: \"agent\"`) instead of overwriting descriptions.
- Structure agent comments for quick scanning: lead with a plain-English `> [!abstract] TL;DR` callout (1–2 sentences, no file paths or code symbols), follow with short plain-English bullets, tuck file paths, symbols and commands inside a collapsed `> [!note]- Technical Details` callout, and end with a single-line status strip (`> [!tip] **Now:** ...` for ready/done, `> [!info] **Now:** ...` for review, `> [!warning] **Now:** ...` for blocked/partial). Preserve `**Pass**` and `**Deferred**` first-line headings when applicable.
- Sign comments and check runs with your model name, not your harness name (`Gemini`, not `Antigravity`). Include the version only if your system prompt or environment states it (`Claude Opus 5.6`); otherwise use the family name alone (`Claude`). Never guess a version.
- Record your reasoning effort with each comment (`comment_reasoning_effort` on `koma_update_task`, `reasoning_effort` on `koma_add_comment`) only when your environment or system prompt states it. In Claude Code, run `echo $CLAUDE_EFFORT` in the Bash tool (the `koma` CLI reads it by itself there). Leave it out when unknown; never guess.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments, checks, and releases only through Koma (MCP or CLI); `koma.db` is the sole source of truth (never create or edit legacy `.tasks/` files).
- Before committing, check all staged files (code, docs, and attachments) for secrets and identifying information (local user paths such as `C:\\Users\\<name>\\...`, emails, real names, private URLs) and replace with repo-relative paths or placeholders.";

/// Lines Koma once wrote in its section but no longer does. They are recognized as Koma's own,
/// so a refresh drops them instead of offering them as the project's agent notes. When a line of
/// `AGENTS_MD_SECTION_BODY` is reworded or removed, add its old text here.
const RETIRED_SECTION_LINES: &[&str] = &[
    "- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.",
    "- Use the `koma` MCP server (`koma mcp`) for structured updates and comments.",
    "- Log implementation notes with `koma_add_comment` (`author_type: \"agent\"`) instead of overwriting descriptions.",
    "- Change tasks, comments and checks only through Koma (MCP or CLI); never edit `.tasks/` files by hand, as that causes sync divergences.",
    "- Stage and commit only `.tasks/` files for tasks you worked on (`agent-ready`, active, `review`, or `done`); never commit unready backlog drafts (`triage`/`pending` without `agent-ready`) or unrelated `.tasks/` files.",
    "- Before committing, check all staged files (code, docs, `.tasks/`, and attachments) for secrets and identifying information (local user paths such as `C:\\Users\\<name>\\...`, emails, real names, private URLs) and replace with repo-relative paths or placeholders; if identifying info is inside a `.tasks/` file, update it through Koma or leave that `.tasks/` file unstaged and tell the user rather than editing `.tasks/` by hand.",
];

/// What writing Koma's section would do to a project's `AGENTS.md`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AgentsMdAction {
    /// No `AGENTS.md` yet: it would be created with the section.
    Create,
    /// The file exists without a Koma section: the section would be appended.
    Append,
    /// The file has a hand-written Koma section without markers: it would be replaced.
    Replace,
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
    /// Lines in the section being replaced that are neither Koma's own nor the project's agent
    /// notes. Writing would drop them, so the app offers to move them into the notes first.
    pub custom_lines: Vec<String>,
    /// The Koma section in the file now (marked or hand-written), to compare with `section`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub current_section: Option<String>,
    /// Whether the project's CLAUDE.md reads AGENTS.md; absent when there is no CLAUDE.md.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub claude_md: Option<ClaudeMdLink>,
    /// Koma's copy of the file from before its last write, when there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub backup_path: Option<String>,
}

/// How a project's CLAUDE.md relates to its AGENTS.md.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ClaudeMdLink {
    /// CLAUDE.md has an `@AGENTS.md` import line, so Claude Code reads Koma's section.
    Imported,
    /// CLAUDE.md doesn't import AGENTS.md: Claude Code never sees Koma's section.
    NotImported,
}

fn claude_md_path(project_root: &Path) -> PathBuf {
    project_root.join(CLAUDE_MD_FILE)
}

fn imports_agents_md(content: &str) -> bool {
    content.lines().any(|line| {
        let line = line.trim();
        line.eq_ignore_ascii_case(CLAUDE_MD_IMPORT) || line.eq_ignore_ascii_case("@./AGENTS.md")
    })
}

/// Whether the project's CLAUDE.md imports AGENTS.md; None without a CLAUDE.md.
pub fn claude_md_link(project_root: &Path) -> KomaResult<Option<ClaudeMdLink>> {
    Ok(
        read_existing(&claude_md_path(project_root))?.map(|content| {
            if imports_agents_md(&content) {
                ClaudeMdLink::Imported
            } else {
                ClaudeMdLink::NotImported
            }
        }),
    )
}

fn normalize_lf(text: &str) -> String {
    text.replace("\r\n", "\n")
}

fn detect_line_ending(text: &str) -> &'static str {
    if text.contains("\r\n") { "\r\n" } else { "\n" }
}

fn apply_line_ending(text: &str, eol: &str) -> String {
    if eol == "\r\n" {
        normalize_lf(text).replace('\n', "\r\n")
    } else {
        normalize_lf(text)
    }
}

/// Adds an `@AGENTS.md` import at the end of the project's CLAUDE.md (left alone when it already
/// has one or doesn't exist).
pub fn link_claude_md(project_root: &Path) -> KomaResult<()> {
    let path = claude_md_path(project_root);
    let Some(content) = read_existing(&path)? else {
        return Ok(());
    };
    if imports_agents_md(&content) {
        return Ok(());
    }
    let eol = detect_line_ending(&content);
    let separator =
        if content.is_empty() || content.ends_with("\r\n\r\n") || content.ends_with("\n\n") {
            ""
        } else if content.ends_with('\n') {
            eol
        } else if eol == "\r\n" {
            "\r\n\r\n"
        } else {
            "\n\n"
        };
    fs::write(
        &path,
        format!("{content}{separator}{CLAUDE_MD_IMPORT}{eol}"),
    )?;
    Ok(())
}

impl AgentsMdAction {
    /// An existing Koma section (marked or hand-written) differs from the current one: the file
    /// is out of date. A project without a section yet is not.
    pub fn is_outdated(self) -> bool {
        matches!(self, Self::Update | Self::Replace)
    }
}

/// One project's `AGENTS.md` state, for checking every project at once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AgentsMdStatus {
    pub project_uid: String,
    pub project_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub preview: Option<AgentsMdPreview>,
    /// Why the file could not be read or written.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub error: Option<String>,
}

const SECTION_HEADING: &str = "## Issue Tracking (Koma)";

/// Global and project-specific instructions woven into Koma's `AGENTS.md` section.
#[derive(Debug, Clone, Copy, Default)]
pub struct AgentsMdNotes<'a> {
    pub global: Option<&'a str>,
    pub project: Option<&'a str>,
    /// Extra lines recognized as Koma-managed (e.g. current global addendum even when a project
    /// opts out, plus retired global addendum lines) so `custom_lines` ignores them.
    pub known_global_lines: &'a [String],
}

fn starts_with_bullet(text: &str) -> bool {
    let trimmed = text.trim_start();
    trimmed.starts_with("- ") || trimmed.starts_with("* ")
}

fn append_notes(body: &mut String, raw: Option<&str>) {
    let Some(notes) = raw.map(str::trim).filter(|notes| !notes.is_empty()) else {
        return;
    };
    let notes = normalize_lf(notes);
    let last_line = body
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("");
    if starts_with_bullet(&notes) && starts_with_bullet(last_line) {
        body.push('\n');
    } else {
        body.push_str("\n\n");
    }
    body.push_str(&notes);
}

/// The block Koma writes: its instructions, then the global addendum, then the project's agent notes.
pub fn section_block(global_agent_notes: Option<&str>, agent_notes: Option<&str>) -> String {
    let mut body = AGENTS_MD_SECTION_BODY.to_string();
    append_notes(&mut body, global_agent_notes);
    append_notes(&mut body, agent_notes);
    format!("{SECTION_START}\n{body}\n{SECTION_END}")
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

/// Byte range of a hand-written `## Issue Tracking (Koma)` section: from its heading to the next
/// heading of the same or a higher level, or the end of the file.
fn find_hand_written_section(content: &str) -> Option<(usize, usize)> {
    let mut offset = 0;
    let mut start = None;
    for line in content.split_inclusive('\n') {
        let trimmed = line.trim();
        match start {
            None if trimmed.eq_ignore_ascii_case(SECTION_HEADING) => start = Some(offset),
            Some(begin) if trimmed.starts_with("# ") || trimmed.starts_with("## ") => {
                return Some((begin, offset));
            }
            _ => {}
        }
        offset += line.len();
    }
    start.map(|begin| (begin, content.len()))
}

/// Lines of `replaced` that Koma would not write back: not markers, the heading, Koma's own
/// instructions, the global addendum (current or retired), or the project's notes.
fn custom_lines(replaced: &str, notes: AgentsMdNotes<'_>) -> Vec<String> {
    let known: Vec<&str> = AGENTS_MD_SECTION_BODY
        .lines()
        .chain(RETIRED_SECTION_LINES.iter().copied())
        .chain(notes.global.unwrap_or("").lines())
        .chain(notes.known_global_lines.iter().map(String::as_str))
        .chain(notes.project.unwrap_or("").lines())
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    replaced
        .lines()
        .map(str::trim)
        .filter(|line| {
            !line.is_empty()
                && *line != SECTION_START
                && *line != SECTION_END
                && !line.eq_ignore_ascii_case(SECTION_HEADING)
                && !known.contains(line)
        })
        .map(str::to_string)
        .collect()
}

/// The Koma section a file has now, marked or hand-written.
fn current_section(content: &str) -> Option<String> {
    find_section(content)
        .or_else(|| find_hand_written_section(content))
        .map(|(start, end)| content[start..end].trim_end().to_string())
}

struct Plan {
    action: AgentsMdAction,
    next: Option<String>,
    custom_lines: Vec<String>,
}

fn plan(content: Option<&str>, notes: AgentsMdNotes<'_>) -> Plan {
    let block = section_block(notes.global, notes.project);
    let Some(text) = content else {
        return Plan {
            action: AgentsMdAction::Create,
            next: Some(format!("{block}\n")),
            custom_lines: Vec::new(),
        };
    };
    let eol = detect_line_ending(text);
    let written_block = apply_line_ending(&block, eol);
    let double_eol = if eol == "\r\n" { "\r\n\r\n" } else { "\n\n" };
    if let Some((start, end)) = find_section(text) {
        if normalize_lf(&text[start..end]) == block {
            return Plan {
                action: AgentsMdAction::Unchanged,
                next: None,
                custom_lines: Vec::new(),
            };
        }
        return Plan {
            action: AgentsMdAction::Update,
            next: Some(format!("{}{written_block}{}", &text[..start], &text[end..])),
            custom_lines: custom_lines(&text[start..end], notes),
        };
    }
    if let Some((start, end)) = find_hand_written_section(text) {
        // Keep the blank line that separated the old section from what follows it.
        let rest = &text[end..];
        let separator = if rest.is_empty() { eol } else { double_eol };
        return Plan {
            action: AgentsMdAction::Replace,
            next: Some(format!(
                "{}{written_block}{separator}{}",
                &text[..start],
                rest.trim_start_matches(['\r', '\n'])
            )),
            custom_lines: custom_lines(&text[start..end], notes),
        };
    }
    let separator = if text.is_empty() || text.ends_with("\r\n\r\n") || text.ends_with("\n\n") {
        ""
    } else if text.ends_with('\n') {
        eol
    } else {
        double_eol
    };
    Plan {
        action: AgentsMdAction::Append,
        next: Some(format!("{text}{separator}{written_block}{eol}")),
        custom_lines: Vec::new(),
    }
}

fn read_existing(path: &Path) -> KomaResult<Option<String>> {
    if path.is_file() {
        Ok(Some(fs::read_to_string(path)?))
    } else {
        Ok(None)
    }
}

/// Shows what writing Koma's section (with `notes`) to `<project_root>/AGENTS.md` would do,
/// without writing.
pub fn preview_agents_md(
    project_root: &Path,
    notes: AgentsMdNotes<'_>,
) -> KomaResult<AgentsMdPreview> {
    let path = agents_md_path(project_root);
    let existing = read_existing(&path)?;
    let plan = plan(existing.as_deref(), notes);
    Ok(AgentsMdPreview {
        path: path.to_string_lossy().to_string(),
        action: plan.action,
        section: section_block(notes.global, notes.project),
        custom_lines: plan.custom_lines,
        current_section: existing.as_deref().and_then(current_section),
        claude_md: claude_md_link(project_root)?,
        backup_path: None,
    })
}

/// Creates `AGENTS.md`, appends Koma's section, or replaces an older or hand-written one.
/// Everything outside that section is left as it was. When `backup` is given and the file
/// changes, its previous content is saved there first (replacing an older backup).
pub fn write_agents_md(
    project_root: &Path,
    notes: AgentsMdNotes<'_>,
    backup: Option<&Path>,
) -> KomaResult<AgentsMdPreview> {
    let path = agents_md_path(project_root);
    let existing = read_existing(&path)?;
    if let Some(content) = plan(existing.as_deref(), notes).next {
        if let (Some(backup), Some(previous)) = (backup, existing.as_deref()) {
            if let Some(parent) = backup.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(backup, previous)?;
        }
        fs::write(&path, content)?;
    }
    preview_agents_md(project_root, notes)
}

/// Puts a backup back as the project's `AGENTS.md`. The backup is kept.
pub fn restore_agents_md(project_root: &Path, backup: &Path) -> KomaResult<()> {
    let content = fs::read_to_string(backup)?;
    fs::write(agents_md_path(project_root), content)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn creates_appends_updates_and_leaves_the_rest_alone() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let empty = AgentsMdNotes::default();
        assert_eq!(
            preview_agents_md(root, empty).unwrap().action,
            AgentsMdAction::Create
        );
        write_agents_md(root, empty, None).unwrap();
        assert_eq!(
            preview_agents_md(root, empty).unwrap().action,
            AgentsMdAction::Unchanged
        );

        let path = root.join(AGENTS_MD_FILE);
        fs::write(&path, "# Rules\n\nKeep this.").unwrap();
        assert_eq!(
            preview_agents_md(root, empty).unwrap().action,
            AgentsMdAction::Append
        );
        write_agents_md(root, empty, None).unwrap();
        let appended = fs::read_to_string(&path).unwrap();
        assert!(appended.starts_with("# Rules\n\nKeep this.\n\n<!-- koma:start -->"));

        let stale = appended.replace("koma prime", "koma old-command");
        fs::write(&path, format!("{stale}\nAfter the section.\n")).unwrap();
        assert_eq!(
            preview_agents_md(root, empty).unwrap().action,
            AgentsMdAction::Update
        );
        write_agents_md(root, empty, None).unwrap();
        let updated = fs::read_to_string(&path).unwrap();
        assert!(updated.contains("koma prime") && !updated.contains("old-command"));
        assert!(updated.starts_with("# Rules\n\nKeep this.\n\n"));
        assert!(updated.ends_with("<!-- koma:end -->\n\nAfter the section.\n"));
    }

    #[test]
    fn writes_agent_notes_and_replaces_a_hand_written_section() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let path = root.join(AGENTS_MD_FILE);
        let hand_written = "# Rules\n\n## Issue Tracking (Koma)\n\n- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.\n- The root uses CODE as its prefix.\n\n## Other\n\nKeep this.\n";
        fs::write(&path, hand_written).unwrap();

        let preview = preview_agents_md(root, AgentsMdNotes::default()).unwrap();
        assert_eq!(preview.action, AgentsMdAction::Replace);
        assert_eq!(
            preview.custom_lines,
            vec!["- The root uses CODE as its prefix."]
        );

        let notes = "- The root uses CODE as its prefix.";
        let with_notes = AgentsMdNotes {
            project: Some(notes),
            ..Default::default()
        };
        let written = write_agents_md(root, with_notes, None).unwrap();
        assert_eq!(written.action, AgentsMdAction::Unchanged);
        assert!(written.custom_lines.is_empty());
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.starts_with("# Rules\n\n<!-- koma:start -->\n## Issue Tracking (Koma)"));
        assert!(content.contains("repo-relative paths or placeholders.\n- The root uses CODE as its prefix.\n<!-- koma:end -->\n\n## Other\n\nKeep this.\n"));
        assert_eq!(content.matches("## Issue Tracking (Koma)").count(), 1);

        // Changing the notes makes the section stale; a hand edit inside it is reported.
        assert_eq!(
            preview_agents_md(root, AgentsMdNotes::default())
                .unwrap()
                .action,
            AgentsMdAction::Update
        );
        let edited = content.replace("<!-- koma:end -->", "- Added by hand.\n<!-- koma:end -->");
        fs::write(&path, edited).unwrap();
        assert_eq!(
            preview_agents_md(root, with_notes).unwrap().custom_lines,
            vec!["- Added by hand."]
        );
    }

    #[test]
    fn backs_up_before_writing_and_restores() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let backup = temp.path().join("backups").join("project.md");
        let path = root.join(AGENTS_MD_FILE);
        let empty = AgentsMdNotes::default();

        // Nothing to back up when the file is created, or when nothing changes.
        write_agents_md(root, empty, Some(&backup)).unwrap();
        assert!(!backup.exists());
        write_agents_md(root, empty, Some(&backup)).unwrap();
        assert!(!backup.exists());

        let before = fs::read_to_string(&path).unwrap();
        write_agents_md(
            root,
            AgentsMdNotes {
                project: Some("- A note."),
                ..Default::default()
            },
            Some(&backup),
        )
        .unwrap();
        assert_eq!(fs::read_to_string(&backup).unwrap(), before);
        assert!(AgentsMdAction::Update.is_outdated() && !AgentsMdAction::Append.is_outdated());

        let preview = preview_agents_md(root, empty).unwrap();
        assert!(
            preview
                .current_section
                .unwrap()
                .ends_with("- A note.\n<!-- koma:end -->")
        );

        restore_agents_md(root, &backup).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), before);
        assert!(backup.exists());
    }

    #[test]
    fn links_claude_md_to_agents_md_once() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        assert_eq!(claude_md_link(root).unwrap(), None);
        let path = root.join(CLAUDE_MD_FILE);
        fs::write(&path, "# Project\n").unwrap();
        assert_eq!(
            claude_md_link(root).unwrap(),
            Some(ClaudeMdLink::NotImported)
        );
        link_claude_md(root).unwrap();
        link_claude_md(root).unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "# Project\n\n@AGENTS.md\n"
        );
        assert_eq!(claude_md_link(root).unwrap(), Some(ClaudeMdLink::Imported));
    }

    #[test]
    fn retires_replaced_koma_section_lines_without_custom_notes() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let previous = "\
# Rules

<!-- koma:start -->
## Issue Tracking (Koma)

- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.
- Use the `koma` MCP server (`koma mcp`) for structured updates and comments.
- Log implementation notes with `koma_add_comment` (`author_type: \"agent\"`) instead of overwriting descriptions.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments and checks only through Koma (MCP or CLI); never edit `.tasks/` files by hand, as that causes sync divergences.
<!-- koma:end -->
";
        fs::write(root.join(AGENTS_MD_FILE), previous).unwrap();

        let preview = preview_agents_md(root, AgentsMdNotes::default()).unwrap();
        assert_eq!(preview.action, AgentsMdAction::Update);
        assert!(
            preview.custom_lines.is_empty(),
            "{:?}",
            preview.custom_lines
        );
    }

    #[test]
    fn updates_prior_four_bullet_koma_section_cleanly_without_custom_notes() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let previous = "\
# Rules

<!-- koma:start -->
## Issue Tracking (Koma)

- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.
- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: \"agent\"`) instead of overwriting descriptions.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments and checks only through Koma (MCP or CLI); never edit `.tasks/` files by hand, as that causes sync divergences.
<!-- koma:end -->
";
        fs::write(root.join(AGENTS_MD_FILE), previous).unwrap();

        let preview = preview_agents_md(root, AgentsMdNotes::default()).unwrap();
        assert_eq!(preview.action, AgentsMdAction::Update);
        assert!(
            preview.custom_lines.is_empty(),
            "{:?}",
            preview.custom_lines
        );
        let with_note = AgentsMdNotes {
            project: Some("- Keep this project note."),
            ..Default::default()
        };
        write_agents_md(root, with_note, None).unwrap();
        let updated = fs::read_to_string(root.join(AGENTS_MD_FILE)).unwrap();
        assert!(updated.contains("Structure agent comments for quick scanning"));
        assert!(updated.contains("with your model name, not your harness name"));
        assert!(updated.contains("Record your reasoning effort with each comment"));
        assert!(updated.contains("`koma.db` is the sole source of truth"));
        assert!(updated.contains("Before committing, check all staged files"));
        assert!(updated.contains("- Keep this project note."));
    }

    #[test]
    fn retires_legacy_dot_tasks_section_lines_cleanly_without_custom_notes() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let previous = "\
# Rules

<!-- koma:start -->
## Issue Tracking (Koma)

- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.
- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: \"agent\"`) instead of overwriting descriptions.
- Structure agent comments for quick scanning: lead with a plain-English `> [!abstract] TL;DR` callout (1–2 sentences, no file paths or code symbols), follow with short plain-English bullets, tuck file paths, symbols and commands inside a collapsed `> [!note]- Technical Details` callout, and end with a single-line status strip (`> [!tip] **Now:** ...` for ready/done, `> [!info] **Now:** ...` for review, `> [!warning] **Now:** ...` for blocked/partial). Preserve `**Pass**` and `**Deferred**` first-line headings when applicable.
- Sign comments and check runs with your model name, not your harness name (`Gemini`, not `Antigravity`). Include the version only if your system prompt or environment states it (`Claude Opus 5.6`); otherwise use the family name alone (`Claude`). Never guess a version.
- Record your reasoning effort with each comment (`comment_reasoning_effort` on `koma_update_task`, `reasoning_effort` on `koma_add_comment`) only when your environment or system prompt states it. In Claude Code, run `echo $CLAUDE_EFFORT` in the Bash tool (the `koma` CLI reads it by itself there). Leave it out when unknown; never guess.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments and checks only through Koma (MCP or CLI); never edit `.tasks/` files by hand, as that causes sync divergences.
- Stage and commit only `.tasks/` files for tasks you worked on (`agent-ready`, active, `review`, or `done`); never commit unready backlog drafts (`triage`/`pending` without `agent-ready`) or unrelated `.tasks/` files.
- Before committing, check all staged files (code, docs, `.tasks/`, and attachments) for secrets and identifying information (local user paths such as `C:\\Users\\<name>\\...`, emails, real names, private URLs) and replace with repo-relative paths or placeholders; if identifying info is inside a `.tasks/` file, update it through Koma or leave that `.tasks/` file unstaged and tell the user rather than editing `.tasks/` by hand.
<!-- koma:end -->
";
        fs::write(root.join(AGENTS_MD_FILE), previous).unwrap();

        let preview = preview_agents_md(root, AgentsMdNotes::default()).unwrap();
        assert_eq!(preview.action, AgentsMdAction::Update);
        assert!(
            preview.custom_lines.is_empty(),
            "{:?}",
            preview.custom_lines
        );
    }

    #[test]
    fn combines_global_addendum_and_project_notes_and_ignores_known_global_lines() {
        let bullet_both = section_block(Some("- Global rule."), Some("- Project rule."));
        assert!(bullet_both.contains(
            "repo-relative paths or placeholders.\n- Global rule.\n- Project rule.\n<!-- koma:end -->"
        ));

        let prose_global_bullet_project =
            section_block(Some("Global prose."), Some("- Project rule."));
        assert!(prose_global_bullet_project.contains(
            "repo-relative paths or placeholders.\n\nGlobal prose.\n\n- Project rule.\n<!-- koma:end -->"
        ));

        let bullet_global_prose_project =
            section_block(Some("- Global rule."), Some("Project prose."));
        assert!(bullet_global_prose_project.contains(
            "repo-relative paths or placeholders.\n- Global rule.\n\nProject prose.\n<!-- koma:end -->"
        ));

        let temp = TempDir::new().unwrap();
        let root = temp.path();
        write_agents_md(
            root,
            AgentsMdNotes {
                global: Some("- Old global rule."),
                project: Some("- Keep project rule."),
                known_global_lines: &[],
            },
            None,
        )
        .unwrap();

        // Opting out or editing global notes never flags retired/known global lines as custom lines.
        let known = vec!["- Old global rule.".to_string()];
        let opted_out = preview_agents_md(
            root,
            AgentsMdNotes {
                global: None,
                project: Some("- Keep project rule."),
                known_global_lines: &known,
            },
        )
        .unwrap();
        assert_eq!(opted_out.action, AgentsMdAction::Update);
        assert!(opted_out.custom_lines.is_empty());
        assert!(!opted_out.section.contains("Old global rule."));
        assert!(opted_out.section.contains("- Keep project rule."));
    }

    #[test]
    fn treats_matching_crlf_files_as_unchanged_and_preserves_crlf_on_write() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();
        let path = root.join(AGENTS_MD_FILE);
        let notes = AgentsMdNotes {
            global: Some("- Global CRLF note.\r\n- Second global line."),
            project: Some("- Project CRLF note."),
            known_global_lines: &[],
        };
        let lf_block = section_block(notes.global, notes.project);
        assert!(!lf_block.contains("\r\n"));

        let crlf_file = format!("# Rules\r\n\r\n{}\r\n", lf_block.replace('\n', "\r\n"));
        fs::write(&path, &crlf_file).unwrap();
        let preview = preview_agents_md(root, notes).unwrap();
        assert_eq!(preview.action, AgentsMdAction::Unchanged);
        assert!(preview.custom_lines.is_empty());

        // Appending and updating on CRLF files preserve CRLF throughout.
        fs::write(&path, "# Rules\r\n\r\nKeep this.\r\n").unwrap();
        assert_eq!(
            preview_agents_md(root, AgentsMdNotes::default())
                .unwrap()
                .action,
            AgentsMdAction::Append
        );
        write_agents_md(root, AgentsMdNotes::default(), None).unwrap();
        let appended = fs::read_to_string(&path).unwrap();
        assert!(appended.contains("\r\n<!-- koma:start -->\r\n"));
        assert!(!appended.replace("\r\n", "").contains('\n'));

        let stale = appended.replace("koma prime", "koma old");
        fs::write(&path, stale).unwrap();
        assert_eq!(
            preview_agents_md(root, AgentsMdNotes::default())
                .unwrap()
                .action,
            AgentsMdAction::Update
        );
        write_agents_md(root, AgentsMdNotes::default(), None).unwrap();
        let updated = fs::read_to_string(&path).unwrap();
        assert!(updated.contains("koma prime") && !updated.contains("koma old"));
        assert!(!updated.replace("\r\n", "").contains('\n'));
    }
}
