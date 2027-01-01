---
type: Agent Instructions
title: AGENTS
---

# Koma Agent Instructions

## Introduction

- Koma is a local-first Windows desktop project management and issue triage app (Tauri v2 + React + TypeScript over a shared Rust core) paired with a unified `koma` CLI and stdio MCP server.
- [PROJECT.md](./PROJECT.md) holds the product specification and resolved decisions; [PLAN.md](./PLAN.md) defines the phased implementation blueprint.

---

## Rules

- Keep `koma/core` and `koma/cli` completely free of Tauri dependencies. Business logic, `.tasks/` JSON I/O, SQLite mirroring, divergence sync, ID allocation, fractional ordering, and MCP request handling belong in `koma-core`.
- Rust types exposed to the UI derive `ts_rs::TS` with `#[ts(export)]`, and `cargo test --workspace` regenerates `koma/src/bindings/`. Never hand-write TypeScript copies of Rust domain types, and always commit regenerated bindings alongside Rust changes.
- All user-facing UI text lives in `koma/src/strings.ts`. Labels use Title Case (minor words `a, an, the, and, or, of, to, in, on, for, with, as, at, by, from` lowercase unless first or last); descriptions, empty states, and status messages use sentence case.
- All colors are tokens in `koma/src/index.css` using `light-dark(...)` and the effective window backdrop. Follow [DESIGN.md](./DESIGN.md) and the shared [DESIGN.md](../../DESIGN.md) before visual work.
- `koma/src/api.ts` is the only frontend module allowed to call `@tauri-apps/api` (`invoke`, `listen`, or window APIs), backed by `koma/src/standIns.ts` for browser preview (`npm run dev`).
- Every new setting states whether it is global only, project only, or both (global default with a project override). Statuses, types and labels follow the inheritance model in `koma/core/src/inheritance.rs`: the global configuration lives in `AppSettings`, a following project stores only its `overrides`, and its `statuses` / `types` / `labels` in `project.json` are a generated snapshot. Resolve them only through `resolve_taxonomy` and never edit the snapshot directly.
- Project templates are projects with `is_template`. `Database::list_projects`, `find_project` by name or prefix, and every query without a project leave them out, so a new listing stays clean by default. Use `list_projects_and_templates` for a change that must reach them too (shared settings, check or synced templates), and `useBoards` / `useLinkableTasks` in the UI to look up a board or its tasks by UID.
- The title bar is `@fuzen/ui`'s (`WindowTitleBar.tsx` fills its slots) with the `tauri-plugin-fuzen-title-bar` crate for Snap Layouts: keep both at the same version (`koma/package.json`, `koma/src-tauri/Cargo.toml`). The plugin lays an invisible window over Maximize that takes its clicks, so panels that stay open start below the bar, as `TaskDrawer` does.
- Never suppress Clippy, ESLint, or TypeScript warnings (`#[allow(...)]`, `eslint-disable`, `@ts-ignore`). Fix the underlying cause.
- Never print logs or debug banners to stdout when running `koma mcp`; stdout carries JSON-RPC 2.0 frames only and all diagnostics must go to stderr.
- Keep all source code inside `koma/`; meta documentation and `Scripts/` live at the project root.
- Never read or write `%LocalAppData%\io.github.fuzen777.koma` during dev or automated tests; use Koma Dev's own folder or `tempfile::TempDir`.
- **Koma Dev is a separate app** (`io.github.fuzen777.koma.dev`, data in `%LocalAppData%`). Every debug build is Dev, and so is an optimized one compiled with `FUZEN_CHANNEL=dev`. Ask `koma_core::config::IS_DEV_BUILD`, never `debug_assertions`. The app, the CLI and the MCP server open the engine with `Engine::open_for_this_build`, which in Dev refuses every project outside `<data>\Projects`, GitHub sync, `AGENTS.md` / `CLAUDE.md` writes and skill installs. `KOMA_DATA_DIR` marks a test run, which may also use the temporary folder. Never add a way around these checks.
- Never start work that has no Koma task: create one first (through the `koma` MCP server or `koma create`), even for a follow-up asked in chat, so every change leaves a trace. Log progress and the outcome on that task.
- Every implementation phase updates [FEATURES.md](./FEATURES.md) for shipped user-facing capabilities, records visual/real-app checks in the project's checks library (`.tasks/checks/`, through `koma check` or the `koma_create_check` / `koma_record_check_run` MCP tools; agent runs are evidence, a person's Passed run in the app verifies), and records Semantic Versioning entries in [CHANGELOG.md](./CHANGELOG.md) (maintained via Koma's Changelog tab, with optional per-project `changelog_path` override). `CHANGELOG.md` is the single **user-facing** release notes file (shown in Koma's What's New dialog): write plain-English changes as `**Label** - Definition` without internal refactors, code symbols, file paths, or ticket IDs unless a user must act on them; **Koma holds the full dev-facing record**, including `.tasks/releases/` rollup records and the live auto-generated `.tasks/ledger.md` dev ledger updated on every task close/change.
- Release drafting and workspace tools (`koma_release_workspace`, `koma_save_release_draft`, `koma_publish_release`, and `koma release status|draft|discard|publish|update`) and work-cycle completion signaling (`koma_notify` and `koma notify`, delivering ephemeral signals under `<data_dir>/signals/`) are registered in `MCP_TOOL_NAMES` / `MCP_SAFE_TOOLS` (safe under `--no-destructive`).
- Global-only What's New settings live on `AppSettings`: `whats_new_seen_version` (last opened or dismissed version, `""` before first run) and `whats_new_auto_open` (default `true`).
- Work-cycle completion notification settings live on `AppSettings` (PC-local, not `.tasks/project.json`): `notify_work_complete` (global default `true`), `notify_work_complete_sound` (global-only default `true`, independent of `notification_sound`), and `notify_work_complete_projects` (per-project `Use Global` / `Notify` / `Mute` override map, omitted when empty).

---

## Layout

| Path | Contents |
| --- | --- |
| `koma/core` | `koma-core`: UI-free Rust domain models, `.tasks/` storage, SQLite mirror, 3-way divergence sync, file watcher, and MCP handler |
| `koma/cli` | `Koma-CLI.exe`: standalone CLI (`--json`) and stdio MCP server (`koma mcp`) over `koma-core`, and `koma.exe`, the launcher behind the `koma` command (a program because Git Bash and MCP clients can't start a `.cmd` by its short name) |
| `koma/src-tauri` | Thin Tauri v2 shell (`koma-desktop` binary + `koma_lib` rlib; bundled as `Koma.exe`): frameless Mica window, IPC commands, watcher event bridge |
| `koma/src` | React 19 + TypeScript + Tailwind v4 UI (`strings.ts`, `api.ts`, `standIns.ts`, `index.css`, `bindings/`, `components/`, `views/`) |
| `Scripts/` | `Check.cmd`, `Dev.cmd`, `Build.cmd`, `Koma - Build-Portable.cmd`, `Prune-Build.ps1`, and `Remove-Worktree.ps1` |

---

## Building and Testing

| Script | Purpose |
| --- | --- |
| `Scripts\Check.cmd` | Runs `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `npm run check`, and `Prune-Build.ps1` |
| `Scripts\Dev.cmd` | Runs Koma Dev with live reload (Vite on port `1422`) |
| `Scripts\Koma Dev - Build-Portable.cmd` | Builds Koma Dev and its CLI into `D:\Dev\Apps\Koma Dev` and opens it, leaving the daily app alone |
| `Scripts\Koma Dev - Copy-Boards.cmd` | Copies every tracked board into Koma Dev, never the other way |
| `Scripts\Build.cmd` | Builds the release app and per-user NSIS installer into Cargo's configured target directory |
| `Scripts\Koma - Build-Portable.cmd` | Builds and publishes release `Koma.exe` and standalone `cli\Koma-CLI.exe` to `D:\Apps\Fuzen\Koma` via `..\Publish-Portable.ps1`, swapping the `cli` files in place even while MCP servers are running |
| `Scripts\Prune-Build.ps1` | Deletes old builds of Koma's own crates from the build folder: see Build Folders and Worktrees. `-WhatIf` only lists |
| `Scripts\Remove-Worktree.ps1 <worktree>` | Removes a worktree whose work is on main, with its build folder: see Build Folders and Worktrees |

- On this PC, the git-ignored root `.cargo/config.toml` redirects Cargo's `target-dir` to `D:\Dev\koma\target` so build artifacts stay out of Google Drive.
- `koma/.cargo/config.toml` sets `TS_RS_EXPORT_DIR = src/bindings`.
- Run `Scripts\Koma - Build-Portable.cmd` to publish both `Koma.exe` and `cli\Koma-CLI.exe` to `D:\Apps\Fuzen\Koma` (or run `cargo build --release -p koma-cli` inside `koma/` for a standalone CLI-only build in Cargo's target directory).
- Bump the patch version together in `koma/package.json` (plus `koma/package-lock.json` root fields) and `[workspace.package]` of `koma/Cargo.toml` on dev commits without editing `CHANGELOG.md` or tagging. Use the shared `/release` skill (configured via `.release.json`) to curate `CHANGELOG.md`, tag `vX.Y.Z`, and run releases.

### Build Folders and Worktrees

- A worktree's build folder outlives it unless something deletes it: the three worktrees of the 2026-12-05 batch (`D:\Dev\koma\wt\A`, `B`, `D`) left 69 GB in `D:\Dev\koma\target-a`, `target-d` and `target-wtB` after their work was merged.
- A thread working in a worktree lets it build into its own `koma\target` (no `.cargo\config.toml` in it) rather than making a new `D:\Dev\koma\target-*` folder.
- Once its work is on main, the thread runs `Scripts\Remove-Worktree.ps1 <worktree>` (copied from Tsundoku's). It refuses the main checkout, a worktree whose HEAD isn't in main and one with uncommitted changes. Otherwise it removes the links in it (only the links), deletes its build folder when that's inside it or a `target-*` folder beside the checkout's that no other worktree builds into (never the checkout's own), then runs `git worktree remove` and `git worktree prune`.
- `Check.cmd` ends with `Prune-Build.ps1` (copied from Tsundoku's), and the daily Cap Build Folders task runs it too. In the build folder (cargo metadata's `target_directory`), it deletes old builds of our crates: the workspace's and those used from a folder (Fuzen-Kit's). Since Cargo 1.101 (2026-12-30 on this PC), a build is a folder `build\<package>\<hash>\`, and for each package and kind of build (library, tests, build script...) the builds more than an hour older than that kind's newest go. Entries of the older layout (`<crate>-<hash>` in `deps`, `.fingerprint` and `build`) and our `incremental` caches go when they are more than an hour older than the crate's newest. Third-party crates and the files at the top of `debug\` are never touched. A profile whose Cargo lock a build holds is left alone.
- A daily scheduled task, Cap Build Folders (`PowerShell\Build Folders` in the Coding folder), first runs every app's `Scripts\Prune-Build.ps1`, then cleans any build folder under `D:\Dev` that is still over 40 GB while no build holds its lock, third-party crates included.

<!-- koma:start -->
## Issue Tracking (Koma)

- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.
- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: "agent"`) instead of overwriting descriptions.
- Structure agent comments for quick scanning: lead with a plain-English `> [!abstract] TL;DR` callout (1–2 sentences, no file paths or code symbols), follow with short plain-English bullets, tuck file paths, symbols and commands inside a collapsed `> [!note]- Technical Details` callout, and end with a single-line status strip (`> [!tip] **Now:** ...` for ready/done, `> [!info] **Now:** ...` for review, `> [!warning] **Now:** ...` for blocked/partial). Preserve `**Pass**` and `**Deferred**` first-line headings when applicable.
- Sign comments and check runs with your model name, not your harness name (`Gemini`, not `Antigravity`). Include the version only if your system prompt or environment states it (`Claude Opus 5.6`); otherwise use the family name alone (`Claude`). Never guess a version.
- Record your reasoning effort with each comment (`comment_reasoning_effort` on `koma_update_task`, `reasoning_effort` on `koma_add_comment`) only when your environment or system prompt states it. In Claude Code, run `echo $CLAUDE_EFFORT` in the Bash tool (the `koma` CLI reads it by itself there). Leave it out when unknown; never guess.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments, checks, and releases only through Koma (MCP or CLI); `koma.db` is the sole source of truth (never create or edit legacy `.tasks/` files).
- Before committing, check all staged files (code, docs, and attachments) for secrets and identifying information (local user paths such as `C:\Users\<name>\...`, emails, real names, private URLs) and replace with repo-relative paths or placeholders.
- **Track all work in Koma**, including work outside /koma-grill and /koma-work. Before you change any files, search for an existing task and use it. If there is none and the work is clear enough to start, create the task without asking. If it isn't clear enough, create it in Triage with what is known, then ask only for what's missing. Creating a task is not approval to write code. Questions and read-only lookups don't need a task.
- **Choose where to ask grill questions.** Once /koma-grill or /koma-cycle has ordered its queue, count the questions for the whole queue. If there are 1 to 3 and each is quick to answer, ask them in chat as cards. Otherwise, read the koma-grill-page skill and put them all on one Fuzen-Lab page. If I ask for the page or the chat, that always wins.
- **Check the title of every task you grill.** If an agent couldn't tell what the task is about from the title alone, rewrite it. Name the feature and the change or problem, in one short line. If the old title held details the new one drops, keep them in the description. Report each rename as "old title → new title".
<!-- koma:end -->
