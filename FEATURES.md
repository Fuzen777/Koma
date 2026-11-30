---
type: General Documentation
---
# Koma Features

> [!abstract]
> Tracks user-facing capabilities as implementation phases ship across `koma-core`, the `koma` CLI/MCP server, and the Tauri v2 Windows desktop shell.

---

## Current Status

- **Workspace and Core Engine (`koma-core`)**: Local-first `.tasks/project.json` and `ID-###.json` storage, SQLite WAL mirror with FTS5 full-text search, `ready` blocker filtering, fractional column ordering, Linear-style comments, cross-project moves with `aliases[]` and `@ID-###` mention rewriting, 3-way repo/app divergence sync, and debounced filesystem watching.
- **Standalone CLI and Stdio MCP Server (`koma`)**: Subcommands for `init`, `projects`, `list`, `ready`, `show`, `create`, `update`, `comment`, `move`, `delete`, `sync-status`, `sync`, `templates`, `prime`, and `mcp` with automatic subdirectory project discovery, strict `--json` envelopes, and 11 JSON-RPC 2.0 MCP tools.
- **Portable Distribution** — The portable build publishes the desktop app and its matching CLI together. Configure a local MCP client to launch `cli\koma.exe` from the published folder with the argument `mcp`.
- **Tauri v2 Desktop Shell and Navigation Foundation (`Koma`)**: Settings → Appearance shows Mica, Acrylic, and Off as three joined segments with mouse and arrow-key selection; Off is the default. The default right-click menu appears only in text fields and over selected text. The backdrop applies immediately and is remembered on restart. Windows Light and Dark Modes follow the system preference across the board, sidebar, and task drawer. Frameless Windows 11 Mica shell with native window caption controls, collapsible sidebar with Command Center, tracked projects (`review` and divergence count badges), Templates, Settings, live watcher query invalidation, bottom-right toast stack, and Windows `event.code` `Ctrl` shortcuts (`Ctrl+K`, `Ctrl+Shift+N` default with Settings rebind, `Ctrl+/`).
- **Command Center and Project Triage Views (`Board`, `List`, `Parked`, `Archive`)**: Cross-project Needs Review / Active / Needs Triage buckets with quick status actions, customizable Kanban columns with `@dnd-kit` drag-and-drop fractional ordering and `Done` column recency cutoff, dense filterable/sortable List table with inline status/type/priority/Quick Win controls, dedicated Parked and full-history Archive views, and viewport-clamped 450 ms Hover Preview Cards.
- **Task Authoring, Detail Drawer, Markdown Links, Comments, and Templates**: `1–10` stepped `PrioritySlider`, `NewTaskModal` with project default template pre-selection and dirty-edit switch confirmation, `@` cross-project/alias autocomplete inside description and comment editors, `MarkdownBody` turning `@ID-###` references outside code into clickable/hoverable task chips, expandable `TaskDrawer` with debounced/blur auto-save, focus-aware watcher conflict banner, cross-project **Move to Project…** with optional mention rewriting, Linear-style `human`/`agent` comments, and full global/project template editor (`TemplatesView`).
- **Command Palette, Settings, and Divergence Sync UI**: `Ctrl+K` Command Palette with cross-project FTS5 search (including task aliases), quick project/view navigation, and `New Task` command; comprehensive `SettingsView` for watched folders, pinning or initializing `.tasks/` repos, per-project display name/prefix/default template/taxonomy & board-column configuration, global `Done` cutoff, `New Task` shortcut rebind (`Ctrl+Shift+N` default), and copyable MCP / `AGENTS.md` setup snippets; and `DivergenceBanner` + `DivergenceModal` with per-task **Keep App** / **Keep Repo** conflict resolution and impact-counted confirmations before project-wide **Push App to Repo** / **Pull Repo to App** sync.
