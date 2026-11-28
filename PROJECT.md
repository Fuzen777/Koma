---
type: General Documentation
---
# Koma

> [!abstract]
> Koma (駒 — board piece or tile) is a local-first Windows desktop project management and issue triage app built with Tauri v2 and a shared Rust core. Designed for both humans and AI coding agents across multiple projects (such as Tsundoku, Kotodama, and Enshrouded Mods), it replaces manually formatted per-repo `TODO.md` files with structured, Git-backed tasks, fast cross-project views, and a unified CLI and MCP surface.

---

## Goal

Managing project tasks in a single `TODO.md` file becomes brittle as projects grow because every item has to be formatted, sorted, and categorized by hand. Koma gives humans a fast, visual triage and Kanban workspace while giving coding agents a reliable, token-efficient interface over the exact same project data.

---

## Resolved Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Name and CLI | Koma (`koma`) | Short CLI binary name that sits naturally beside Kotodama and Tsundoku |
| Architecture and Stack | Tauri v2 Cargo workspace (`core` library, Tauri `app`, standalone `koma` CLI/MCP binary) with React 19, TypeScript, Vite, Tailwind v4, and Lucide | Fast startup and responsiveness compared to Electron, aligned with Tsundoku, with one shared core ensuring GUI, CLI, and MCP logic never drift |
| Per-Task File Format | One pretty-printed `.json` file per task (`ID-###.json`) plus `project.json` inside each project's `.tasks/` folder; Markdown text in `description` and `comments[].body` | Eliminates Markdown/YAML delimiter fragility, handles structured Linear-style comments and aliases cleanly, keeps Git diffs isolated per task, and stays readable for agents through `koma` |
| Storage and Branch Sync | Per-project `.tasks/` files stay inside each project repo, mirrored by an app-level SQLite layer with 3-way divergence sync in v1 | Keeps tasks versioned with each project for Git/GitHub backups while enabling cross-project speed and preventing branch switches from silently erasing or hiding tasks |
| Project Discovery | Watched parent folders for auto-discovery plus manually pinned external projects; top-level app config acts as an index while per-project settings live in `.tasks/project.json` | Zero-friction discovery for repositories under `Coding/` without breaking support for standalone folders elsewhere |
| Triage Axes | `type`, `status`, `priority` (`1–10`), and `labels` | Lightweight triage without Jira/Linear bloat while remaining structured for filtering and agent queries |
| Priority Scale | `1–10` scale (`10 = Highest`, `1 = Lowest`, default `5`), set in one click via a stepped slider | Intuitive left-to-right urgency scale for rapid triage |
| Status Customization | Customizable `status` names, visibility, and display order per project, each mapped to one of six semantic groups (`triage`, `pending`, `active`, `review`, `done`, `parked`) | Gives every project full control over board columns while allowing global views and agent logic to understand every project consistently |
| Built-In Quick Win | Built-in `quick-win` label (alongside tags such as `only-if-proven-necessary`) | Keeps the schema simple while supporting one-click triage and filtering for fast, low-risk tasks |
| IDs and Cross-Project Moves | Linear-style `ID-###` (prefix of any length or case) allocated through `core`; moving a task across projects assigns a new ID and stores old IDs in `aliases[]` | Prevents ID collisions across GUI/agent edits and preserves existing `@ID-###` links and commit references after a move |
| Comments | Linear-style chronological `comments[]` thread inside each task's `.json` (`human` vs `agent` author, Markdown body, timestamps) | Keeps agent progress logs, blockers, and verification summaries separate from the original task specification |
| Task Editing and Saving | New Task modal with templates, slide-over Detail Drawer (with expand toggle), and auto-save on change/blur | Matches Linear's zero-friction editing speed while keeping board context visible |
| Agent Interface | Both CLI (`--json`) and stdio MCP server (`koma mcp`) in v1; agents can move tasks to `Done` freely under `AGENTS.md` guidance | CLI works everywhere in scripts/terminals; MCP avoids Windows shell-escaping issues for multi-line Markdown |
| Visual Direction | Frosted glass / Mica aesthetic following the workspace's shared `DESIGN.md`, applied primarily to window and chrome layers | Preserves readability and drag-and-drop smoothness; exact tokens and signature color remain open for Koma's `DESIGN.md` |

---

## Storage and Sync Model

1. **Repo Source of Truth (`.tasks/`)**
   - Each tracked project stores `.tasks/project.json` (project name, `ID` prefix, `next_id`, default template, custom `type`/`status`/`label` configuration, and project templates) alongside one pretty-printed `ID-###.json` file per task.
   - Watching one or more parent directories automatically discovers `.tasks/` folders, while manually pinned paths handle projects outside watched roots.
2. **App-Level SQLite Mirror**
   - Every mutation performed through the GUI, CLI, or MCP server updates both the project's `.tasks/` file and the app's SQLite database together, so normal work produces zero divergence.
   - SQLite also backs fast cross-project queries, `@ID-###` autocomplete, hover previews, and global search.
3. **Three-Way Divergence Detection and Sync**
   - SQLite stores `last_synced_hash` and `last_synced_branch` per task alongside explicit deletion tombstones.
   - External filesystem changes (such as switching Git branches, pulling updates, or manual edits) are flagged as divergences rather than blindly overwriting SQLite or wiping tasks missing on another branch.
   - Projects and individual tasks expose one-click resolution in the UI: whole-project **Push App to Repo** or **Pull Repo to App**, and per-task **Keep App** or **Keep Repo**.

---

## Data Schema

### Task File (`ID-###.json`)

| Field | Type | Purpose |
| --- | --- | --- |
| `schema_version` | Integer (`1`) | Enables clean forward schema migrations |
| `id` | String (`KOTO-014`) | Current project-scoped Linear-style identifier (prefix of any length and case) |
| `aliases` | String array | Previous IDs retained when a task is moved between projects so `@ID-###` links still resolve |
| `title` | String | Concise task summary |
| `description` | String (Markdown) | Task body supporting Markdown rendering and `@ID-###` task links |
| `type` | String | Category such as `bug`, `feature`, `improvement`, `task`, or project-defined types |
| `status` | String | Current workflow status, mapped to a semantic group in `project.json` |
| `priority` | Integer (`1–10`) | Urgency rating (`10 = Highest`, `1 = Lowest`, default `5`) |
| `labels` | String array | Built-in tags (such as `quick-win`) and custom project/global tags |
| `order` | Number | Fractional rank for drag-and-drop ordering within a column so reordering modifies only the moved task's file |
| `parent` | String or `null` | Optional parent task ID for hierarchical grouping (reserved in v1, graphed in v2+) |
| `blocked_by` | String array | Optional blocking task IDs (used by agent `ready` queries in v1, graphed in v2+) |
| `comments` | Object array | Chronological Linear-style entries (`id`, `author`, `author_type`, `body`, `created_at`, `updated_at`) |
| `created_at` / `updated_at` / `closed_at` | ISO-8601 timestamps | Audit trail, sorting, and cutoff filtering for recently closed tasks on the Board |

### Project Config (`.tasks/project.json`)

Stores the project's display name, ID prefix, sequential `next_id` counter, default New Task template, custom `type` and `label` definitions, and an ordered list of visible/hidden `status` entries (each declaring its semantic group).

---

## User Interface and Workflow

1. **Sidebar and Global Navigation**
   - **Command Center**: top-level view aggregating `triage`, `active`, and `review` work across all projects so items needing attention are visible in one place.
   - **Command Palette (`Ctrl+K`)**: fast cross-project search, jump-to-task, and quick task creation (implementing `Ctrl` letter shortcuts using Windows virtual keys per workspace rules).
   - **Projects List**: shows each discovered or pinned project with subtle badges for tasks waiting in `review` and any active repo/SQLite divergence.
   - **Templates and Settings**: global template management, watched folders, pinned projects, and app preferences.
2. **Per-Project Views**
   - **Board**: drag-and-drop Kanban columns in the project's configured status order; the `done` column surfaces only the most recently closed tasks.
   - **List**: dense, sortable table for rapid batch triaging and filtering by `type`, `status`, `priority`, and `labels`.
   - **Parked**: dedicated view for deferred items (`Later` / `In Consideration`) so they do not clutter the active Kanban board.
   - **Archive**: searchable history of all completed `done` tasks.
3. **Creation, Detail Drawer, and Previews**
   - **New Task Modal**: opens with the project's default template pre-selected (supporting shared global templates and per-project overrides); switching templates only replaces body scaffolding when untouched or after confirmation.
   - **Slide-Over Detail Drawer**: opens beside the board with an expand button for long Markdown descriptions and Linear-style comment threads; auto-saves on change/blur with a focus-aware watcher guard so external agent writes do not overwrite an active text edit.
   - **Shared Hover Preview Card**: triggered on Kanban cards (after a brief hover delay) and on `@ID-###` links inside descriptions/comments, showing ID, title, `type`/`status`/`priority`/`labels`, and the first few lines of description.

---

## Agent Interface

1. **Unified `koma` Binary**
   - Built on the same Rust `core` crate as the desktop app so validation, ID allocation, template defaults, and SQLite mirroring behave identically.
   - Auto-resolves the active project from the current working directory (matching `.tasks/` or the app index) with an explicit `--project` flag for cross-project operations.
2. **CLI and MCP Surface**
   - **CLI (`koma ... --json`)**: fast sub-millisecond commands for scripts and terminal workflows.
   - **MCP Server (`koma mcp`)**: stdio Model Context Protocol server for coding agents, avoiding Windows shell-escaping issues on multi-line Markdown descriptions and comments.
   - **Core Operations**: `list`, `ready` (unblocked `pending`/`triage` tasks sorted by priority), `show` (task details, comments, and `@` references), `create`, `update`, `comment` (`author_type: "agent"`), `move` (with automatic `aliases[]` tracking), and `sync-status`.
3. **Human-Agent Handoff**
   - Agents typically move completed work into `review` with a verification comment summarizing changes and checks run, while retaining permission to move tasks to `done` when directed by `AGENTS.md` or user instructions.

---

## Scope

### Version 1

- Watched-folder discovery, manual project pinning, and `.tasks/` (`project.json` + `ID-###.json`) storage.
- App-level SQLite mirror, live file watching, and 3-way divergence sync (whole-project and per-task).
- Global Command Center, `Ctrl+K` Command Palette, and per-project Board, List, Parked, and Archive views.
- Custom `type`/`status` (with semantic groups and display order), `1–10` priority slider, built-in `quick-win` label, fractional column ordering, and cross-project moves with `aliases[]`.
- Shared and per-project templates, New Task modal, slide-over Detail Drawer with auto-save, Markdown descriptions with `@ID-###` links, shared Hover Preview Card, and Linear-style `comments[]`.
- `parent` and `blocked_by` metadata fields (powering agent `ready` filtering in v1).
- Standalone `koma` binary exposing both `--json` CLI commands and `koma mcp` over stdio.
- Tauri v2 Windows desktop UI with Mica backdrop aligned with `DESIGN.md`.

### Ideas for Later

- **Dependency and Hierarchy Graph**: interactive visualization built on the `parent` and `blocked_by` fields stored since v1.
- **Two-Way GitHub Issues Integration**: sync from GitHub Issues and opt-in sync to GitHub Issues configurable per template or per task.
- **Optional Per-Project Git Auto-Commit**: automatically stage and commit `.tasks/` changes only when enabled per project, leaving unrelated code working trees untouched.
- **Richer Editor and Bulk Tools**: WYSIWYG Markdown mode (if raw Markdown plus preview proves limiting) and multi-select batch operations in List view.

---

## Open Decisions

- **App `DESIGN.md` Declarations**: choose Koma's signature hue, layout density (`Compact` vs `Comfortable`), icon set, and exact translucent/frosted-glass token mappings.
- **Repository Setup**: decide when to initialize Koma's dedicated Git repository, private GitHub remote, and `koma/` code subfolder layout prior to implementation.
