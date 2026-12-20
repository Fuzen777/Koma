# Changelog

All notable changes to Koma follow Semantic Versioning (`Major.Minor.Patch`).

## 0.1.125 - 2026-12-20

### Improvements

- **Deeper Version-File Detection** - Project Settings → Changelog → Detect now scans up to two subfolders deep while skipping dependency and build directories, so apps with a nested frontend or backend folder are detected automatically.

## 0.1.124 - 2026-12-20

### Improvements

- **Expandable Task Check Details & Run Check Modal** - Expand linked checks directly inside the Task Drawer to view steps, expected results, latest agent runs, and history; run checks in a dedicated modal with a pinned result footer, color-coded Passed/Partial/Failed buttons, Ctrl+Enter recording, ephemeral checklist ticking with progress and one-click insertion of unchecked steps into evidence, Markdown-rendered expected results, and confirmation before deleting checks.

## 0.1.123 - 2026-12-20

### Features

- **Auto-Hide Empty Triage Column** - Automatically hides the Triage column on the Status board when it has no tasks (without shifting columns during drags), with a global toggle in Settings and a per-project override in Project Settings.

## 0.1.122 - 2026-12-20

### Improvements

- **Archive Subprojects** - Archive subprojects from the sidebar menu or Project Settings to hide them from navigation and new-task pickers while keeping existing tasks visible and their tags intact, with an Archived Subprojects section to unarchive or delete them later.

## 0.1.121 - 2026-12-20

### Features

- **Quick Label Editing** - Right-click any label in the Task Drawer or New Task dialog to change its color, toggle ephemeral or permanent behavior, rename it, hide it in the current project, or delete it with usage confirmation.

## 0.1.120 - 2026-12-20

### Improvements

- **Searchable Subproject Pickers** - Added type-to-search across subproject selectors in the Task Drawer, New Task dialog, Templates, Board, List, Changelog, and Delete Subproject dialog, matching by name, ID, or folder with keyboard navigation and one-click clear.

## 0.1.119 - 2026-12-20

### Features

- **Epic & Milestone Labels** - Added built-in Epic and Milestone labels with distinct locked colors, automatically enabled for new and existing workspaces while respecting hidden-label preferences.

## 0.1.118 - 2026-12-20

### Features

- **Changelog Tab** - Added a dedicated project-wide Changelog tab with Release Notes and Dev Ledger views, replacing the List view popup with inline entry editing, range and subproject filters, Review and missing-entry toggles, and a live What's New preview.
- **Single Include Toggle & Custom Output File** - Added an Include in Changelog checkbox on each task (and in the Task Drawer) plus an optional Changelog File path in Project Settings for projects that store release notes outside the root folder.
- **Live Dev Ledger** - Automatically maintains an uncollapsed chronological record of every completed task inside Koma's task folder, including internal items and task IDs.
- **Persistent Release Rollups** - Save curated Patch, Minor, and Major release drafts and published notes with merge-cluster hints, a Copy Rollup Prompt button, post-publish editing, silent internal-only patches, and automatic patch-section collapsing on Minor and Major releases.

## 0.1.117 - 2026-12-20

### Features

- **What's New Dialog** - Shows what changed when you open Koma after an update, with multi-version accordions and a searchable full changelog browser.
- **Settings About & Controls** - Added an About card in Settings with a What's New button, an unread indicator dot, a clickable version chip, and a toggle to switch post-update popups to a quiet notification toast.

## 0.1.116 - 2026-12-20

### Features

- Added comment-linked file attachments: optional `comment_id` on `TaskFile` / `ResolvedTaskFile` / `AddTaskFileInput` and atomic `files` on `AddCommentInput` (deduplicated per `(path, comment_id)`, validated before writing to disk, preserved across silent/manual relinking and task moves, and selectively unlinked without deleting the file on disk) (`KOMA-127`).
- Added inline comment file rows (via shared `TaskFileRow`), a **Link File…** button on already-posted comments, staged **Paste** / **Link File…** attachments in the new comment composer (intercepting `Ctrl+V` file paste inside the composer so it does not double-attach to the task), and clickable comment badges in the **Files** section that scroll to and highlight the originating comment (`KOMA-127`).
- Added full MCP and CLI parity: `comment_id` in `koma_get_task`, `koma_attach_file`, and `koma_detach_file`, atomic `files` on `koma_add_comment`, `koma comment --file/--new-file`, and `koma file add|new|remove --comment` (`KOMA-127`).

## 0.1.115 - 2026-12-20

### Features

- Added a shared **Delete Subproject** dialog reachable from both the Sidebar subproject right-click menu and Project Settings, showing open/parked/done task counts when non-empty and defaulting safely to **Move to No Subproject**, alongside **Move to Another Subproject** and **Delete Tasks** (which preserves Done tasks unless **Also delete N Done tasks** is checked, optionally deletes `.tasks/files/<ID>/` folders, records sync tombstones per deleted task, never deletes the subproject's source folder on disk, updates template `default_subproject` references, and resets active subproject routes/filters/history) (`KOMA-125`).
- Added `koma subproject remove --delete-tasks [--include-done] [--delete-files]` CLI flags and `preview_delete_subproject` / `delete_subproject` Tauri IPC commands while keeping MCP `koma_update_project` strictly limited to `clear` and `move_to` (`KOMA-125`).

## 0.1.114 - 2026-12-20

### Improvements

- Streamlined the bundled `/koma-grill` skill (`koma/core/skills/koma-grill/SKILL.md`) to remove the upfront queue-order confirmation pause: the agent silently classifies and orders candidates (priority descending, blockers before blocked tasks, shared-decision clusters, same-priority area grouping, and externally blocked/duplicate/park candidates last), immediately opens Turn 1 with a `1 of N` header and Task #1's questions, and piggybacks any *Already Clear* tasks onto Turn 1 as default-accept saves (falling back to a single-nod check when every candidate is already clear) (`KOMA-126`).

## 0.1.113 - 2026-12-19

### Features

- Added atomic batch subproject management (`Engine::update_project`) supporting adding (auto-slugified unique IDs or explicit IDs, reserving `"none"`), updating (`name`, nullable `folder`, nullable `description`, keeping `id` immutable), and removing subprojects (refusing removal by default when tasks remain unless `on_tasks: "clear"` or `move_to` is specified; updating matching `template.default_subproject` references) (`KOMA-123`).
- Added the `koma_update_project` MCP tool (registered in `MCP_SAFE_TOOLS`, allowing `add`/`update` under `--no-destructive` while rejecting non-empty `subprojects.remove` with `TOOL_DISABLED`) and `koma subproject list|add|update|remove|apply` CLI commands (`--file`/`--stdin` batch JSON, `--clear-tasks`/`--move-to`) (`KOMA-123`).

## 0.1.112 - 2026-12-19

### Improvements

- Excluded `concern` items from `ProjectSummary` open, triage, active, review, and subproject counts (removing them consistently from Sidebar project/subproject badges, Command Center total Review badge, All Projects cards, Command Palette counts, and `koma prime` / `koma_list_projects`) while preserving `divergence_count`, `last_activity`, and the dedicated **Concerns** tab count (`KOMA-124`).

## 0.1.111 - 2026-12-19

### Features

- Bundled the `koma-grill` skill (`koma/core/skills/koma-grill/SKILL.md`) in `koma-core` with LF-normalized status checks, backup-before-overwrite, restore, CRLF preservation, per-target install/update across `~/.agents`, `~/.claude`, and `~/.cursor` (no symlinks), a global **Refresh Installed Skills After Koma Updates** setting (`auto_refresh_skills`, never auto-installing missing targets), `BundledSkillCard` in Settings and the Setup Wizard, and `koma skill status` / `koma skill install` CLI commands (`KOMA-122`).
- Added **Copy /koma-grill Command** to right-click context menus on non-Done, non-Concern task cards (`/koma-grill ID - Title`), sidebar projects (`/koma-grill PREFIX`), and sidebar subprojects (`/koma-grill PREFIX Subproject Name`) (`KOMA-122`).

## 0.1.110 - 2026-12-19

### Improvements

- Made links (`[label](url)`, `<url>` autolinks, and bare `http://`, `https://`, `www.`, and `mailto:` URLs outside code) `Ctrl+Click` / `Cmd+Click`-able across all `MarkdownEditor` instances with a URL tooltip, modifier pointer cursor, clean `mousedown` interception (no caret jump or double-open), and shared URL validation in `MarkdownBody` (`KOMA-121`).

## 0.1.109 - 2026-12-19

### Features

- Added status sub-group reordering for Custom board Type columns in both the **Custom Layout Editor** (preserving selection order, appending newly selected statuses, and supporting mouse/keyboard drag on selected chips) and directly on the **Custom** board by dragging sub-group headers (saving to the project's override or the active global layout, while preserving hidden or Status-claimed statuses) (`KOMA-119`).

## 0.1.108 - 2026-12-18

### Improvements

- Treated subprojects as navigable project folders rather than passive filters: clicking a subproject enters its folder route (recorded in Back/Forward history while preserving the active tab and single-row sidebar indicator), clicking the parent project or the header `Parent / Subproject` breadcrumb returns to the full project, and **Board**, **List**, **Concerns**, **Parked**, **Archive**, and their title-bar counts scope to the open folder while **Checks** stay project-wide, board drag-and-drop stays enabled, **Clear Filters** stays inside the folder, and parent view keeps the ad-hoc subproject filter dropdown (`KOMA-115`).

## 0.1.107 - 2026-12-18

### Improvements

- Fixed false out-of-date `AGENTS.md` detection on Windows CRLF files by comparing normalized line endings while preserving each file's existing line-ending style when Koma writes or links `CLAUDE.md` (`KOMA-118`).
- Focused `AGENTS.md` update previews (`Show Diff`) around changed lines by collapsing long unchanged runs behind an expandable toggle (`Show Full Section` / `Show Changes Only`), highlighting inline word changes, and updating the preview live while editing recovered custom lines (`KOMA-118`).

## 0.1.106 - 2026-12-18

### Changed

- KOMA-112. Added atomic `send_back_tasks` support on `RecordRunInput` / `record_check_run` (wired from `CheckRunForm` and mirrored in `standIns.ts`) so **Record & Send Back** atomically moves gated tasks back to the project's New Task Status, strips `agent-ready` from their labels, and appends the **Sent Back by Check** comment.

## 0.1.105 - 2026-12-18

### Changed

- KOMA-111. Excluded `MarkdownEditor` toolbar buttons, live-preview table/checklist controls, `TaskPicker` clear and **All Projects** buttons, and Blocked By / Related chip dismiss buttons from Tab order (`tabIndex={-1}`), and converted `PrioritySlider` to a single roving Tab stop (`tabIndex={0}` on the selected step with arrow-key focus tracking) so `Tab` / `Shift+Tab` moves cleanly between fields.

## 0.1.104 - 2026-12-18

### Added

- KOMA-114. Preselected the active subproject across every New Task entry point (`+`, `N`/`Ctrl+N`, Command Palette, Board column `+`, and column right-click menus) and inherited the parent task's subproject on **Create Follow-Up…**, keeping the folder or manual subproject override across template switches until the project or Subproject selector changes.

## 0.1.103 - 2026-12-18

### Fixed

- KOMA-117. Matched task templates by explicit `type` when `template_id` is omitted (so projects with a `default_template` like `feature` no longer stamp `feature` onto concerns, bugs, improvements, or custom types), enabled **Allow Empty Headers** on the built-in `concern` template (`BUILTIN_DEFAULTS_VERSION = 4`), made `buildConcernDescription` and `ConcernsView` respect the active concern template, and added mismatched-template fallback and repair in `TaskDrawer`, `engine.rs`, and `standIns.ts` so concerns with blank sections never show **Off Template**.

## 0.1.102 - 2026-12-18

### Fixed

- KOMA-113. Constrained Referenced Tasks chips in `TaskDrawer` to single-line truncation (`max-w-full min-w-0` on the chip, `shrink-0 whitespace-nowrap` on `@ID-###`, and `min-w-0 truncate` on the title) and added `whitespace-nowrap` on Blocked By / Related chips in `NewTaskModal` so IDs never wrap across hyphens or overflow fixed chip borders.

## 0.1.101 - 2026-12-18

### Fixed

- KOMA-116. Forwarded `subproject` (alongside `effort` and `changelog_entry`) in `api.ts`'s `createTask` payload and added `default_subproject` template fallback in `standInCreateTask` so creating a task in the desktop UI or browser preview no longer drops its selected subproject.

## 0.1.100 - 2026-12-13

### Added

- KOMA-096. Added `koma mcp --no-destructive` (`McpOptions`) to omit `koma_delete_task` and `koma_move_task` from `tools/list` and `koma_prime.mcp_tools` and reject calls to them with `TOOL_DISABLED`, allowing safe one-step server trust in MCP clients without per-tool allowlists.
- KOMA-096. Added a **Safe Mode (Omit Delete and Move)** toggle, **Copy Permission Prompt** button, per-client permission snippets (Claude Code, Antigravity/Gemini, Codex TOML, Cursor, Other), and a copyable list of Koma's 18 non-destructive tools inside `McpSetupCard`.

### Changed

- KOMA-096. Merged the retired `McpTrustTips` card directly into `McpSetupCard` across both Settings and the Setup Wizard, and added a Vitest catalog-sync check verifying frontend tool lists match `koma/core/src/mcp_core.rs`.

## 0.1.99 - 2026-12-13

### Added

- KOMA-102. Added neutral title-bar count badges to the `Concerns` (open concerns), `Parked`, and `Archive` project tabs (hidden when zero, animated with `AnimatedCount`) so waiting items stand out at a glance alongside `Checks`.

### Changed

- KOMA-105. Added subtle theme-aware semantic color washes to board column borders, backgrounds, and headers across Status, Type, and Custom boards while leaving neutral columns untouched and preserving a distinct drop highlight.
- KOMA-106. Switched the Task Drawer Changelog Entry box to always-fitting auto-grow (`useAutoGrow`) so multi-line entries stay readable without clicking into the field.
- KOMA-107. Matched New Task template selection to column/menu `typeOverride` on open and kept **Template → Type** synced one-way until **Type** is manually changed.

### Fixed

- KOMA-110. Gave `MarkdownEditor`'s custom keymap highest CodeMirror precedence (`Prec.highest`) so `Ctrl+Enter` submits comments (and New Task descriptions) cleanly instead of inserting a blank line via `defaultKeymap`.

## 0.1.98 - 2026-12-13

### Fixed

- KOMA-109. Prevented duplicate task creation when pressing `Ctrl+Enter` inside the New Task Title field by excluding modifier chords from plain-Enter submit and adding a synchronous in-flight submission guard.

## 0.1.97 - 2026-12-13

### Fixed

- KOMA-040. Stretched CodeMirror's editable surface (`.cm-content`) to the full height of empty and short `MarkdownEditor` boxes (with a host click fallback) so clicking anywhere inside the box focuses and places the caret instead of only the first line.

## 0.1.96 - 2026-12-12

### Added

- KOMA-049. Defined the `Motion` design specification in `DESIGN.md` with shared CSS tokens (`--motion-micro` through `--motion-panel`, `--ease-out`, `--ease-in`, `--ease-standard`) and `motion/react` presets wrapped in `<MotionConfig reducedMotion="user">` so Windows Animation Effects automatically governs all motion without a separate app setting.
- KOMA-049. Added animated enter, exit, and layout transitions across overlays (all modals, Task Drawer, Context Menus, Color Picker and Card Quick Action popovers, Hover Preview Cards, and Toast Stack), board card enter/leave, sibling reflow, collapsible sub-groups, and `DragOverlay` drop settle (`@dnd-kit`-safe), non-blocking view/tab switches and Sidebar collapse/subproject expand, plus gliding `layoutId` pills on `Sidebar`, `SegmentedControl`, and title-bar project tabs, tabular `AnimatedCount` ticks, and subtle button/checkbox press feedback.
- KOMA-104. Added `Copy Task ID & Title` directly below `Copy Task ID` in the task card right-click menu (Board, Parked, and Archive), copying `<ID> - <Title>` to the clipboard.

### Changed

- KOMA-049. Aligned existing `PrioritySlider` (KOMA-050), `ExpandingIconButton` (KOMA-045), and theme crossfade (KOMA-048) transitions onto the shared `--motion-*` and `--ease-*` tokens with unified `@media (prefers-reduced-motion: reduce)` handling.
- KOMA-103. Updated Check Record & Mark Done to mark a task Done only when every linked check on it has passed (silently skipping tasks with remaining checks or non-passing runs, per task), and added an amber badge beside the button when other checks remain.

## 0.1.95 - 2026-12-12

### Added

- KOMA-040. Replaced plain textboxes across task descriptions (New Task and Task Drawer), structured template section boxes, comments, and template bodies with a unified Obsidian-style CodeMirror 6 live-preview Markdown editor (`MarkdownEditor`), featuring a formatting toolbar, BÉPO-safe `Ctrl+B` / `Ctrl+I` / `Ctrl+E` chords, `@ID-###` autocomplete and hover cards, clickable checklists, inline editable Markdown tables, Obsidian callouts, and lazy-loaded Mermaid diagrams, while retiring the Write/Preview toggles.
- KOMA-040. Extended `MarkdownBody` read mode with interactive checklists, Obsidian callouts (including foldable `+`/`-` blocks), and lazy-loaded Mermaid diagrams so editing and read views render consistently.

## 0.1.94 - 2026-12-12

### Added

- KOMA-023. Added configurable keyboard shortcuts (`Settings → Keyboard Shortcuts`) with click-to-record rebinding, inline conflict warnings, per-action Unbind / Reset, and Reset All across Navigation (`F1`–`F10`, `Ctrl+K`, `Ctrl+/`, `N` + `Ctrl+N`), Jump to Project (`Alt+1`–`Alt+9`), and hovered/focused Card Actions (`Enter` open, `D` mark done, `M` status picker, `T` type picker, `P` 1–10 priority picker, `C` copy ID).

### Changed

- KOMA-023. Replaced the fixed 4-option New Task selector with sensible defaults (`Ctrl+N` anywhere and `N` outside editable fields, carrying over existing `Ctrl+M` / `Alt+N` preferences automatically) while keeping BÉPO `azerty-ctrl` physical-key safety for `Ctrl`/`Alt` chords and leaving New Task modal (`F1`–`F12`, `Ctrl+Enter`) and drawer keys fixed.

## 0.1.93 - 2026-12-12

### Added

- KOMA-022. Made the Command Center / Dashboard customizable: added a Summary Strip (open counts per status group plus Done This Week), remembered multi-select project filter chips, configurable sections via Customize mode with 8 catalog presets (Needs Review, Active, Needs Triage, Ready to Start, Quick Wins, Recently Done, Stale, Needs Testing) plus custom multi-filter sections, drag-to-reorder, Reset to Defaults, per-section row limits with Show More / Show Less, and status-aware inline actions.

## 0.1.92 - 2026-12-12

### Added

- KOMA-099. Added an inline `[+]` Quick Label popover in New Task and the Task Drawer, plus ephemeral project labels (hidden from filters and pickers once no task uses them, with an `Ephemeral` badge and `Make Permanent` action in Project Settings).
- KOMA-064. Added per-column board sort overrides via the non-Done column context menu (`Sort By`, `Direction`, and `Ready First`), showing an active header sort pill with one-click direction flip and reset to the board sort.

### Changed

- KOMA-045. Toolbar filters, Quick Actions, and Command Center row buttons now expand with labels on first encounter until hovered once, then collapse cleanly to icon-only buttons that re-expand on hover or focus; added `Always Show Button Labels` and `Reset Learned Icons` under Settings → Preferences.

## 0.1.91 - 2026-12-11

### Added

- KOMA-089. Added a Global Addendum editor in Settings → Agent and MCP Setup (`global_agent_notes`) plus a per-project Skip Global Addendum opt-out (`skip_global_agent_notes`), woven into Koma's `AGENTS.md` sections across UI, CLI (`koma agents-md`), and MCP (`koma_prime`) without leaking retired or opted-out lines into project notes on Update All.
- KOMA-002. Added semantic colors across the app: fixed hues for built-in types, labels, and status groups, the 1–10 priority ramp applied to `PriorityBadge` everywhere, and an optional palette/`#rrggbb` color picker for custom statuses, types, and labels in Global Configuration and Project Settings.
- KOMA-014. Added a shared tinted `TypeBadge` across Board cards (showing a colored `StatusPill` on un-subgrouped Type board cards), List (compact colored `TypeBadge` trigger), Task Drawer header, Hover Preview Card, Command Center, and Archive.

### Changed

- KOMA-093. Replaced the raw MCP config block in Settings → Agent and MCP Setup and Setup Wizard → Agent Setup with a shared guided MCP Client Config card featuring client tabs (Claude Code, Antigravity, Codex, Cursor, Other), client-specific CLI commands/config guidance, JSON snippet, and a Copy Setup Prompt button.
- KOMA-101. Multi-line text boxes across structured template sections, descriptions, comments, template bodies, agent notes, checks, concerns, and deferral notes now auto-grow to fit content while focused (capped at ~45% of viewport height with internal scrolling) and collapse back to compact resting rows on blur.

## 0.1.90 - 2026-12-10

### Fixed

- Watched generated icon assets explicitly in `koma/src-tauri/build.rs` so Cargo always recompiles the embedded Windows resource icon when icons change without a version or config edit.

## 0.1.89 - 2026-12-09

### Changed

- APPS-001, APPS-002. Unified Koma's UI signature accent from placeholder violet to shared developer-tool blue (`#155dfc` Fill / `#51a2ff` Text, matching Terminal Control Center) and aligned the app icon and favicon tile fill to `#111111`.

## 0.1.88 - 2026-12-08

### Added

- KOMA-098. The Checks page can now filter by run status (All Statuses, Not Passed, Failed, Partial, Never Run, Passed), linked-task state (All Tasks, Needs Review, Active Tasks, Done Tasks, No Linked Tasks), and search text (`Ctrl+/`), and group checks into collapsible sections by Status or Linked Tasks.

## 0.1.87 - 2026-12-08

### Changed

- KOMA-097. `koma_list_tasks` and `koma_ready_tasks` summaries now carry a `file_count` next to `comment_count`, and their tool descriptions tell agents to fetch tasks with attachments or comments through `koma_get_task`, so attached screenshots and files are no longer missed.

## 0.1.86 - 2026-12-08

### Added

- KOMA-096. Koma's MCP tools now advertise standard tool annotations (read-only, non-destructive local write, and destructive) so MCP clients can auto-approve reads, plus a read-only `koma_prime` MCP tool and collapsible Reduce Permission Prompts guidance (with a copyable Claude Code allowlist) in Setup Wizard → Agent Setup and Settings → Agent and MCP Setup.

### Changed

- KOMA-096. `koma_update_task` accepts an optional `comment` (with author fields), `koma_create_check` accepts an optional initial agent `run`, status and type lookups match separator variants like `in_progress` alongside IDs and labels (listing valid options on errors), and the managed `AGENTS.md` section now recommends MCP first with CLI fallback.

## 0.1.85 - 2026-12-08

### Changed

- KOMA-095. Clicking outside the New Task dialog no longer closes it, avoiding accidental dismissal while writing a task. Use Cancel, the close button, or Escape to close it.

## 0.1.84 - 2026-12-06

### Changed

- KOMA-094. Checks waiting on you stand out: an amber flask count beside the project in the sidebar and on its Checks tab, and a Waiting on You section at the top of the Checks page with a card per check (the tasks it holds in Review and since when, its steps and expected result, the latest agent run, and Run). Recording a run on a check that gates tasks in Review can now also move them: Record & Mark Done (through the Done dialog, which still asks when another check is waiting on the task) or Record & Send Back, which returns them to the project's New Task Status with the result and evidence as a comment. Passed makes Mark Done the main button and Failed makes Send Back the main one.

## 0.1.83 - 2026-12-06

### Changed

- KOMA-090. Project tiles on the All Projects page show only the status groups that hold tasks, as colored pills (Triage amber, Pending gray, Active blue, Review teal) over a thin segmented bar of the same colors. A project with no open tasks shows All Clear instead of four zeros.

## 0.1.82 - 2026-12-06

### Added

- KOMA-092. New Task Status and New Task Type, set in the Global configuration with an override per project, decide what a new task gets when its template sets nothing (Pending and Feature until you choose). Templates' New Task Default option names what it gives. The built-in types now start with Feature, Bug and Improvement, and existing lists are reordered once.

## 0.1.81 - 2026-12-06

### Changed

- KOMA-091. One built-in Parked status replaces Later and In Consideration: the status says "not now" and a label says why. Later and Maybe (formerly the In Consideration label) join the built-in labels, and If Necessary is now Conditional. On its first start Koma moves tasks from Later and In Consideration to Parked with the Later or Maybe label, and renames the old labels, in every project.

## 0.1.80 - 2026-12-06

### Added

- KOMA-057. New built-in defaults: the Current status is now In Progress; Chore, Docs, Idea and Concern join the built-in types; Design, Agent Ready and Breaking Change join Quick Win and If Necessary (renamed from Only If Proven Necessary) as built-in labels; and each type has a built-in template, with sections for Bug, Feature, Improvement, Concern and Idea. On its first start Koma upgrades the existing configuration and every project once, matched by ID: missing built-ins are added and items with a built-in's ID take the built-in version.

## 0.1.79 - 2026-12-06

### Added

- KOMA-088. Refresh After Koma Updates, in Settings → AGENTS.md: when Koma first starts on a new version, it refreshes every out-of-date Koma section (each file backed up first) and says so in a toast.

## 0.1.78 - 2026-12-06

### Added

- KOMA-087. When a project's CLAUDE.md doesn't import AGENTS.md, so Claude Code never reads Koma's section, its AGENTS.md row says so and can add the `@AGENTS.md` line in one click.

## 0.1.77 - 2026-12-06

### Added

- KOMA-086. `koma agents-md` reports whether the current project's AGENTS.md section is up to date, and `koma agents-md --write` refreshes it the same way as Update All. `koma prime` warns agents when the section is out of date.

## 0.1.76 - 2026-12-06

### Added

- KOMA-085. Show What It Writes compares the Koma section already in a project's AGENTS.md with the one Koma would write, line by line, instead of only showing the new text.

## 0.1.75 - 2026-12-06

### Added

- KOMA-084. Project Settings shows the project's AGENTS.md state under Agent Notes: after a notes change it reads out of date and offers to write the section, with the same details and backup as Settings.

## 0.1.74 - 2026-12-06

### Added

- KOMA-082. Settings lists every project's AGENTS.md state, checked in the background when Koma starts and when Settings opens, with a toast when a Koma section is out of date. Update All refreshes them in one click. Koma backs up each AGENTS.md before writing it, and a row's Details can open or restore that backup.

## 0.1.73 - 2026-12-06

### Added

- KOMA-079. Paste a screenshot or files copied in Explorer into a task: Paste in the Files section, or Ctrl+V anywhere in the open task, saves them in the task's own folder and links them. The New Task dialog has a Files section too, to paste or link files before the task exists.

## 0.1.72 - 2026-12-06

### Added

- KOMA-066. Pin to Top, in a project's right-click menu and on its Projects page tile, keeps the project above the others. The sidebar and the Projects page can sort projects by Last Activity instead of the manual order (the clock button in the sidebar, or Sort Projects on the Projects page).

## 0.1.71 - 2026-12-06

### Added

- KOMA-067. Back and Forward arrows in the title bar move through the pages visited this session, as in a browser. Alt+Left, Alt+Right and the mouse's side buttons do the same.

## 0.1.70 - 2026-12-06

### Added

- KOMA-074. Sync Latest, on the divergence banner and in the Review Divergences dialog, resolves every differing task in one click by keeping whichever side changed most recently. Deletions and tasks missing on disk stay for review. The CLI takes `koma sync --direction latest`.

## 0.1.69 - 2026-12-06

### Changed

- KOMA-065. The sidebar has an All Projects item under Command Center that opens the Projects page; the PROJECTS heading above the project list is a plain heading again.

## 0.1.68 - 2026-12-06

### Added

- KOMA-068. Custom board columns have a Hide When Empty option: the column is left out while it has no tasks (for instance an empty Triage), and comes back during a drag so it can still take a card.

## 0.1.67 - 2026-12-06

### Changed

- KOMA-069. The Add Column list of a Custom board lists statuses in workflow order (Triage, Pending, Current, Review…) instead of most advanced first.

## 0.1.66 - 2026-12-06

### Fixed

- KOMA-071. Boards no longer scroll as a whole into empty space: each column keeps to the window's height and scrolls its own cards.

## 0.1.65 - 2026-12-06

### Changed

- KOMA-072. The title in the task drawer wraps onto several lines as it grows, like the New Task title, instead of scrolling sideways. Enter saves it.

## 0.1.64 - 2026-12-06

### Fixed

- KOMA-070. Blockers and related tasks in the task drawer show as full-width rows, so long titles use the drawer's width instead of being cut short in a small box.

## 0.1.63 - 2026-12-06

### Added

- KOMA-081. When a task with outstanding manual checks moves to Done, the dialog recaps each check's steps and expected result and offers Mark Done & Validate Checks, which records a Passed run for each before the move. Mark Done Anyway is still there.

## 0.1.62 - 2026-12-06

### Added

- KOMA-080. Agent Notes in Project Settings: project-specific instructions that Koma writes at the end of its section in the project's AGENTS.md on every refresh. When Agent Setup finds a hand-written Issue Tracking (Koma) section, or lines added by hand inside Koma's section, it shows Replaces a Hand-Written Section and offers those lines as the project's Agent Notes (editable) before writing, so nothing is lost and the file keeps a single Koma section.

## 0.1.61 - 2026-12-06

### Fixed

- KOMA-078. The Set Up Koma dialog is opaque again in Light mode, with the same backdrop as Koma's other dialogs, instead of letting the page show through it.

## 0.1.60 - 2026-12-06

### Added

- KOMA-076. Subprojects in the sidebar show count badges like their project, for the groups chosen in Settings → Preferences → Sidebar Badges. Project summaries from the CLI and MCP list each subproject's Triage, Pending, Active and Review counts.

## 0.1.59 - 2026-12-06

### Added

- KOMA-077. The setup wizard's Agent Setup step and Settings → Agent and MCP Setup show a Command Line row: what `koma` runs in a new terminal (the command-line tool, the Koma app, another program, or nothing), with Add to PATH to put Koma's command-line folder first in the user PATH and take the app's folder out of it.

### Changed

- KOMA-077. Koma's section in a project's AGENTS.md now tells agents to change tasks, comments and checks only through Koma, never by editing `.tasks/` files by hand. Projects show Refreshes the Section until it is written again.

## 0.1.58 - 2026-12-06

### Added

- KOMA-073. A project's right-click menu in the sidebar now offers New Task…, New Subproject…, Project Settings, Reveal in Explorer, Copy Path and Copy Prefix, above Archive Project. New Subproject opens a small dialog (name and optional folder) and selects the new subproject once created. Right-clicking a subproject offers New Task… (with the subproject preselected), Rename… and Subproject Settings, which opens the project's settings at its Subprojects section.

## 0.1.57 - 2026-12-05

### Changed

- KOMA-041. GitHub Issues Sync passed a live round trip against a private throwaway repository through the real gh; the test stays in the code, ignored by default.

## 0.1.56 - 2026-12-05

### Added

- KOMA-055. Set a default template and a default board view (Group By, sub-groups, Sort By) once on the Global Configuration page. Projects without their own default template, and projects whose board view was never changed, use them; a project's own choice always wins.

## 0.1.55 - 2026-12-05

### Added

- KOMA-041. GitHub Issues sync, through the GitHub CLI signed in on this PC. Turned on per project, it pulls open issues into Triage (manually or automatically), publishes only the tasks you choose, keeps linked tasks and issues in sync both ways (keeping the other version when both changed), mirrors issue comments in the drawer, and posts a Koma comment only when you ask.

## 0.1.54 - 2026-12-05

### Added

- KOMA-035. Manual checks: each project keeps a library of repeatable checks that need a person or the real app, stored in .tasks/checks/. Run them from the Checks tab or the task drawer; tasks in Review with a check not yet passed by a person show Needs Testing on their card and in the Command Center, and marking them Done asks first. Agents can add checks and record evidence through MCP and the CLI. Koma's TESTING.md has been imported and retired.

## 0.1.53 - 2026-12-05

### Fixed

- Updating a task no longer risks an error while the Similar Tasks, Find Duplicates or Changelog views are open: only cached task lists are searched when checking a task's previous status.

## 0.1.52 - 2026-12-05

### Fixed

- KOMA-033. Add Concern Type now follows the global configuration: it shows a hidden global Concern type or adds the project's own, instead of editing the generated type list.

## 0.1.51 - 2026-12-05

### Added

- KOMA-033. Concerns: each project has a Concerns tab for observations, risks and open questions worth watching, with New Concern, Create Task From Concern and Close. Boards keep concerns out unless their Concerns toggle is on, and the ready queue never returns them.

## 0.1.50 - 2026-12-05

### Added

- KOMA-061, KOMA-016, KOMA-009. Global configuration: every project can follow one set of statuses, types and labels, edited from a Global tile on the Projects page with Built-In, Global and Project tiers. A project switches after a review of its differences, then adds its own items, hides inherited ones and picks On Board per status. Its project.json keeps a generated snapshot next to its overrides, refreshed on every global change; a snapshot from another PC asks for review. The Custom board layout moved to the Global page.

## 0.1.49 - 2026-12-05

### Added

- KOMA-058. Changelog Helper. Projects can name a version file, and tasks record the version they were created and finished in. Each task can carry a Changelog Entry, written by agents when they move it to Review. Changelog… in the List view builds the section for everything done since the last publish (or a version or date), with Copy and Write to CHANGELOG.md; the CLI and MCP can do the same.

## 0.1.48 - 2026-12-05

### Added

- KOMA-013. Koma suggests similar tasks: while typing a title in New Task, in a Similar Tasks section of the drawer with Link as Related, and in the MCP create response so agents can avoid duplicates. Find Duplicates in the List view lists suspected duplicate pairs to link or dismiss.

## 0.1.47 - 2026-12-05

### Added

- KOMA-024. A setup wizard opens on a first launch with no projects and from Settings → Run Setup Again…. It adds projects, shows and then writes Koma's section in each project's AGENTS.md (creating, appending or refreshing it without touching the rest), offers the MCP config to copy, and sets theme, backdrop and comment name.

## 0.1.46 - 2026-12-05

### Added

- KOMA-030. Link files to a task or create new ones from it. The drawer's Files section links an existing project file or creates one in the task's own folder, then opens it or reveals it in Explorer. Moved files are relinked when they can be found, otherwise shown as missing with Relink. Agents attach and list files through MCP and the CLI.

## 0.1.45 - 2026-12-05

### Added

- KOMA-036. Choose which status groups (Triage, Pending, Active, Review) get a count badge beside every project in the sidebar, in Settings → Preferences → Sidebar Badges. Review stays on by default.

## 0.1.44 - 2026-12-05

### Added

- KOMA-048. The title bar gains a theme switch (click alternates Dark and Light, right-click returns to Auto, with a short crossfade), a centered search field that opens the command palette, and the Board / List / Parked / Archive switcher while a project is open. Settings → Appearance has a matching Auto / Dark / Light choice.

## 0.1.43 - 2026-12-05

### Added

- KOMA-032. Sort By on the Board and the List: Manual, Recent Activity, Priority, ID, Effort, Created Date, Title, or Custom rules applied in order, each with its own direction. Ready First puts unblocked tasks ahead. The choice is shared by both views and remembered per project. Under any sort but Manual, cards can still be dragged to another column, and Done keeps its usual order. List headers for ID, Title, Priority, Effort and Updated change the same Sort By.

## 0.1.42 - 2026-12-05

### Added

- KOMA-060. Give a project a Lucide icon and a color (12 palette hues or a custom hex) on its Project Settings page. They are stored in the project's .tasks/project.json and mark the project in the sidebar, on its tile and board header, and in tinted ID prefixes where tasks from several projects mix.

## 0.1.41 - 2026-12-05

### Added

- KOMA-034. Parking a task now asks why it is deferred and what would justify picking it back up. Both are optional and Skip parks it without a note. The answers are saved as a Deferred comment, shown under the card on the Parked view, and agents can pass them when parking through MCP or the CLI.

## 0.1.40 - 2026-12-05

### Added

- KOMA-003. Projects can have subprojects (for example a main app, an Android app and a companion script). A task can belong to one: set it in New Task, the drawer, the CLI or MCP, see it as a badge and filter Board and List by it. Subprojects are listed under their project in the sidebar and open the board filtered to them; agents get each subproject's folder and description with the task.

## 0.1.39 - 2026-12-05

### Added

- KOMA-054. Group By Custom shows your own columns: each one a status or a type, in the order you choose. Status columns take their tasks first; type columns show what remains, split into the statuses you pick. Open tasks no column shows are counted in a Tasks Not Shown button that opens them in the List. Set the layout under Settings → Custom Board, or give a project its own on its settings page.

## 0.1.38 - 2026-12-05

### Added

- KOMA-059. Right-click a done task on the Board or in the Archive and choose Create Follow-Up… to open New Task in its project with it as Parent Task. A Follow-Up Template can be set in Settings and per project; without one, the regular default template is used.

## 0.1.37 - 2026-12-05

### Changed

- KOMA-062. Statuses, types and labels on a Project Settings page reorder by grip handle with the mouse or keyboard, replacing the status arrows. The order is used on the board, in menus, F-key shortcuts, filters and pickers.

## 0.1.36 - 2026-12-05

### Added

- KOMA-046. Parent Task, Blocked By and Related pickers now list the task's own project first. An All Projects toggle in the dropdown widens the search for a cross-project link. Existing links are kept when a task changes project.

## 0.1.35 - 2026-12-05

### Added

- KOMA-052. Templates can enforce their structure. With Enforce Structure, the template's headings become fixed boxes in New Task and the drawer, with a Notes box for anything else. With Allow Empty Headers, sections left empty stay out of the task and come back when it is edited. Tasks remember their template, agents get warnings when a description strays from it, and the drawer marks such tasks Off Template.

## 0.1.34 - 2026-12-05

### Changed

- KOMA-063. Project settings save as you edit, with no Save or Discard. Text fields save when you leave them or press Enter. Deleting an unused status, type or label happens at once with Undo; one still used by tasks asks for an inline Confirm that says how many tasks use it.

## 0.1.33 - 2026-12-05

### Added

- KOMA-019. Tasks carry an Effort estimate (XS to XL) that agents set through MCP or the CLI. Cards show it as a badge, the List view has a sortable Effort column, Board and List filter by it, and the drawer lets you correct it.

## 0.1.32 - 2026-12-05

### Added

- KOMA-027. Archive a project from its sidebar right-click menu or its tile on the Projects page, with Undo. It leaves the sidebar, Command Center, search and pickers, and moves to the Archive tab, where it can be restored or unregistered. Its files are untouched. The CLI gains `koma projects archive|restore`, and all-project listings in the CLI and MCP skip archived projects.

## 0.1.31 - 2026-12-05

### Added

- KOMA-053. Sub-Group By splits each board column into headed, collapsible sections: the Type board by status, or the Status board by type. Dropping a card into a section sets both its status and type; dropping it on a column header changes only that column's status or type. Cards can be ordered within a section, and dragging a section header reorders the sections in every column. The choice, section order and collapsed sections are remembered per project.

## 0.1.30 - 2026-12-05

### Added

- KOMA-051. Templates can discard an untouched description. With Discard Untouched Description on, a task whose description was left exactly as the template wrote it is created with an empty description, from the app, the CLI and MCP.

## 0.1.29 - 2026-12-05

### Added

- KOMA-050. The priority scale is colored from cold blue at 1 to hot red at 10 through amber. Hovering a step previews it, and clicking fills the steps up to it with a short wave. The motion is skipped when Windows animation effects are off.

## 0.1.28 - 2026-12-05

### Added

- KOMA-038. Resize board columns by dragging the edge between two columns. The width is a minimum: other columns share what is left, and the board scrolls once the columns no longer fit. Double-click the edge, or focus it and press Enter, to return the column to auto; arrow keys resize it from the keyboard. Widths are kept per project and per grouping on this PC.

## 0.1.27 - 2026-12-05

### Added

- KOMA-029. Agents need fewer MCP calls to review and label tasks: koma_list_tasks can include descriptions, koma_get_task reads several tasks at once, and koma_update_task adds or removes labels without replacing the others. Tool descriptions now state the response shapes.

## 0.1.26 - 2026-12-05

### Added

- KOMA-028. Clicking Projects in the sidebar opens a grid of project tiles with counts, last activity, Open Board, New Task and Configure. Configure opens the project's own settings page. Watched folders, pinning, initializing and unregistering projects moved there from Settings.

## 0.1.25 - 2026-12-05

### Added

- KOMA-056. Every task reference now shows the hover card, including the command palette, pickers, the drawer's Blocked By, Related and Mentions chips, the Parent field, New Task chips and sync conflict rows. One shared component draws all of them, and a check fails when a task ID is shown outside it.

## 0.1.24 - 2026-11-30

### Added

- KOMA-021. Group the board by Status or Type. The Type board shows open work, and dropping a card on another column changes its type. The choice is remembered per project.

## 0.1.23 - 2026-11-30

### Added

- KOMA-042. Reorder global and project templates on the Templates page. New Task, its F-keys, and koma templates follow that order.

## 0.1.22 - 2026-11-30

### Added

- KOMA-026. Reorder projects by dragging them in the sidebar, or by grip handle in Settings → Tracked Projects. The order is used everywhere.

## 0.1.21 - 2026-11-30

### Added

- KOMA-015. Link related tasks from the drawer, New Task, the CLI (--related), or MCP. A link shows on both tasks.

## 0.1.20 - 2026-11-30

### Added

- KOMA-037. Parent Task and Blocked By are searchable by ID, alias, title, or project, matching the @ mention suggestions.

## 0.1.19 - 2026-11-30

### Added

- KOMA-011. Right-click a board column for New Task Here or New Task With Type.

## 0.1.18 - 2026-11-30

### Added

- KOMA-020. Right-click a card for Mark as Done, Move To, Assign Type, and Copy Task ID.

## 0.1.17 - 2026-11-30

### Added

- KOMA-043. Set Your Comment Name under Settings → Preferences to sign the comments you write. Agents are asked to give their own name when they comment.

## 0.1.16 - 2026-11-30

### Fixed

- KOMA-047. Dropdown lists follow a Windows theme switch instead of keeping the previous theme until restart.

## 0.1.15 - 2026-11-30

### Changed

- KOMA-006. Board and Keyboard preferences save as soon as they change. The Save Preferences button is gone.

## 0.1.14 - 2026-11-30

### Added

- KOMA-005. Board cards show up to 4 title lines by default. Change it under Settings → Card Title Lines (1–10).

## 0.1.13 - 2026-11-30

### Changed

- KOMA-007. Board columns stretch to share the window width, keeping their previous width as a minimum before the board scrolls.

## 0.1.12 - 2026-11-30

### Fixed

- KOMA-004. Dragging a card into the next column now highlights that column and drops there reliably, including when hovering one of its cards.

## 0.1.11 - 2026-11-30

### Added

- KOMA-010. Each board column has a + button that opens New Task in that column's status, even when a template sets another default.

## 0.1.10 - 2026-11-30

### Added

- KOMA-018. New Task keyboard picks: F1–F12 choose a template, Ctrl+F1–Ctrl+F12 choose a type, and Ctrl+Enter creates the task from any field.

## 0.1.9 - 2026-11-30

### Changed

- KOMA-031. The New Task title field wraps and grows so the full title stays visible. Enter still creates the task.

## 0.1.8 - 2026-11-30

### Changed

- KOMA-044. Switching to a template with no description keeps your text without asking whether to replace it.

## 0.1.7 - 2026-11-30

### Changed

- KOMA-001. The default right-click menu now appears only in text fields and over selected text.

## 0.1.6 - 2026-11-30

### Changed

- KOMA-039. The window backdrop now defaults to Off. A saved Mica or Acrylic choice is kept.

## 0.1.5 - 2026-11-30

### Changed

- KOMA-012. Priority badges show the number only, without the `P` prefix.

## 0.1.4 - 2026-11-28

### Changed

- The Backdrop control now shows all three modes side by side. Click a segment or use the arrow keys to select a mode.

### Fixed

- The portable build now includes the matching CLI and MCP server under `cli\koma.exe`.

## 0.1.3 - 2026-11-28

### Added

- KOMA-008. Choose Mica, Acrylic, or Off under Settings → Appearance. Unsupported effects use the solid window background.

## 0.1.2 - 2026-11-28

### Fixed

- KOMA-017. The board, sidebar, and task drawer now follow the Windows app theme, including when it changes while Koma is open.

## 0.1.1 - 2026-11-28

### Changed
- Replaced the placeholder desktop icon with the Minimal Crest Shogi piece (`駒`) mark (`koma/src-tauri/icons/source.svg` and generated Tauri `.ico`/`.png` bundle set) plus browser favicon (`koma/public/favicon.svg`), styled with Terminal Control Center's dark squircle (`#171717`, `#404040` border, `#51a2ff` line work) so both developer tools read cohesively on the taskbar while keeping Koma's in-app placeholder violet accent separate for now.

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
