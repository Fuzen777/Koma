//! Shared agent-priming context used by both `koma prime` (CLI) and `koma_prime` (MCP).

use std::path::Path;

use serde::Serialize;

use crate::engine::Engine;
use crate::error::KomaResult;
use crate::mcp_core::MCP_TOOL_NAMES;
use crate::model::{ProjectSummary, StatusGroup, SubprojectDef, VersionSource};

#[derive(Debug, Clone, Serialize)]
pub struct PrimeStatusEntry {
    pub id: String,
    pub label: String,
    pub group: StatusGroup,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrimeLabelEntry {
    pub id: String,
    pub label: String,
}

/// Expected Markdown headings for a template that enforces its structure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PrimeTemplateHeadings {
    pub template: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_type: Option<String>,
    pub headings: Vec<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub allow_empty_headers: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrimeProjectEntry {
    pub uid: String,
    pub name: String,
    pub prefix: String,
    /// The project's folder.
    pub path: String,
    pub open_count: u32,
    pub review_count: u32,
    pub triage_count: u32,
    pub divergence_count: u32,
    pub types: Vec<String>,
    pub labels: Vec<PrimeLabelEntry>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub template_headings: Vec<PrimeTemplateHeadings>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub subprojects: Vec<SubprojectDef>,
    pub statuses: Vec<PrimeStatusEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version_source: Option<VersionSource>,
    /// The project's own instructions for agents, in Markdown.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_notes: Option<String>,
    /// The project's AGENTS.md has an older Koma section.
    pub agents_md_outdated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CompactSubprojectEntry {
    pub id: String,
    pub name: String,
}

/// A tracked project as agents see it in listings: enough to pick one, find its folder and name
/// its subprojects, without its configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CompactProjectEntry {
    pub uid: String,
    pub name: String,
    pub prefix: String,
    /// The project's folder.
    pub path: String,
    pub open_count: u32,
    pub triage_count: u32,
    pub pending_count: u32,
    pub active_count: u32,
    pub review_count: u32,
    pub agent_ready_count: u32,
    pub agent_unready_count: u32,
    pub divergence_count: u32,
    pub is_pinned: bool,
    pub is_archived: bool,
    /// Subprojects that aren't archived.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub subprojects: Vec<CompactSubprojectEntry>,
}

impl From<&ProjectSummary> for CompactProjectEntry {
    fn from(summary: &ProjectSummary) -> Self {
        Self {
            uid: summary.uid.clone(),
            name: summary.name.clone(),
            prefix: summary.prefix.clone(),
            path: summary.path.clone(),
            open_count: summary.open_count,
            triage_count: summary.triage_count,
            pending_count: summary.pending_count,
            active_count: summary.active_count,
            review_count: summary.review_count,
            agent_ready_count: summary.agent_ready_count,
            agent_unready_count: summary.agent_unready_count,
            divergence_count: summary.divergence_count,
            is_pinned: summary.is_pinned,
            is_archived: summary.is_archived,
            subprojects: summary
                .config
                .subprojects
                .iter()
                .filter(|sub| !sub.archived)
                .map(|sub| CompactSubprojectEntry {
                    id: sub.id.clone(),
                    name: sub.name.clone(),
                })
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PrimePayload {
    pub active_project: Option<PrimeProjectEntry>,
    /// Projects that aren't archived; left out when a project is active, unless asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub projects: Option<Vec<CompactProjectEntry>>,
    pub workflow: Vec<&'static str>,
    pub mcp_tools: Vec<&'static str>,
}

/// Builds structured priming context and human-readable Markdown summary for agents. The payload
/// lists the other projects when none is active, or when `include_projects` asks for them.
pub fn build_prime(
    engine: &Engine,
    cwd: &Path,
    project_selector: Option<&str>,
    include_projects: bool,
) -> KomaResult<(PrimePayload, String)> {
    // Resolving registers a project Koma hasn't seen yet, so it comes before listing them.
    let active_proj = match project_selector.map(str::trim).filter(|s| !s.is_empty()) {
        Some(selector) => Some(engine.resolve_project_for_cwd(cwd, Some(selector))?),
        None => engine.resolve_project_for_cwd(cwd, None).ok(),
    };
    let projects = engine.list_projects_summary()?;
    let active_summary = active_proj
        .as_ref()
        .and_then(|proj| projects.iter().find(|s| s.uid == proj.uid).cloned());

    let active_entry = active_summary.as_ref().map(|summary| {
        let mut statuses = summary.config.statuses.clone();
        statuses.sort_by_key(|s| s.order);
        let template_headings = engine
            .list_templates(Some(&summary.uid))
            .unwrap_or_default()
            .into_iter()
            .filter(crate::template_structure::is_structured)
            .map(|template| {
                let headings = crate::template_structure::template_sections(&template)
                    .into_iter()
                    .map(|section| section.heading)
                    .collect();
                PrimeTemplateHeadings {
                    template: template.id,
                    task_type: template.default_type,
                    headings,
                    allow_empty_headers: template.allow_empty_headers,
                }
            })
            .collect();
        PrimeProjectEntry {
            uid: summary.uid.clone(),
            name: summary.name.clone(),
            prefix: summary.prefix.clone(),
            path: summary.path.clone(),
            open_count: summary.open_count,
            review_count: summary.review_count,
            triage_count: summary.triage_count,
            divergence_count: summary.divergence_count,
            types: summary.config.types.iter().map(|t| t.id.clone()).collect(),
            labels: summary
                .config
                .labels
                .iter()
                .map(|label| PrimeLabelEntry {
                    id: label.id.clone(),
                    label: label.label.clone(),
                })
                .collect(),
            template_headings,
            subprojects: summary
                .config
                .subprojects
                .iter()
                .filter(|sub| !sub.archived)
                .cloned()
                .collect(),
            statuses: statuses
                .into_iter()
                .map(|s| PrimeStatusEntry {
                    id: s.id,
                    label: s.label,
                    group: s.group,
                })
                .collect(),
            version_source: summary.config.version_source.clone(),
            agent_notes: summary.config.agent_notes.clone(),
            agents_md_outdated: engine
                .preview_agents_md(&summary.uid)
                .is_ok_and(|preview| preview.action.is_outdated()),
        }
    });

    let mut text = String::from("# Koma Agent Context\n\n");
    if let Some(active) = &active_entry {
        text.push_str(&format!(
            "Active Project: {} (prefix: {})\nCounts: {} open, {} triage, {} review, {} diverged\n",
            active.name,
            active.prefix,
            active.open_count,
            active.triage_count,
            active.review_count,
            active.divergence_count
        ));
        text.push_str(&format!("Valid Types: {}\n", active.types.join(", ")));
        if !active.template_headings.is_empty() {
            text.push_str("Structured Template Headings (other headings go under ## Notes):\n");
            for entry in &active.template_headings {
                let optional = if entry.allow_empty_headers {
                    " (empty sections optional)"
                } else {
                    ""
                };
                text.push_str(&format!(
                    "- {}: {}{}\n",
                    entry.template,
                    entry.headings.join(", "),
                    optional
                ));
            }
        }
        if !active.subprojects.is_empty() {
            text.push_str("Subprojects (set with --subproject / `subproject`):\n");
            for sub in &active.subprojects {
                let mut line = format!("- {} ({})", sub.id, sub.name);
                if let Some(folder) = &sub.folder {
                    line.push_str(&format!(", folder {folder}"));
                }
                if let Some(description) = &sub.description {
                    line.push_str(&format!(": {description}"));
                }
                text.push_str(&line);
                text.push('\n');
            }
        }
        let status_list: Vec<String> = active
            .statuses
            .iter()
            .map(|s| format!("{} ({:?})", s.id, s.group))
            .collect();
        if active.agents_md_outdated {
            text.push_str("Warning: this project's AGENTS.md has an out-of-date Koma section. Tell the user, who can refresh it in Koma (Settings, AGENTS.md) or with `koma agents-md --write`.\n");
        }
        text.push_str(&format!("Valid Statuses: {}\n\n", status_list.join(", ")));
    } else {
        let visible: Vec<&ProjectSummary> = projects.iter().filter(|p| !p.is_archived).collect();
        text.push_str(&format!("Tracked Projects: {}\n", visible.len()));
        for proj in visible {
            text.push_str(&format!(
                "- {} [{}]: {} open, {} review, {} diverged\n",
                proj.name, proj.prefix, proj.open_count, proj.review_count, proj.divergence_count
            ));
        }
        text.push('\n');
    }

    text.push_str("Workflow Rules:\n");
    text.push_str("1. Prefer MCP when connected (`koma_prime`, `koma_ready_tasks`), and fall back to CLI (`koma ready --json`) otherwise.\n");
    text.push_str("2. Never silently overwrite `.tasks/*.json` manually when updating status; use MCP tools or `koma update` / `koma comment`.\n");
    text.push_str("3. Record progress in agent comments (`koma_update_task` with `comment`, or `koma_add_comment` / `koma comment`) instead of mutating task descriptions, and sign them with your model name (never your harness name; add the version only if your environment states it) and your reasoning effort when your environment states it (never guessed).\n");
    text.push_str("4. Move tasks into a `review` semantic status when work is ready for human sign-off, rather than straight to `done` unless asked, and set a user-facing `changelog_entry` (leave empty for chores) plus optional kebab-case Lucide `changelog_icon` (e.g. `app-window`); create structured manual checks with `koma_create_check` (`sections: { main, sub }` with optional subheaders & inline `expected`, plus initial `run` evidence) and revise them with `koma_update_check`.\n");
    text.push_str("5. Commit only .tasks/ files for tasks you worked on (never unready triage/pending drafts without agent-ready), and check all staged files (code, docs, .tasks/, attachments) for secrets or identifying local info before committing—if found in .tasks/, update via Koma or leave unstaged and inform the user.\n");

    let listed_projects = (include_projects || active_entry.is_none()).then(|| {
        projects
            .iter()
            .filter(|project| !project.is_archived)
            .map(CompactProjectEntry::from)
            .collect()
    });
    let payload = PrimePayload {
        active_project: active_entry,
        projects: listed_projects,
        workflow: vec![
            "Inspect unblocked tasks with `koma_ready_tasks` (or `koma ready --json`).",
            "Fetch full task context and `@ID-###` mentions with `koma_get_task` (or `koma show <ID> --json`).",
            "Update tasks and log agent notes in one call via `koma_update_task` with `comment` (or `koma_add_comment` / `koma comment`), signed with your model name (never your harness name; add the version only if your environment states it) and your reasoning effort when your environment states it (never guessed).",
            "Create structured manual checks (`sections.main` / `sections.sub` with optional subheaders & inline `expected`) and initial agent evidence via `koma_create_check` (revise with `koma_update_check`).",
            "Verify branch consistency anytime with `koma_sync_status` (or `koma sync-status --json`).",
            "Commit only `.tasks/` files for worked-on tasks (never unready drafts) and check all staged files for secrets or identifying local info; if found in `.tasks/`, update via Koma or leave unstaged and inform the user.",
        ],
        mcp_tools: MCP_TOOL_NAMES.to_vec(),
    };

    Ok((payload, text))
}
