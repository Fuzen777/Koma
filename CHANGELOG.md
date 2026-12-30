# Changelog

All notable changes to Koma follow Semantic Versioning (`Major.Minor.Patch`).

## 0.4.0 - 2026-12-30

### Features

- **Git Status and Sync** - **All Projects** shows each repository's branch, uncommitted files and commits to push or pull, with **Fetch**, **Pull**, **Push** and **Sync All**. Koma never forces, discards or merges anything: it tells you what's in the way instead. <!-- icon: git-branch -->
- **Icons Without Choosing One** - A project without a chosen icon shows the one its folder has in Windows, and a subproject shows one that matches its name, such as a phone for Phone App. **Settings → Appearance** turns off the subproject ones. <!-- icon: folder -->
- **Follow-Up From a Check** - Running a check can now open **New Task** with what failed already written down, then send the tasks back or mark them done once it's created. <!-- icon: corner-down-right -->
- **Check Ticks Are Kept** - Leaving a check half done keeps your ticks, notes and summary until you record the run or reset it. Checks you've started say so in the list. <!-- icon: list-todo -->
- **Sent Back Label** - Tasks you send back from a check or **Command Center** are labeled **Sent Back** until they return to Review or Done. <!-- icon: undo-2 -->

### Improved

- **New Look** - Koma now matches the other apps, with clearer buttons, fields and menus, larger text, and project tabs that no longer cover the search field. <!-- icon: palette -->
- **Window Transparency** - **Settings → Appearance** adds Mica Alt and a strength slider, and remembers a separate choice for Dark and Light. <!-- icon: blend -->
- **Clearer Drag and Drop** - A card you drag on the board opens a slot where it will land, and reorderable rows can be dragged from anywhere on the row. <!-- icon: move -->
- **Label Icons and Clearer Ongoing Tasks** - Every built-in label has its own icon. Ongoing tasks no longer count as work to finish, sit in their own group at the bottom of each column, and ask before being marked done. <!-- icon: infinity -->
- **Personal Addendum for Koma's Skills** - **Settings → Setup** has a box for your own instructions to Grill, Work and Cycle, which stay in place when Koma updates the skills. <!-- icon: file-pen-line -->
- **Command Line Renamed to Koma-CLI** - The command-line tool has its own name and icon in Explorer and Task Manager, and new agent connections run as one program instead of two. The `koma` command and the connections you already set up keep working. <!-- icon: square-terminal -->

### Fixed

- **Updates Reach Your Agents** - Updating Koma now replaces the command line even while agents are using it, and tells you how many open sessions to restart. If the two are ever on different versions, Koma warns you and offers to fix it. <!-- icon: refresh-cw -->

## 0.3.0 - 2026-12-29

### Features

- **Pure-SQLite Storage & Smart Relink** - Koma now keeps all tasks, manual checks, release notes, attachments, and imported project icons in its local database instead of per-repo `.tasks` JSON files and sync-divergence prompts. Each tracked project uses a small `.koma` tracker ignored cleanly inside Git without touching `.gitignore`, missing folders offer **Relink Folder…** and **Smart Relink…** on the **Projects** page, and existing `.tasks` folders import automatically on launch until you choose **Remove Legacy .tasks Folders…** in **Settings → About**. <!-- icon: database -->
- **Automatic Backups & Multi-Machine Sync** - Mirror Koma's database and companion files to any folder you choose on a schedule, on close, and after agent work, with rolling snapshots, cloud-drive detection, and live restore with a local safety copy. Turn on **Load Newer Backup on Open** in **Settings → About** to pull newer changes across PCs automatically, or pick which copy to keep when both machines edited independently. <!-- icon: database-backup -->

### Improved

- **New Default F-Key Order** - `F1` now opens **Command Palette**, `F2` opens **Command Center**, `F3` opens **All Projects**, and `F4`–`F12` open **Board**, **List**, **Concerns**, **Checks**, **Changelog**, **Parked**, **Archive**, **Templates**, and **Settings**. Any shortcuts you already rebound stay as they are. <!-- icon: keyboard -->
- **Recent Tasks First in Pickers** - **Parent Task**, **Blocked By**, and **Related** pickers now show the most recently updated tasks before you type, with the current project's tasks at the top. <!-- icon: history -->
- **Clearer Agent Setup Order** - **Settings → Setup** and the setup wizard now walk through **Command Line**, **AGENTS.md**, **Bundled Agent Skills**, and **MCP Client Config** in order. <!-- icon: list-ordered -->
- **Lighter, Lower-Token Agent Sessions** - Agents now load shorter tool descriptions, active-project-only startup details, summarized filterable check lists, and compact write confirmations instead of full records, while unscoped task queries ask which project you mean and duplicate scans return the top 20 matches with the total. <!-- icon: zap -->

### Fixed

- **Theme Reveal When Returning to Auto** - Right-clicking the title-bar theme button to return to **Auto** now checks Windows' current theme reliably and plays the transition smoothly.

## 0.2.0 - 2026-12-27

### Features

- **In-App Updates & Portable Data Control** - Koma now checks for signed updates across both the installer and portable builds (bundling the CLI alongside the app) with Manual, Notify, Download, and Auto modes in Settings → About, alongside a Keep Data Beside App switcher and automatic de-elevation on launch. <!-- icon: download -->
- **Structured Manual Checks Workspace** - The Checks tab is now a split inbox workspace with Main and Sub check tiers, optional subheaders, per-item expected results, click-to-pass and right-click-to-fail live sign-off, immutable run history, a tri-state Has Untested Items filter (Off, Main, All), collapsible queue groups, and a resizable queue rail. <!-- icon: list-checks -->
- **Changelog Tab, Release Rollups & What's New** - Curate user-facing release notes in the dedicated Changelog tab with a live What's New preview, optional icons per entry, persistent Patch/Minor/Major drafts, automatic patch collapsing, and a live read-only Dev Ledger. A What's New dialog opens after updates with a searchable full history browser. <!-- icon: sparkles -->
- **Customizable Command Center** - Customize the Command Center dashboard with eight built-in presets, custom filtered sections, per-section row limits, drag-to-reorder layouts, multi-select project filters, and a live summary strip. <!-- icon: layout-dashboard -->
- **Custom Board Layouts & Sub-Groups** - Build custom boards mixing status and type columns with optional per-column sub-groups, per-column sort overrides, resizable column widths, hide-when-empty columns, and an Off-Board Matches tray when filtering. <!-- icon: columns-3 -->
- **Subprojects & Sidebar Organization** - Group tasks into navigable subproject folders with their own icons, count badges, pins, drag reordering, and archiving. Right-click projects, subprojects, or empty sidebar space for quick actions, double-click projects to fold subprojects, filter the sidebar by activity status, and resize or collapse the rail across restarts. <!-- icon: folder-tree -->
- **Live Markdown Editor, Task Files & In-App Preview** - Edit descriptions, comments, and templates directly in a live-preview Markdown editor supporting checklists, editable tables, Obsidian callouts, Mermaid diagrams, and Ctrl+Click links. Paste or attach files to tasks and individual comments, and preview images, Markdown, code, PDFs, and HTML right inside Koma. <!-- icon: file-text -->
- **Ongoing Tasks & Concerns** - Mark recurring work with the Ongoing label and record dated rounds via Log Pass without closing the task. Track open observations and risks separately in the Concerns tab and convert them into tasks whenever they trigger. <!-- icon: repeat -->
- **Work-Cycle Completion Alerts & Notification Center** - Receive desktop alerts, completion chimes, taskbar flashes, and a title-bar Notification History drawer for completed agent work cycles, review arrivals, and sync divergence, with per-project notification overrides in Project Settings. <!-- icon: bell-ring -->
- **GitHub Issues Sync & Bundled Agent Skills** - Connect projects to GitHub Issues using your signed-in GitHub CLI for two-way title, description, and status sync. Manage Koma's built-in agent instructions (`AGENTS.md`), global addenda, and the bundled `koma-grill`, `koma-work`, and `koma-cycle` skills from Settings → Setup with diffs, backups, and automatic post-update refreshes. <!-- icon: github -->
- **Project Identity, Global Defaults & Keyboard Shortcuts** - Personalize projects and subprojects with custom file icons or Lucide icons and a 12-hue color palette, inherit global statuses, types, labels, and board views across projects, and rebind navigation and card shortcuts in Settings → Shortcuts. <!-- icon: palette -->
- **Start With Windows & System Tray** - Enable optional tray minimization, Start with Windows, and Start Minimized to Tray in Settings → General with live Review and Checks Waiting counts in the tray menu. <!-- icon: app-window -->

### Improved

- **Structured Check Failure Comments** - Sent Back by Check comments in the Task Drawer now render as structured cards with Failed and Partial badges, Main and Sub tier labels, highlighted failure notes, an Open Check jump link, and automatic formatting for older check comments. <!-- icon: list-x -->
- **Readable Agent Comments & Reasoning Effort** - Agent comments now show the model name alongside a reasoning-effort meter when reported, and built-in agent instructions, skills, and Markdown callouts format comments with a plain-English TL;DR, short bullets, a collapsed Technical Details fold, and a color-coded status strip. <!-- icon: message-square-text -->
- **Tabbed Settings & Windows 11 Title Bar** - Settings is now organized into General, Appearance, Notifications, Shortcuts, Setup, and About tabs, and the shared title bar adds Windows 11 Snap Layouts on Maximize hover alongside Back and Forward history, a Light/Dark/Auto theme switch, and the Task Drawer opening cleanly below the bar. <!-- icon: settings -->
- **Board Dragging, Templates & Parked Cards** - Dropping cards outside a column's sub-groups keeps their type or status while highlighting the landing group, sub-groups are enabled by default on new boards, Bug and Improvement templates open with Context and Goal boxes without saving empty headings, Ctrl+Tab jumps straight to the description, Parked cards keep deferral notes and Move buttons inside the card, and opening the icon picker focuses search immediately. <!-- icon: sliders-horizontal -->
- **All Projects, Similar Tasks & Quick Labels** - All Projects separates Pinned tiles at the top with status-group pills and larger project icons, New Task and the Task Drawer suggest similar tasks and let you create or right-click edit labels on the fly, `@` mentions prioritize the current project first, and Sync Latest resolves non-destructive conflicts in one click. <!-- icon: search -->
- **Agent Setup & Commit Hygiene** - Built-in agent instructions and skills now surface structured template headings during priming, instruct agents not to commit unready drafts, and check staged changes for secrets or identifying paths before committing. <!-- icon: shield-check -->

### Fixed

- **Window Visibility on Launch** - Koma now reliably shows its window on a normal launch instead of staying hidden.
- **Steady Board & Column Scrolling While Dragging** - Dragging a card toward the bottom scrolls only its column, and hidden empty Custom-board columns appear in a floating drop strip without shifting the rest of the board.
- **Global Board Inheritance & Quit From Tray** - Changing one option on a project board no longer disconnects it from global defaults (showing a Project Only badge with Use Global), and portable updates cleanly exit Koma even when minimized to the system tray.
- **New Task & Light Mode Reliability** - Pressing Ctrl+Enter in the New Task title field no longer creates duplicate tasks, selected subprojects are preserved when creating tasks, and the Setup wizard renders opaquely in Light mode.
- **Notification Routing & Windows Line Endings** - Clicking Notification Center or desktop alerts opens the matching project, task, or sync modal cleanly, desktop notifications no longer freeze the app, and Windows CRLF `AGENTS.md` files no longer show false out-of-date warnings.

## 0.1.0 - 2026-11-28

### Added
- Phase 0 workspace scaffold: Cargo workspace (`koma-core`, `koma-cli`, `koma`), Tauri v2 Mica desktop shell, React 19 + TypeScript + Vite + Tailwind v4 frontend starter, `ts-rs` binding generation, build/check scripts, and project documentation.
- Phase 1 `koma-core` domain foundation: error codes, TypeScript-exported task/project/sync models, Linear-style `ID-###` and `@ID-###` mention parser/rewriter, fractional ordering math, atomic `.tasks/` JSON I/O with canonical SHA-256 hashing, watched-root discovery, `.git/HEAD` branch reader, and dev/release data folder isolation.
- Phase 2 `koma-core` SQLite mirror and domain engine: WAL SQLite database with FTS5 full-text search, unified `Engine` project/template/task CRUD, `ready` queue filtering, fractional column reordering, Linear-style comments, and cross-project moves with `aliases[]` and `@ID-###` mention rewriting.
- Phase 3 `koma-core` divergence sync and watcher: 3-way repo/SQLite/baseline/tombstone divergence scanner and Push/Pull/Keep resolution (`sync.rs`), plus debounced `notify` filesystem watcher with Windows `SelfWriteGuard` temp-file and self-write suppression (`watcher.rs`).
- Phase 4 `koma` CLI and stdio MCP server: `mcp_core.rs` JSON-RPC 2.0 handler with all 11 MCP tools, line-buffered `koma mcp` stdio transport (`mcp_stdio.rs`), full CLI subcommand surface (`init`, `projects`, `list`, `ready`, `show`, `create`, `update`, `comment`, `move`, `delete`, `sync-status`, `sync`, `templates`, `prime`, `mcp`) with strict `--json` envelopes and upward CWD discovery, plus compiled-binary CLI and MCP integration tests.
- Phase 5 Tauri v2 desktop shell and frontend foundation: 30 `#[tauri::command]` IPC endpoints (`commands.rs`), live watcher event emission (`events.rs`), `@theme` Mica/solid tokens (`index.css`), Title Case/sentence-case copy (`strings.ts`), multi-project browser stand-ins (`standIns.ts`), isolated IPC wrapper (`api.ts`), React Query cache/event hooks (`queries.ts`), `event.code` Windows `Ctrl` shortcut dispatcher (`shortcuts.ts`), bottom-right `ToastStack`, and frameless Mica `WindowTitleBar` + collapsible `Sidebar` navigation shell.
- Phase 6 global Command Center and per-project task views: cross-project `CommandCenterView` (Needs Review / Active / Needs Triage buckets with quick status transitions), `ProjectBoardView` (`@dnd-kit` drag-and-drop with optimistic fractional ordering, rollback on error, and recent `Done` cutoff linked to Archive), dense sortable/filterable `ProjectListView` with inline triage controls, `ParkedView`, `ArchiveView`, shared `HoverPreviewCard` (450 ms hover delay + viewport clamping), and tokenized task badges (`PriorityBadge`, `StatusPill`, `LabelChip`, `TaskCard`).
- Phase 7 task authoring, detail editing, Markdown links, comments, and templates: `PrioritySlider` (1–10 stepped selector), `MarkdownBody` (`marked` + `dompurify` with `@ID-###` chip rendering, hover previews, and click navigation outside code blocks), `MentionTextarea` (cross-project and alias `@` autocomplete), `NewTaskModal` (project/global default template pre-selection and dirty description protection), `TaskDrawer` (expand toggle, debounced/blur auto-save, focus-aware external conflict notice, cross-project move with mention rewriting, inline delete confirm, and Linear-style comments), and full `TemplatesView`.
- Phase 8 Command Palette, Settings, Divergence Sync UI, and release verification: `Ctrl+K` `CommandPalette` (FTS5 + alias search, quick navigation, `New Task`), full `SettingsView` (watched folders, pinned projects, inline `.tasks/` init, per-project display name/prefix/default template/taxonomy & board-column editor, global `Done` cutoff, configurable `New Task` shortcut defaulting to `Ctrl+Shift+N`, copyable MCP & `AGENTS.md` setup snippets), `DivergenceBanner` + `DivergenceModal` with per-task **Keep App** / **Keep Repo** and impact-counted bulk confirmation before **Push App to Repo** / **Pull Repo to App**, end-to-end CLI/MCP/sync/desktop sandbox verification, and packaged `Koma_0.1.0_x64-setup.exe` NSIS installer + standalone release `koma.exe` binary.
