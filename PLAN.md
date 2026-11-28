---
type: Implementation Plan
---
# Koma v1 Implementation Plan

> [!abstract]
> This blueprint guides an executing agent through building **Koma** v1 end-to-end: a Tauri v2 Windows desktop app and unified `koma` CLI/MCP binary over a shared UI-free Rust core (`koma-core`), backed by per-project `.tasks/` JSON files and an app-level SQLite mirror with 3-way divergence sync.

> [!important]
> Before writing any code, read [PROJECT.md](./PROJECT.md), the workspace root [AGENTS.md](../../AGENTS.md), the shared [DESIGN.md](../../DESIGN.md), and Koma's own `AGENTS.md` once created in Phase 0. Follow every invariant below across all phases:
> 1. Complete phases strictly in order and pass each phase's Verification Gate (including `Scripts\Check.cmd` once created) before starting the next phase.
> 2. Keep `koma/core` and `koma/cli` completely free of Tauri dependencies.
> 3. Never hand-write TypeScript types that mirror Rust structs; derive `ts_rs::TS` with `#[ts(export)]` in `koma/core` and commit regenerated files under `koma/src/bindings/`.
> 4. Keep all UI copy in `koma/src/strings.ts` (Title Case for labels, sentence case for sentences) and define all colors as tokens in `koma/src/index.css` using `light-dark(...)` and `[data-backdrop="mica"]`; never hardcode colors or UI strings inside components.
> 5. Isolate every Tauri `invoke` and `listen` call inside `koma/src/api.ts`, paired with browser preview mocks in `koma/src/standIns.ts`.
> 6. Never suppress Clippy, ESLint, or TypeScript diagnostics (`#[allow(...)]`, `eslint-disable`, `@ts-ignore`); fix the underlying cause.
> 7. Never read or write the installed release data folder (`%LocalAppData%\io.github.fuzen777.koma`) during development or automated tests; use `D:\Dev\koma\data` (via `KOMA_DATA_DIR`) or `tempfile::TempDir`.
> 8. Never print logs or banners to stdout when running `koma mcp`; stdout is strictly reserved for JSON-RPC 2.0 frames and all diagnostics must go to stderr.
> 9. Ask the user before initializing a GitHub remote, publishing a release, or locking in Koma's deferred `DESIGN.md` declarations (signature hue, layout density, and icon set).

---

## Repository and Crate Architecture

Meta files, docs, and helper scripts stay at the project root (`Apps\Koma\`), while all source code lives inside `koma\`.

### Directory Layout

```text
Apps\Koma\
├── .cargo\
│   └── config.toml                # Git-ignored on this PC: target-dir = D:\Dev\koma\target, KOMA_DATA_DIR = D:\Dev\koma\data
├── .gitignore                     # Ignores .cargo/config.toml, koma/target, koma/node_modules, koma/dist
├── AGENTS.md                      # Koma repo rules, layout, build scripts, and data-folder notes
├── CHANGELOG.md                   # Semantic Versioning changelog starting at Unreleased / 0.1.0
├── DESIGN.md                      # Koma-specific DESIGN.md (inherits workspace DESIGN.md; holds deferred tokens)
├── FEATURES.md                    # User-facing feature inventory updated as features ship
├── PLAN.md                        # This implementation plan
├── PROJECT.md                     # Locked-in product spec and decisions
├── TESTING.md                     # Manual GUI checks that automated suites cannot verify alone
├── Scripts\
│   ├── Build.cmd                  # Builds release app + per-user NSIS installer
│   ├── Check.cmd                  # Runs fmt, clippy (-D warnings), cargo test, npm run check, and Prune-Build.ps1
│   ├── Dev.cmd                    # Launches `npm run tauri dev`
│   └── Prune-Build.ps1            # Removes stale incremental artifacts for Koma's own crates in target-dir
└── koma\
    ├── .cargo\
    │   └── config.toml            # Committed: TS_RS_EXPORT_DIR = { value = "src/bindings", relative = true }
    ├── Cargo.toml                 # Cargo workspace: members = ["core", "cli", "src-tauri"], resolver = "3", edition = "2024"
    ├── package.json               # React 19, Vite, Tailwind v4, Vitest, ESLint, Tauri CLI
    ├── index.html
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── eslint.config.js
    ├── core\                      # `koma-core`: UI-free domain logic, storage, SQLite mirror, divergence sync, MCP core
    │   ├── Cargo.toml
    │   └── src\
    │       ├── lib.rs
    │       ├── error.rs
    │       ├── model.rs           # Task, Comment, ProjectConfig, StatusDef, TypeDef, Template, SyncState, MoveOptions
    │       ├── id.rs              # Prefix normalization, ID-### parsing, allocation, @ID-### link extraction & rewriting
    │       ├── order.rs           # Fractional rank math (append, insert between, midpoint, column rebalance)
    │       ├── files.rs           # .tasks/ atomic JSON read/write, deterministic canonical hash, project discovery
    │       ├── git.rs             # Lightweight .git/HEAD branch reader (no git.exe spawning)
    │       ├── db.rs              # SQLite connection (WAL, busy_timeout, foreign_keys), schema migrations, FTS5
    │       ├── engine.rs          # Unified CRUD, template application, ready/filter queries, cross-project moves
    │       ├── sync.rs            # 3-way divergence computation and Push/Pull/KeepApp/KeepRepo resolution
    │       ├── watcher.rs         # `notify` directory watcher with self-write suppression and debounced events
    │       ├── config.rs          # App data dir resolution (`KOMA_DATA_DIR` vs release dir) and watched-root settings
    │       └── mcp_core.rs        # Tool definitions, JSON Schema inputs, and JSON-RPC request dispatch over Engine
    ├── cli\                       # `koma` standalone CLI + stdio MCP binary (no Tauri dependency)
    │   ├── Cargo.toml
    │   └── src\
    │       ├── main.rs            # Subcommand router, CWD project resolution, --json envelope formatter
    │       └── mcp_stdio.rs       # Stdio JSON-RPC 2.0 loop delegating to `koma_core::mcp_core`
    ├── src-tauri\                 # Thin Tauri v2 desktop shell (`crate-type = ["rlib"]` in [lib])
    │   ├── Cargo.toml
    │   ├── build.rs
    │   ├── tauri.conf.json
    │   ├── capabilities\
    │   │   └── default.json
    │   └── src\
    │       ├── main.rs
    │       ├── lib.rs             # Single-instance, window-state, Mica setup, hidden start, state initialization
    │       ├── commands.rs        # Tauri #[tauri::command] wrappers over koma-core Engine
    │       ├── events.rs          # Bridges core watcher callbacks to Tauri window events
    │       └── shortcuts.rs       # Window title bar / maximize helpers if needed alongside frontend VK_* handlers
    └── src\                       # React 19 + TypeScript UI
        ├── main.tsx
        ├── App.tsx
        ├── index.css              # Tailwind v4 + @theme light-dark() tokens + [data-backdrop="mica"]
        ├── strings.ts             # Single source of all user-facing labels and messages
        ├── api.ts                 # Sole module calling @tauri-apps/api invoke/listen
        ├── standIns.ts            # Realistic sample fixtures when running UI outside Tauri (`npm run dev`)
        ├── queries.ts             # React Query keys, hooks, and Tauri event invalidation wiring
        ├── navigation.ts          # Active route state (Command Center, project views, Templates, Settings)
        ├── shortcuts.ts           # Windows virtual-key (`e.code` / `VK_*`) Ctrl chord handler
        ├── markdown.ts            # Safe Markdown rendering (`marked` + `dompurify`) + `@ID-###` interactive links
        ├── bindings\              # Generated by `ts-rs` on `cargo test`; never edited by hand
        ├── components\            # Reusable UI primitives, NewTaskModal, TaskDrawer, HoverPreviewCard, PrioritySlider, etc.
        └── views\                 # CommandCenterView, ProjectBoardView, ProjectListView, ParkedView, ArchiveView, TemplatesView, SettingsView
```

### Module Responsibility Matrix

| Crate or Folder | Module | Responsibility |
| --- | --- | --- |
| `koma-core` | `model.rs` | All domain structs/enums with `serde` and `ts_rs::TS` exports (`Task`, `ProjectConfig`, `SyncState`, `Template`, `MoveResult`) |
| `koma-core` | `id.rs` | Format/parse `ID-###`, allocate `next_id`, extract `@ID-###` mentions, rewrite mentions on move |
| `koma-core` | `order.rs` | Compute fractional `order` values (`max + 1000.0`, `(a + b) / 2.0`, deterministic rebalance below `1e-6`) |
| `koma-core` | `files.rs` | Atomic `.tasks/<ID>.json` and `project.json` I/O, canonical SHA-256 hashing, watched-folder `.tasks` scanning |
| `koma-core` | `git.rs` | Read `.git/HEAD` (walk upward from project root) to identify current branch name or detached HEAD SHA |
| `koma-core` | `db.rs` | Open/migrate `koma.db`, enforce `WAL` + `busy_timeout`, maintain FTS5 triggers/queries, aliases, and tombstones |
| `koma-core` | `engine.rs` | Orchestrate mutations atomically across `.tasks/` + SQLite, template merging, `ready` filtering, and cross-project moves |
| `koma-core` | `sync.rs` | Compare disk hash, DB hash, `last_synced_hash`, branch, and tombstones; execute Push, Pull, Keep App, Keep Repo |
| `koma-core` | `watcher.rs` | Watch registered `.tasks/` and watched parent roots with `notify`, suppressing self-writes for 500 ms |
| `koma-core` | `mcp_core.rs` | Expose MCP tool descriptors and handle `initialize`, `tools/list`, and `tools/call` |
| `koma-cli` | `main.rs` | Parse CLI flags with `clap`, auto-discover project from CWD, emit human tables or `--json` envelopes |
| `koma-cli` | `mcp_stdio.rs` | Read newline-delimited JSON-RPC from stdin and write responses strictly to stdout |
| `src-tauri` | `lib.rs` & `commands.rs` | Configure frameless Mica window, initialize shared `Engine` + watcher, expose commands and emit change events |
| `src/` | `api.ts` & `queries.ts` | IPC gateway, React Query cache synchronization, and browser `standIns.ts` fallback |
| `src/` | `components/` & `views/` | Sidebar, Command Center, Board, List, Parked, Archive, Templates, Settings, Modal, Drawer, Hover Card, Palette |

### Toolchain and Dependency Baseline

Verified toolchain versions installed on this machine: `rustc 1.99.1`, `cargo 1.99.1`, `node v26.12.1`, `npm 12.2.3`.

#### Rust Workspace Crates (`koma\Cargo.toml` and Subcrates)

- `serde = { version = "1", features = ["derive"] }`
- `serde_json = "1"`
- `rusqlite = { version = "0.41", features = ["bundled"] }`
- `sha2 = "0.11"`
- `thiserror = "2"`
- `dirs = "7"`
- `ts-rs = "12.0.1"`
- `chrono = { version = "0.4", features = ["serde"] }`
- `uuid = { version = "1", features = ["v4"] }`
- `regex = "1"`
- `notify = "8"` (with `notify-debouncer-mini` or manual 150 ms debounce in `watcher.rs`)
- `clap = { version = "4", features = ["derive"] }` (in `cli`)
- `tauri = "2"`, `tauri-plugin-single-instance = "2"`, `tauri-plugin-window-state = "2"`, `tauri-plugin-dialog = "2"`, `tauri-plugin-opener = "2"`, `window-vibrancy = "0.8.1"` (in `src-tauri` only)
- `tempfile = "3"` (in `[dev-dependencies]`)

#### Frontend Packages (`koma\package.json`)

- Runtime: `react` (`^19.1.0`), `react-dom` (`^19.1.0`), `@tanstack/react-query`, `@tauri-apps/api` (`^2`), `@tauri-apps/plugin-dialog` (`^2`), `@tauri-apps/plugin-opener` (`^2`), `lucide-react`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `marked`, `dompurify`.
- Dev: `typescript`, `vite`, `@vitejs/plugin-react`, `tailwindcss` (`^4`), `@tailwindcss/vite`, `eslint`, `typescript-eslint`, `vitest`, `@types/react`, `@types/react-dom`, `@types/dompurify`, `@tauri-apps/cli` (`^2`).

---

## Core Technical Contracts

### Task File Schema (`.tasks/<ID>.json`)

Filenames follow `<ID>.json` using `<PREFIX>-<NUM:03>.json` (for example `KOTO-001.json`, expanding naturally to `KOTO-1000.json` once past `999`). Writes must create a temporary file inside the same `.tasks\` directory, write pretty-printed JSON with a trailing newline, and atomically rename over the target path.

| Field | Rust / JSON Type | Constraints and Behavior |
| --- | --- | --- |
| `schema_version` | `u32` | Always `1` in v1; parser rejects higher versions with an explicit upgrade error |
| `id` | `String` | Project prefix + `-` + zero-padded number (`KOTO-014`); prefix may be any length and preserve user-chosen casing |
| `aliases` | `Vec<String>` | Prior task IDs retained after cross-project moves; indexed in `task_aliases` for `@ID` resolution |
| `title` | `String` | Required non-empty single-line summary (trimmed on write) |
| `description` | `String` | Markdown string (`""` if empty); supports `@ID-###` task mentions |
| `type` | `String` | Category ID (e.g., `bug`, `feature`, `improvement`, `task`, or custom project `type`) |
| `status` | `String` | Status ID defined in `.tasks/project.json` (each status maps to one of the 6 semantic groups) |
| `priority` | `u8` | Integer `1..=10` where `10` is highest urgency and `1` is lowest; defaults to `5` |
| `labels` | `Vec<String>` | Normalized lowercase slugs; supports built-in `quick-win` and `only-if-proven-necessary` |
| `order` | `f64` | Column-relative fractional rank; ascending `order` controls visual card order top-to-bottom |
| `parent` | `Option<String>` | Optional parent task ID (stored in v1; dependency graph UI deferred to v2+) |
| `blocked_by` | `Vec<String>` | Optional blocking task IDs; tasks with any blocker whose status group is not `done` or `parked` are excluded from `ready` |
| `comments` | `Vec<Comment>` | Ordered array of `{ id, author, author_type, body, created_at, updated_at }` where `author_type` is `"human"` or `"agent"` |
| `created_at` | `String` | UTC RFC 3339 timestamp set once at creation |
| `updated_at` | `String` | UTC RFC 3339 timestamp refreshed on any metadata or comment change |
| `closed_at` | `Option<String>` | Set when status enters the `done` semantic group; cleared to `None` if reopened |

### Project Config Schema (`.tasks/project.json`)

| Field | Rust / JSON Type | Purpose |
| --- | --- | --- |
| `schema_version` | `u32` | Always `1` in v1 |
| `name` | `String` | Human-readable project name (e.g., `"Kotodama"`) |
| `prefix` | `String` | Linear-style ID prefix (any length, any case, `[A-Za-z0-9]+`, e.g., `KOTO` or `Mod`) |
| `next_id` | `u32` | Monotonic counter starting at `1`; incremented and flushed atomically on task creation or move-in |
| `default_template` | `Option<String>` | Template ID automatically applied when opening the New Task modal in this project |
| `types` | `Vec<TypeDef>` | `{ id, label }` list; seeded with `bug`, `feature`, `improvement`, `task`, extendable per project |
| `statuses` | `Vec<StatusDef>` | Ordered `{ id, label, group, visible_on_board, order }` definitions |
| `labels` | `Vec<LabelDef>` | `{ id, label }` project tags merged with global built-in labels (`quick-win`, `only-if-proven-necessary`) |
| `templates` | `Vec<TemplateDef>` | Project-specific templates (`{ id, name, title_prefix, default_type, default_status, default_priority, default_labels, body }`) |

#### Default Statuses and Semantic Groups

The six semantic groups are fixed across the app so global views and agent logic always understand every project:

| Group | Meaning in Koma | Default Statuses Seeded on `init` |
| --- | --- | --- |
| `triage` | Newly captured work awaiting categorization | `Triage` (`visible_on_board: true`) |
| `pending` | Ready to be picked up (`ready` queries pull `pending` and `triage`) | `Pending` (`visible_on_board: true`) |
| `active` | Currently in progress by human or agent | `Current` (`visible_on_board: true`) |
| `review` | Agent or implementation complete; awaiting human verification | `Review` (`visible_on_board: true`) |
| `done` | Finished work (Board column caps to recent closures; Archive shows all) | `Done` (`visible_on_board: true`) |
| `parked` | Deferred or conditional items surfaced in Parked view, not active Board | `Later` (`visible_on_board: false`), `In Consideration` (`visible_on_board: false`) |

### Deterministic Hashing Rule

Compute `disk_hash` and `db_hash` by serializing the `Task` struct with `serde_json::to_string_pretty` + `\n` and hashing the exact UTF-8 bytes with SHA-256 (lowercase hex). Keeping serialization identical across disk writes and SQLite mirror hashes guarantees zero false-positive divergences on whitespace or key order.

### SQLite Mirror Schema (`koma.db`)

Open `koma.db` with `PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`. Store `schema_migrations` (`version INTEGER PRIMARY KEY, applied_at TEXT`) and create these tables:

- `app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL)` — watched parent folders, global templates, UI preferences (e.g., `done_board_days`, `done_board_limit`).
- `projects (uid TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, prefix TEXT NOT NULL, next_id INTEGER NOT NULL, config_json TEXT NOT NULL, is_pinned INTEGER NOT NULL, last_branch TEXT, updated_at TEXT NOT NULL)`
- `tasks (internal_uid TEXT PRIMARY KEY, project_uid TEXT NOT NULL REFERENCES projects(uid) ON DELETE CASCADE, id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, task_type TEXT NOT NULL, status TEXT NOT NULL, status_group TEXT NOT NULL, priority INTEGER NOT NULL, labels_json TEXT NOT NULL, sort_order REAL NOT NULL, parent_id TEXT, blocked_by_json TEXT NOT NULL, comments_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT, payload_json TEXT NOT NULL, db_hash TEXT NOT NULL, last_synced_hash TEXT, last_synced_branch TEXT, disk_hash TEXT, disk_path TEXT, sync_state TEXT NOT NULL, UNIQUE(project_uid, id))`
- `task_aliases (alias_id TEXT NOT NULL, project_uid TEXT NOT NULL, internal_uid TEXT NOT NULL REFERENCES tasks(internal_uid) ON DELETE CASCADE, PRIMARY KEY(alias_id, internal_uid))`
- `task_tombstones (internal_uid TEXT, project_uid TEXT NOT NULL, task_id TEXT NOT NULL, disk_path TEXT NOT NULL, deleted_at TEXT NOT NULL, PRIMARY KEY(project_uid, task_id))`
- `tasks_fts` (`CREATE VIRTUAL TABLE tasks_fts USING fts5(internal_uid UNINDEXED, id, title, description, comments_text)`) kept updated on every upsert/delete.

### Three-Way Divergence Sync State Machine

Read the current branch name from `.git/HEAD` (walking upward from the project directory; returns `None` if not inside a Git repo). Compute each task's `sync_state` using `db_hash` (SQLite mirror), `disk_hash` (current `.tasks/<ID>.json`), `baseline` (`last_synced_hash`), and `task_tombstones`:

| Condition (`db` vs `disk` vs `baseline`) | `sync_state` | Meaning and Recommended UI Badge |
| --- | --- | --- |
| `db == disk` and `disk == baseline` | `synced` | Clean; no action needed |
| `disk` missing, tombstone exists, `db` absent | `synced` | Properly deleted in both app and repo |
| `disk` exists, `db` absent, no tombstone | `untracked_on_disk` | New task appeared externally (e.g., `git pull` or another branch); Pull adds it to SQLite |
| `disk` missing, `db` exists, no tombstone | `missing_on_disk` | Task exists in SQLite but not on disk (typical after switching to an older branch) |
| `disk == baseline` and `db != baseline` | `diverged_app_newer` | App edited offline or while repo was read-only; Push writes `db` to disk |
| `db == baseline` and `disk != baseline` | `diverged_repo_newer` | File modified externally (branch/pull/manual); Pull imports `disk` into SQLite |
| `db != baseline` and `disk != baseline` and `db != disk` | `diverged_conflict` | Both app and disk changed since `last_synced_hash`; user picks Keep App or Keep Repo |
| `disk` exists, tombstone exists | `diverged_deleted_in_app` | Deleted via app earlier, reappeared on disk (branch switch/pull); user picks Keep App (re-delete file) or Keep Repo (restore) |

#### Resolution Actions

- **Pull Repo to App** (project-wide or per-task Keep Repo): parses disk `.tasks/*.json` (and `project.json`), updates SQLite `payload_json`, sets `db_hash = disk_hash`, `last_synced_hash = disk_hash`, `last_synced_branch = current_branch`, `sync_state = "synced"`, and clears matching tombstones. For project-wide Pull, tasks `missing_on_disk` remain flagged unless explicitly archived/kept or synced from the branch where they live.
- **Push App to Repo** (project-wide or per-task Keep App): serializes SQLite `payload_json` atomically to `.tasks/<ID>.json`, removes files for `diverged_deleted_in_app`, updates `disk_hash = db_hash`, `last_synced_hash = db_hash`, `last_synced_branch = current_branch`, and `sync_state = "synced"`.

### Cross-Project Move and Fractional Ordering

#### Cross-Project Move Algorithm (5 Steps)

1. Load target project's `.tasks/project.json`, allocate `new_id = format!("{}-{}", target.prefix, padded(target.next_id))`, and increment `target.next_id`.
2. Append old `task.id` to `task.aliases` (deduplicated), set `task.id = new_id`, and append to the target's active status column with `order = max_order + 1000.0`.
3. Map `type` and `status`: preserve exact IDs if present in target project; otherwise map `status` to the first target status sharing the same semantic `group` (`pending`, `active`, etc.) and fall back `type` to the target project's default `type` while adding the old type name to `labels` so no context is lost. Preserve all existing `labels`.
4. Write the new file in `<target>/.tasks/<new_id>.json`, update `<target>/.tasks/project.json`, delete the old `<source>/.tasks/<old_id>.json`, and update SQLite (`project_uid`, `id`, `task_aliases`, `task_tombstones` for the old path, and `last_synced_hash`).
5. If `rewrite_mentions` is requested, scan open tasks across SQLite (or within source/target projects) and replace `@<OLD_ID>` token boundaries with `@<NEW_ID>`, saving only modified tasks. Even without rewriting, `@<OLD_ID>` links continue resolving via `task_aliases`.

#### Fractional Ordering Math

- Append to column bottom: `next_order = max_column_order + 1000.0` (or `1000.0` if column empty).
- Insert at top before `first`: `first / 2.0` (if `first > 1e-6`, else trigger rebalance).
- Insert between `prev` and `next`: `mid = (prev + next) / 2.0`.
- Rebalance only when `(next - prev).abs() < 1e-6` (or `mid == prev || mid == next`): reassign that column's tasks evenly to `1000.0, 2000.0, 3000.0, ...` in a single batch write. Normal drag-and-drop reorders modify **only the single moved task's JSON file**.

### CLI and MCP Contract (`koma`)

#### Project Resolution Algorithm

1. If `--project <name-or-prefix>` is passed, look up by exact project name (case-insensitive) or prefix in SQLite.
2. Otherwise walk upward from `std::env::current_dir()` checking each ancestor for `.tasks/project.json`. If found, match or auto-register that `.tasks/` root in `koma.db`.
3. If no `.tasks/` directory exists upward, match CWD against registered project root paths in `koma.db` (longest matching path prefix). Fail with a clear error code `PROJECT_NOT_FOUND` if none matches.

#### CLI Commands and `--json` Envelope

All CLI subcommands accept global `--json` and `--project <name-or-prefix>`. Under `--json`, every command prints a single JSON object to stdout:
`{ "ok": true, "data": <payload> }` or `{ "ok": false, "error": { "code": "<UPPER_SNAKE>", "message": "<human explanation>" } }` (non-zero exit code on error).

- `koma init [--prefix <PREFIX>] [--name <NAME>]` — initializes `.tasks/project.json` in CWD, registers project in `koma.db`, and creates sample status defaults.
- `koma projects [list | add <path> | watch <parent-path> | remove <name>]`
- `koma list [--status <id>] [--group <group>] [--type <type>] [--label <label>] [--quick-win] [--min-priority <1-10>] [--all]`
- `koma ready [--limit <n>]` — returns unblocked tasks in `triage` or `pending` semantic groups sorted by `priority DESC, order ASC, created_at ASC`.
- `koma show <ID>` — accepts current `id` or any alias in `aliases[]`; resolves `@ID-###` link previews.
- `koma create "<title>" [-d "<markdown>"] [--type <t>] [--status <s>] [-p <1-10>] [-l <labels>] [--template <name>] [--parent <ID>] [--blocked-by <IDs>]`
- `koma update <ID> [--title ...] [-d ...] [--type ...] [--status ...] [-p ...] [--add-label ...] [--remove-label ...] [--blocked-by ...]`
- `koma comment <ID> "<markdown>" [--author <name>] [--author-type human|agent]`
- `koma move <ID> --to <target-project> [--rewrite-mentions]`
- `koma delete <ID>` — removes `.json` file and records tombstone in SQLite.
- `koma sync-status [--all]` — lists divergence counts and per-task sync states.
- `koma sync [--project <name>] [--direction push|pull] [--task <ID> --keep app|repo]`
- `koma templates [list | show <id>]`
- `koma prime` — outputs compact project summary, valid statuses/types, and agent workflow instructions (for `AGENTS.md` hooks).
- `koma mcp` — starts stdio JSON-RPC 2.0 MCP server.

#### Stdio MCP Tools (`koma mcp`)

| MCP Tool Name | Required Args | Optional Args | Purpose |
| --- | --- | --- | --- |
| `koma_list_projects` | `—` | `—` | List tracked projects with prefixes and open/review/divergence counts |
| `koma_list_tasks` | `—` | `project`, `status`, `group`, `type`, `label`, `quick_win`, `search`, `limit` | Compact task list for low-token scanning |
| `koma_ready_tasks` | `—` | `project`, `limit` | Unblocked `triage`/`pending` work sorted by highest priority first |
| `koma_get_task` | `id` | `project` | Full task JSON, comment thread, blockers, and resolved `@ID` summaries |
| `koma_create_task` | `title` | `project`, `description`, `type`, `status`, `priority`, `labels`, `template`, `parent`, `blocked_by` | Create task via template defaults and allocate sequential `ID-###` |
| `koma_update_task` | `id` | `project`, `title`, `description`, `type`, `status`, `priority`, `labels`, `parent`, `blocked_by` | Update task fields atomically on disk and in SQLite |
| `koma_add_comment` | `id`, `body` | `project`, `author`, `author_type` (defaults `"agent"`) | Append Linear-style comment without clobbering description |
| `koma_move_task` | `id`, `target_project` | `project`, `rewrite_mentions` | Move task to another project, re-ID, and record alias |
| `koma_delete_task` | `id` | `project` | Delete task file and record tombstone |
| `koma_sync_status` | `—` | `project` | Report any repo/SQLite divergences before or after branch changes |
| `koma_list_templates` | `—` | `project` | Return shared and project-specific templates |

### Tauri IPC, Watcher Events, and Windows Shortcuts

- **Tauri Events**: `watcher.rs` debounces filesystem events (~150 ms) and skips paths written by `Engine` within the last 500 ms. External changes emit `koma://tasks-changed`, `koma://divergence-changed`, or `koma://projects-changed` (carrying `{ projectUid, taskIds }`), causing `queries.ts` to invalidate affected React Query keys without losing scroll position.
- **Auto-Save Conflict Guard**: While the user's cursor is focused inside the Detail Drawer's description or comment editor, incoming external changes to that specific task show an inline reload banner (`ExternalUpdateNotice` in `strings.ts`) rather than replacing text mid-keystroke; blur flushes pending local text only if no conflict occurred.
- **Windows `Ctrl` Shortcuts (`shortcuts.ts`)**: For custom letter chords (`Ctrl+K` Command Palette, `Ctrl+N` New Task, `Ctrl+/` or `Ctrl+F` search focus), match `event.code` (`KeyK`, `KeyN`, `KeyF`) and guard `!event.altKey && !event.metaKey && event.ctrlKey` so split-layout drivers like BÉPO work seamlessly while native clipboard shortcuts (`Ctrl+C`/`V`/`X`/`A`/`Z`/`Y`) and `AltGr` (`ctrlKey && altKey`) are never hijacked.

---

## Implementation Phases

### Phase 0: Workspace Scaffold, Build Pipeline, and Project Docs

#### Goal

Stand up the Cargo + Vite + Tauri v2 workspace structure, build/check scripts, and Koma meta documentation so `Scripts\Check.cmd` passes from day one.

#### Deliverables

- [x] Create `Apps\Koma\.gitignore` (ignoring `target/`, `node_modules/`, `dist/`, `.cargo/config.toml`, `*.log`).
- [x] Create git-ignored `Apps\Koma\.cargo\config.toml` redirecting `[build] target-dir = "D:\\Dev\\koma\\target"` and `[env] KOMA_DATA_DIR = "D:\\Dev\\koma\\data"`.
- [x] Create `Apps\Koma\koma\.cargo\config.toml` setting `TS_RS_EXPORT_DIR = { value = "src/bindings", relative = true }`.
- [x] Initialize `Apps\Koma\koma\Cargo.toml` (`members = ["core", "cli", "src-tauri"]`, `resolver = "3"`, `edition = "2024"`, `[profile.release]`) and minimal crate manifests for `core`, `cli`, and `src-tauri` (`crate-type = ["rlib"]` for `koma_lib`).
- [x] Initialize `Apps\Koma\koma\package.json`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`, `eslint.config.js`, and install npm dependencies (`npm install`).
- [x] Create stub `koma\src\strings.ts`, `koma\src\api.ts`, `koma\src\standIns.ts`, `koma\src\index.css`, and minimal `App.tsx` + `src-tauri\tauri.conf.json` + `capabilities\default.json`.
- [x] Create `Apps\Koma\AGENTS.md`, `Apps\Koma\DESIGN.md` (referencing `../../DESIGN.md`, noting deferred visual declarations), `Apps\Koma\CHANGELOG.md`, `Apps\Koma\FEATURES.md`, `Apps\Koma\TESTING.md`, and `Apps\Koma\Scripts\{Check.cmd,Dev.cmd,Build.cmd,Prune-Build.ps1}`.

#### Implementation Details and Edge Cases

- Run `npm install` outside the sandbox only if network access is required; do not copy `unrar_sys`, `sevenz-rust2`, or unrelated crates from Tsundoku.
- Ensure `eslint.config.js` forbids unused vars and sets `--max-warnings 0` in `npm run lint`.
- Add a first smoke test in `core` and a placeholder Vitest test in `src/` so `cargo test` and `npm test` execute real test runners immediately.

#### Verification Gate

- Run `Apps\Koma\Scripts\Check.cmd` and verify exit code `0` across `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and `npm run check`.

---

### Phase 1: Core Models, File Storage, and Project Discovery (`koma-core`)

#### Goal

Implement all domain models with `ts-rs` exports, deterministic task/project JSON I/O, ID allocation, fractional ordering math, and watched-folder project discovery in `koma-core`.

#### Deliverables

- [x] `core/src/error.rs`: `KomaError` enum using `thiserror::Error` with stable error codes (`Validation`, `NotFound`, `Conflict`, `Io`, `Sqlite`, `SchemaVersion`, `ProjectNotFound`).
- [x] `core/src/model.rs`: `Task`, `Comment`, `AuthorType`, `ProjectConfig`, `StatusDef`, `StatusGroup`, `TypeDef`, `LabelDef`, `Template`, `SyncState`, `DivergenceInfo`, `TaskFilter`, `CreateTaskInput`, `UpdateTaskInput`, `MoveTaskInput`, `AppSettings` — all deriving `Serialize`, `Deserialize`, `TS` (`#[ts(export)]`).
- [x] `core/src/id.rs`: prefix validator, `ID-###` parser/formatter (`parse_id`, `format_id`), `@ID-###` regex extractor (case-insensitive word/punctuation boundary matching), and text rewriter.
- [x] `core/src/order.rs`: `append_order`, `prepend_order`, `between_order`, and `rebalance_column`.
- [x] `core/src/files.rs`: atomic write (`NamedTempFile` in `.tasks/` + persist), canonical SHA-256 hashing (`hash_task`), `read_project_config`, `write_project_config`, `read_task_file`, `write_task_file`, `scan_watched_roots` (depth-bounded, ignoring `node_modules`, `.git`, `target`, `dist`).
- [x] `core/src/git.rs`: `read_current_branch(project_root)` reading `.git/HEAD` (`ref: refs/heads/...` or short SHA).
- [x] `core/src/config.rs`: resolve `KOMA_DATA_DIR` (dev/test override) vs `%LocalAppData%\io.github.fuzen777.koma` (release).

#### Implementation Details and Edge Cases

- Validate `priority` strictly in `1..=10`; reject `0` or `11+` at `core` boundaries.
- Enforce `ID` uniqueness and case-preserving prefix (`Mod-001` vs `KOTO-001`) while treating lookups case-insensitively (`koto-1` or `KOTO-001` resolves cleanly).
- Never mutate unrelated `.tasks/*.json` files when writing a single task; pretty-print with 2-space indent and trailing `\n`.

#### Verification Gate

- `cargo test --workspace` passes unit tests covering: `ID-###` formatting past `999`, `@ID-###` extraction/rewriting edge cases, fractional ordering precision and rebalance threshold `< 1e-6`, atomic file writes, canonical hash stability, `.git/HEAD` branch parsing (`main`, nested branch `feat/ui`, detached SHA, non-git folder), and watched-root scanning ignoring `node_modules`/`.git`.
- Verify `koma/src/bindings/*.ts` files are generated cleanly; run `Scripts\Check.cmd` and pass with `0` warnings.

---

### Phase 2: SQLite Mirror, FTS5 Search, CRUD, and Cross-Project Moves (`koma-core`)

#### Goal

Build the SQLite mirror database, FTS5 full-text search, unified `Engine` CRUD API, template application, ready-work filtering, and atomic cross-project task moves.

#### Deliverables

- [x] `core/src/db.rs`: `Database::open` / `open_in_memory`, pragma initialization (`WAL`, `busy_timeout = 5000`, `foreign_keys = ON`), idempotent SQL migrations, project/task/alias/tombstone CRUD, and `tasks_fts` FTS5 search.
- [x] `core/src/engine.rs`: `Engine` wrapping `Database` + filesystem operations under safe locking:
  - Project management (`init_project`, `add_watched_root`, `pin_project`, `remove_project`, `update_project_config`, `list_projects_summary`).
  - Task lifecycle (`create_task`, `get_task` by ID or alias, `list_tasks`, `ready_tasks`, `update_task`, `reorder_task`, `add_comment`, `delete_task`, `move_task`).
  - Template CRUD (`list_templates`, `upsert_template`, `delete_template`, both global in `app_settings` and per-project in `project.json`).
  - Cross-task `@ID-###` resolution returning lightweight `TaskPreview` cards (resolving aliases across all projects).

#### Implementation Details and Edge Cases

- On `create_task`, apply project default template (or explicit `template_id`) for `type`, `status`, `priority`, `labels`, and `description` only for fields omitted by the caller.
- Automatically maintain `closed_at`: set timestamp when moving into a `done` semantic-group status, clear to `None` when moving out of `done`.
- In `ready_tasks`, exclude any task whose `status_group` is not `triage` or `pending`, or that has any `blocked_by` task ID whose status group is not `done` or `parked`. Sort by `priority DESC, sort_order ASC, created_at ASC`.
- In `move_task`, execute all 5 steps from the Cross-Project Move contract, recording a tombstone for the old path and inserting the old ID into `task_aliases`.

#### Verification Gate

- Unit/integration tests using `TempDir` and in-memory/temp `koma.db` verify: full CRUD, FTS5 search matching title/description/comments, `ready_tasks` blocker exclusion and `priority DESC` order, `closed_at` lifecycle, cross-project move updating `id` + `aliases[]` + semantic status mapping + `@OLD-ID` resolution/rewriting, and column fractional reorder touching only the moved file.
- `Scripts\Check.cmd` exits `0`.

---

### Phase 3: Three-Way Divergence Sync Engine and File Watcher (`koma-core`)

#### Goal

Implement 3-way divergence detection across `.tasks/` and `koma.db`, Push/Pull/Keep resolution workflows, and the debounced `notify` filesystem watcher.

#### Deliverables

- [x] `core/src/sync.rs`: `scan_project_sync(project_uid)`, `sync_status_all()`, `resolve_project_sync(project_uid, PushAppToRepo | PullRepoToApp)`, `resolve_task_sync(project_uid, task_id, KeepApp | KeepRepo)`.
- [x] `core/src/watcher.rs`: `WorkspaceWatcher` watching registered project `.tasks/` directories and watched parent roots, debouncing events (~150 ms), ignoring self-written paths for 500 ms (`SelfWriteGuard`), invoking callback with affected project/task IDs, and triggering `scan_project_sync` automatically when external changes arrive.

#### Implementation Details and Edge Cases

- Simulate Git branch switches without spawning `git`: when `last_synced_branch` differs from `.git/HEAD` or files appear/disappear/change externally, `scan_project_sync` must **never** delete SQLite rows automatically; instead classify them accurately (`missing_on_disk`, `untracked_on_disk`, `diverged_repo_newer`, `diverged_conflict`, `diverged_deleted_in_app`).
- Record internal writes in `SelfWriteGuard` *before* writing to `.tasks/` so Windows `notify` events triggered by Koma's own write do not bounce back as external divergences.
- Handle malformed external JSON files gracefully per-file (surface a project sync warning rather than crashing the watcher or failing the whole project load).

#### Verification Gate

- Tests simulate all 8 rows of the Divergence Sync State Machine (including external file edits, both-sides conflicts, deleted-in-app reappearing after branch switch, and missing-on-disk on older branch) and verify Push, Pull, Keep App, and Keep Repo leave `sync_state == "synced"` with accurate `last_synced_hash` and `last_synced_branch`.
- Watcher test confirms self-writes within the suppression window emit zero spurious divergence events while external edits trigger rescan + callback within 1 second.
- `Scripts\Check.cmd` exits `0`.

---

### Phase 4: Standalone `koma` CLI and Stdio MCP Server (`koma-cli`)

#### Goal

Expose all `koma-core` capabilities through a fast standalone `koma.exe` supporting human terminal output, strict `--json` output, and a stdio MCP server.

#### Deliverables

- [x] `core/src/mcp_core.rs`: MCP JSON-RPC 2.0 handler (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`) covering all 11 tools in the MCP Tool Table with JSON Schemas and clear validation errors.
- [x] `cli/src/main.rs`: `clap` subcommands (`init`, `projects`, `list`, `ready`, `show`, `create`, `update`, `comment`, `move`, `delete`, `sync-status`, `sync`, `templates`, `prime`, `mcp`), `--json` envelope, `--project` override, and CWD project discovery.
- [x] `cli/src/mcp_stdio.rs`: line-buffered stdin reader / stdout JSON-RPC writer (all logging to `stderr` only).

#### Implementation Details and Edge Cases

- Resolve CWD project even when invoked from a deep subdirectory (e.g., `Kotodama\kotodama\src\`) by walking upward for `.tasks\project.json`, then checking `koma.db` path prefixes.
- Support both `ID-###` and case-insensitive alias lookup across `show`, `update`, `comment`, `move`, and `delete`.
- Ensure `koma init` creates `.tasks/project.json` with default `types`, 7 default `statuses` across the 6 semantic groups, and `quick-win` / `only-if-proven-necessary` labels.

#### Verification Gate

- CLI integration tests invoke the compiled `koma` binary against a temp workspace with `KOMA_DATA_DIR` pointing to a temp dir: test `init`, `create`, `list --json`, `ready --json` (blocker exclusion + priority order), `comment`, `move` (alias resolution), `sync-status`, and `koma prime`.
- MCP stdio integration test pipes `initialize`, `tools/list`, `koma_create_task`, `koma_ready_tasks`, `koma_add_comment`, and `koma_get_task` JSON-RPC lines into `koma mcp` and verifies valid JSON-only stdout responses with exit code `0` and bounded timeout (`<= 10s`).
- `Scripts\Check.cmd` exits `0`.

---

### Phase 5: Tauri Shell, IPC Bridge, Mica Window, and Frontend Foundation

#### Goal

Build the frameless Tauri v2 Windows shell with Mica backdrop, complete Tauri command/event bindings, CSS design tokens, `strings.ts`, `api.ts`/`standIns.ts`, and core navigation shell.

#### Deliverables

- [x] `src-tauri/src/lib.rs`, `commands.rs`, `events.rs`, `tauri.conf.json`, `capabilities/default.json`: hidden-start window (`transparent: true`, `decorations: false`), `window-vibrancy` Mica setup with fallback flag (`backdrop: "mica" | "solid"`), `single-instance`, `window-state`, all `#[tauri::command]` IPC endpoints over shared `Arc<Engine>`, and watcher event emitter (`koma://tasks-changed`, `koma://divergence-changed`, `koma://projects-changed`).
- [x] `koma/src/index.css`: Tailwind v4 `@theme` semantic tokens (`light-dark(...)`), `[data-backdrop="mica"]` transparent window layer + `solid` fallback, 4 px scrollbars, `:focus-visible` rings.
- [x] `koma/src/strings.ts`: centralized Title Case labels and sentence-case messages.
- [x] `koma/src/api.ts`, `koma/src/standIns.ts`, `koma/src/queries.ts`: React Query provider, Tauri IPC wrapper, realistic multi-project browser fixtures (`Tsundoku`, `Kotodama`, `Enshrouded Mods`), and Tauri event listeners triggering query invalidation.
- [x] `koma/src/shortcuts.ts`: Windows virtual-key `e.code` `Ctrl` shortcut dispatcher (`Ctrl+K`, `Ctrl+N`, `Ctrl+/`).
- [x] `koma/src/components/WindowTitleBar.tsx`, `Sidebar.tsx`, `App.tsx`: frameless drag region, native-style window controls (`Minimize`, `Maximize/Restore`, `Close` with Snap Layouts / double-click toggle), collapsible or clean sidebar listing **Command Center**, **Projects** (with `review` count + divergence badges), **Templates**, and **Settings**.

#### Implementation Details and Edge Cases

- Window starts `visible: false` and shows after the first React frame (with a 3-second Rust safety fallback) to eliminate white flash on boot.
- Keep `koma_lib` `crate-type = ["rlib"]` only.
- Note in `Apps\Koma\DESIGN.md` that final signature color and density tokens are intentionally placeholder/open pending user choice, structured so changing 4 CSS variables updates the entire app.

#### Verification Gate

- `Scripts\Check.cmd` exits `0` (`cargo fmt`, `clippy`, `cargo test`, `tsc`, `eslint --max-warnings 0`, `vitest`).
- `npm run dev` (browser preview on `standIns.ts`) renders the shell cleanly with zero console errors; `cargo tauri build --debug --no-bundle` (or `Scripts\Dev.cmd` quick launch smoke with bounded timeout) compiles cleanly on Windows.

---

### Phase 6: Global Command Center and Project Views (Board, List, Parked, Archive)

#### Goal

Implement the cross-project Command Center and all four per-project task views (`Board`, `List`, `Parked`, `Archive`) with drag-and-drop fractional ordering and shared Hover Preview Cards.

#### Deliverables

- [x] `src/components/HoverPreviewCard.tsx`: shared floating preview card used both on Kanban cards (after a ~450 ms pointer rest) and `@ID-###` links, showing ID, title, `type`, `status`, `priority`, `labels`, blocker indicator, and rendered snippet of description.
- [x] `src/components/PriorityBadge.tsx`, `StatusPill.tsx`, `LabelChip.tsx`, `TaskCard.tsx`: reusable task card/row badges strictly tokenized via `index.css`.
- [x] `src/views/CommandCenterView.tsx`: global aggregation of `triage`, `active`, and `review` tasks across all discovered/pinned projects, grouped by semantic bucket (`Needs Review`, `Active`, `Needs Triage`) with project pills and quick status actions.
- [x] `src/views/ProjectBoardView.tsx`: customizable columns in the project's configured `statuses` order (`visible_on_board == true`), `@dnd-kit` drag-and-drop across columns (updating `status`) and within columns (calling `reorder_task` with fractional rank), plus cutoff filtering on the `Done` column (showing only recently closed tasks, e.g., last 14 days / configurable limit, with link to Archive).
- [x] `src/views/ProjectListView.tsx`: dense sortable table/list with filters (`type`, `status`, `priority`, `quick-win`, `labels`, text filter) and inline quick triage controls.
- [x] `src/views/ParkedView.tsx` & `src/views/ArchiveView.tsx`: dedicated views for `parked` statuses (`Later`, `In Consideration`) and full searchable `done` history.

#### Implementation Details and Edge Cases

- Dragging a card must show a clear drop indicator and optimistically update React Query cache before Tauri confirms, rolling back with an error toast if `core` rejects the move.
- `HoverPreviewCard` must clamp inside window viewport bounds (never clipping off the bottom/right edge) and dismiss cleanly on Escape, drag start, or scroll.
- Per-project view header remembers or defaults the view switcher (`Board | List | Parked | Archive`) cleanly and updates document/header context.

#### Verification Gate

- Frontend Vitest unit/component tests verify: `Done` board cutoff filtering vs `Archive` showing all completed tasks, `List` filter/sort combinations (`priority DESC`, `quick-win`), optimistic fractional reorder payload computation, and `CommandCenterView` semantic grouping across multiple projects.
- `Scripts\Check.cmd` exits `0`.

---

### Phase 7: New Task Modal, Detail Drawer, Markdown + `@` Links, Comments, and Templates

#### Goal

Deliver the full task creation, rich editing, `@ID-###` linking, Linear-style commenting, cross-project moving, and template management workflows.

#### Deliverables

- [x] `src/components/PrioritySlider.tsx`: one-click `1–10` stepped slider (`10 = Highest`, `1 = Lowest`, tabular numeric badge).
- [x] `src/components/MarkdownBody.tsx`: `marked` + `dompurify` renderer converting `@([A-Za-z0-9]+-\d+)` tokens outside code blocks into interactive task badges triggering `HoverPreviewCard` and opening the referenced task on click (resolving aliases too).
- [x] `src/components/NewTaskModal.tsx`: opened via button or `Ctrl+N`, pre-selecting the project's `default_template`, switching templates safely (replaces description only when untouched or after confirm), supporting `type`, `status`, `1–10` priority slider, `quick-win` toggle + `labels`, `parent`/`blocked_by` pickers, and `@ID-###` autocomplete popup in description.
- [x] `src/components/TaskDrawer.tsx`: slide-over side drawer with expand-width toggle, auto-save on change/blur for metadata and Markdown description, focus-aware watcher conflict banner (`ExternalUpdateNotice`), cross-project **Move to Project…** picker (with optional mention rewrite toggle), delete confirmation, and Linear-style `CommentsSection` (Markdown comments with `human`/`agent` author badge + timestamps).
- [x] `src/views/TemplatesView.tsx`: create, edit, duplicate, and delete global templates and per-project template overrides, plus setting a project's `default_template`.

#### Implementation Details and Edge Cases

- `@` autocomplete triggers when typing `@` at word start in description or comment boxes, searching SQLite across all projects (including aliases) so cross-project links like `@TSUN-012` work effortlessly.
- Auto-save debounces rapid slider/title changes while flushing immediately on blur or drawer close; if an external agent edited the same task while the user's description textarea is focused, keep user input intact and offer **Load External** / **Overwrite with Mine**.
- Moving a task via the drawer updates the active drawer/selection cleanly to the newly allocated `ID-###` (or switches to the target project if desired, clearly notified via toast).

#### Verification Gate

- Vitest tests verify: `@ID-###` Markdown linker skips inline code/fenced blocks while rendering interactive chips for `@KOTO-014`, `PrioritySlider` 1–10 click behavior, `NewTaskModal` template-switch protection when description is dirty, and `TaskDrawer` focus-safe conflict detection when `koma://tasks-changed` fires mid-edit.
- `Scripts\Check.cmd` exits `0`.

---

### Phase 8: Command Palette, Settings, Divergence Sync UI, and End-to-End Verification

#### Goal

Complete the `Ctrl+K` Command Palette, Settings (watched roots, pinned projects, custom project statuses/types/labels, `Done` board cutoff, agent setup helper), 3-way Divergence Sync UI, and full documentation/testing wrap-up.

#### Deliverables

- [x] `src/components/CommandPalette.tsx`: `Ctrl+K` modal supporting cross-project FTS5 task search (including aliases), jump-to-project/view, and instant `New Task` command.
- [x] `src/views/SettingsView.tsx`:
  - Watched parent folders (`Add Watched Folder…` via native dialog, rescan button) and manual pinned projects (`Add Project Folder…` / `Initialize New .tasks/`).
  - Per-project configuration editor: project name, `ID` prefix, custom `types`, custom `statuses` (name, semantic group, `visible_on_board` toggle, drag/button display reordering), `labels`, and `default_template`.
  - Global `Done` column cutoff settings, `New Task` shortcut rebind (`Ctrl+N` clashes with Everything), and one-click copy/install snippet for project `AGENTS.md` / MCP client config (`koma mcp`).
- [x] `src/components/DivergenceBanner.tsx` & `src/views/DivergenceModal.tsx`: top-of-project divergence bar showing count of diverged/missing/untracked tasks, one-click **Push App to Repo** / **Pull Repo to App**, and per-task diff summary with **Keep App** / **Keep Repo** buttons.
- [x] Finalize `Apps\Koma\FEATURES.md`, `Apps\Koma\TESTING.md`, `Apps\Koma\CHANGELOG.md` (`0.1.0`), and verify `Apps\Koma\AGENTS.md` reflects the exact shipped layout.

#### Implementation Details and Edge Cases

- Always show a confirmation dialog before destructive project-wide **Push** or **Pull** operations that overwrite or delete multiple tasks, stating exact counts (per `DESIGN.md` Destructive Actions rules).
- Test real Windows WebView2 startup (`Scripts\Dev.cmd` or debug exe with bounded timeout + CDP/smoke check) and verify `koma mcp` works against a real `.tasks/` repo created by the GUI, and GUI live-updates within 1 second when `koma` CLI/MCP mutates a task.

#### Verification Gate

- `Scripts\Check.cmd` passes with zero warnings (`cargo fmt`, `clippy -D warnings`, `cargo test`, `tsc`, `eslint --max-warnings 0`, `vitest`).
- `Scripts\Build.cmd` builds the release binary and NSIS installer cleanly into `D:\Dev\koma\target\release\bundle\nsis`.
- End-to-end smoke test passes in a temporary sandbox folder (`D:\Dev\koma\test-sandbox`): create project in GUI/CLI -> create task -> add comment via `koma mcp` -> confirm GUI picks up update -> simulate branch file divergence -> resolve via Sync UI -> move task to second project -> confirm `@OLD-ID` still resolves.

---

## Known Pitfalls and Guardrails

| Pitfall | Risk if Ignored | Guardrail |
| --- | --- | --- |
| Watcher echo loops | App writes `.json` → `notify` fires → app thinks file diverged externally | Record path in `SelfWriteGuard` (500 ms TTL) before every internal write |
| `SQLITE_BUSY` across GUI + CLI/MCP | Concurrent writes from Tauri and `koma.exe` fail with lock errors | Set `WAL` mode + `busy_timeout = 5000` on every connection open in `db.rs` |
| Non-atomic JSON writes | Watcher or crash reads truncated half-written `.json` task file | Write to temp file inside `.tasks/` and atomically rename (`persist`) |
| MCP stdout pollution | Any `println!` or debug print corrupts JSON-RPC stream and crashes MCP client | Enforce stderr-only logging in `cli` and forbid `println!` outside stdout envelope/JSON-RPC writer |
| Rebalancing entire columns on drag | Reordering one card dirties dozens of `.json` files in Git | Use fractional `order` midpoints; rebalance only when `gap < 1e-6` |
| Auto-save clobbering agent edits | Background `koma mcp` update wipes what the user is typing in Detail Drawer | Pause live overwrite while description/comment textarea has focus; show inline conflict banner |
| `staticlib` / `cdylib` 1.3 GB build bloat | Slow links and bloated `target` folder on Windows | Keep `crate-type = ["rlib"]` only in `src-tauri/Cargo.toml` and keep `Prune-Build.ps1` in `Check.cmd` |
| Hand-written TS mirror types | Rust/TS schemas silently diverge during iteration | Derive `ts_rs::TS` + `#[ts(export)]` on every IPC type and commit `src/bindings/` |
| Split-layout (`BÉPO`) `Ctrl` shortcut misfires | Matching `event.key` breaks `Ctrl+K`/`Ctrl+N` on split Windows keyboard layouts | Match `event.code` (Windows `VK_A`–`VK_Z` physical keys) and ignore `AltGr` (`ctrlKey && altKey`) |
| Hanging Windows test/smoke scripts | Stalled dev servers or WebView runs hang the agent loop indefinitely | Always wrap Windows smoke/E2E runs in hard timeout ceilings with process-tree cleanup (`taskkill /T /F`) |

---

## v1 Definition of Done

- [x] **Storage and Discovery**: Multiple projects under watched folders and manually pinned paths auto-discover `.tasks/project.json` and `ID-###.json` files cleanly.
- [x] **Branch-Safe SQLite Mirror**: External edits and simulated branch switches trigger accurate divergence badges (`missing_on_disk`, `untracked_on_disk`, `diverged_*`) and resolve cleanly via whole-project or per-task Sync actions.
- [x] **Full Triage Workflow**: Global Command Center, Board (with recent `Done` cutoff and fractional drag-and-drop), List, Parked, and Archive views work smoothly with custom `type`/`status` display order, `1–10` priority slider, and built-in `quick-win` label.
- [x] **Rich Task Authoring**: Shared/project templates, New Task modal, slide-over Detail Drawer with auto-save, Markdown + `@ID-###` links + shared Hover Preview Cards, cross-project move with `aliases[]`, and Linear-style `comments[]` all operate cleanly.
- [x] **Unified Agent Surface**: Standalone `koma` binary works from any project subdirectory via CLI (`--json`) and `koma mcp` over stdio with live GUI sync.
- [x] **Quality and Packaging**: `Scripts\Check.cmd` and `Scripts\Build.cmd` pass cleanly, `TESTING.md` documents any remaining visual/UX checks, and `FEATURES.md` / `CHANGELOG.md` reflect `0.1.0`.
