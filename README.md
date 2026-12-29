# Koma

*TODO.md was becoming a list of things I’ll never do.*
*Turns out, switching to a project manager involves either paying for a tool made for corporations, or using a free one that’s barely an upgrade over TODO.md.*

Most open-source tools I tested before building Koma had the same issue : they lacked at least one of the axes I actually needed, or fell apart once I had several repos going at once. Keeping a `TODO.md` inside each repo stayed simple right up until coding agents joined in, and formatting markdown lists by hand stopped scaling.

Koma (駒 : a board piece) is a local-first Windows project manager built for solo devs working across multiple repos alongside coding agents. Tasks live inside each repo’s `.tasks/` folder and get pulled into one fast Rust app, with a shared CLI and MCP server on top.

Point it at a folder of repos – or pin standalone folders anywhere on your PC – and explore from there. Below is a quick tour of what it covers ; [FEATURES.md](FEATURES.md) has the full breakdown if you want every detail.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="DOCUMENTATION/Images/Board-Dark.png">
  <source media="(prefers-color-scheme: light)" srcset="DOCUMENTATION/Images/Board-Light.png">
  <img alt="Koma board view showing Kanban columns, sidebar projects and subprojects, and task cards with types, priorities, labels, and effort estimates" src="DOCUMENTATION/Images/Board-Dark.png">
</picture>

## Projects and Subprojects

Everything sits in one sidebar, no matter where the repos live on disk. Got an idea for project B while working on project A ? Click it in the sidebar and log the task before you lose the thought.

Bigger projects usually split into distinct areas you want to focus on. Say you’re building a PC app and want a companion app for smartphones : repeating that in every title gets annoying fast, and labels feel out of place. **Subprojects** are "projects inside projects" – each gets its own folder, sidebar entry, counts, and agent context.

- **Command Center** - Pulls what needs attention – Review, Active, Triage, Quick Wins, Stale, or your own filtered views – from across your projects into one dashboard.
- **Command Palette (`Ctrl+K`)** - Searches across all projects, including old IDs left behind when a task moves to another repo.
- **Project Identity** - Give each project and subproject its own icon (Lucide or a local `.ico`, `.exe`, `.png`, or `.svg`) and accent color, pin the ones you live in to the top, and archive finished ones out of the way.

## Triage and Boards

Tasks are organized around five axes :

- **Status** - The "when" : Triage, Pending, In Progress, Review, Done, and Parked. Custom statuses map to those groups so cross-project views and agents always know where a task stands.
- **Type** - The "what" : Bug, Feature, Improvement, Task, Chore, Docs, Idea, or Concern.
- **Labels** - Free-form tags for whatever doesn’t fit Status or Type. Built-ins cover the common workflow cases :
  - **Quick Win** - Small, well-defined tasks an agent can usually knock out in one round.
  - **Agent Ready** - Specs are clear enough to hand off without more back-and-forth.
  - **Design** - Flags tasks that need a design talk first, so you can tell an agent to skip them.
  - **Maybe**, **Conditional**, and **Later** - Reasons a task sits in **Parked** instead of cluttering the board.
  - **Ongoing** - Moving-target tasks that track a **Last Pass** date instead of sitting in Stale or the agent queue.
- **Priority** - A 1 to 10 scale that helps you and your agents decide what comes next.
- **Effort** - Set by your agent (`XS` to `XL`) as a loose read on how straightforward a task is. Gives you a second axis next to Priority, and helps you decide when a cheaper model is enough.

Boards can be grouped by **Status**, **Type**, or a **Custom** column layout, with optional sub-groups inside each column. Drag cards to update them, switch to the dense **List** table for batch triage, or drop deferred work into **Parked** with a short note on why it waited and what should bring it back.

The base layer is opinionated, and everything above it is editable. **Global Defaults** sets the statuses, types, labels, templates (free-form or structured with fixed headings), and board defaults that projects inherit, while any project can add, hide, or override its own.

## Working With Coding Agents

A standalone command line, typed as `koma`, ships right beside the desktop app with both a `--json` CLI and a stdio MCP server (`Koma-CLI mcp`, with an optional `--no-destructive` safe mode). Both run on the same Rust core as the desktop app.

- **Repo-Native Storage and Branch Sync** - Each repo’s `.tasks/` folder stores `project.json` and one pretty-printed JSON file per task, mirrored by a local SQLite database for fast search and cross-project views. Switching Git branches or pulling updates never silently wipes tasks : Koma detects divergences and lets you resolve them per task or project-wide (including one-click **Sync Latest**).
- **Templates, Markdown, and Files** - Task descriptions and comments use a live-preview Markdown editor (with `@ID-###` task links, checklists, tables, callouts, and Mermaid diagrams) and let you paste screenshots or link files right into `.tasks/files/`. Comments keep agent notes separate from the original spec, tagged with the model name and reasoning effort.
- **Setup, `AGENTS.md`, and Bundled Skills** - Settings → **Setup** puts `koma` on your `PATH`, generates MCP client configs (Claude Code, Antigravity, Codex, Cursor, and generic clients), and keeps a managed Koma block inside each repo’s `AGENTS.md` without touching your own notes. It also installs three optional skills : `/koma-grill` to refine rough tasks until they’re `agent-ready`, `/koma-work` to work through the ready queue autonomously, and `/koma-cycle` to chain both. Agents can trigger a desktop notification when a work cycle wraps up.

## Checks, Concerns, Releases, and GitHub

- **Checks** - Repeatable manual checklists under `.tasks/checks/` for things an agent can’t verify on its own, split into required **Main** and optional **Sub** items. Agents can log their own runs as evidence, while a human **Passed** run clears Review gating.
- **Concerns** - Observations, risks, and open questions sit in their own **Concerns** tab instead of cluttering the board or the agent ready queue, with a trigger to act and one click to turn one into a task.
- **Changelog and Dev Ledger** - Curate user-facing release notes in `CHANGELOG.md` (with Patch, Minor, and Major rollups and a What’s New preview) from the **Changelog** tab. Alongside it, Koma maintains a read-only `.tasks/ledger.md` dev log of every completed task automatically.
- **GitHub Issues Sync** - Opt-in per project through the GitHub CLI (`gh`) already signed in on your PC, with no stored tokens. Pulls open issues into Triage and syncs published tasks both ways ; local tasks stay private until you publish them.

## Technical

### Install

Grab either build from the [latest release](https://github.com/Fuzen777/Koma/releases/latest) :

- **Installer (`Koma-*-setup.exe`)** - Installs Koma and `cli\Koma-CLI.exe` for your Windows account only (no admin rights), adds a Start menu shortcut, and updates itself from GitHub releases.
- **Portable (`Koma-*-portable.zip`)** - Extract anywhere and run `Koma.exe`. Ships with `cli\Koma-CLI.exe` and `.meta.json` to keep its database and app data in a local `data` folder beside the app, and updates itself from GitHub releases (even while an MCP client is running). Switch between local `data` and `%LocalAppData%` anytime in Settings → **About**.

The app isn’t code-signed, so Windows SmartScreen warns on first run : choose **More info**, then **Run anyway**.

### Requirements

Windows 11, 64-bit. Windows 10 should work, though I haven’t tested it.

### Building

Requires [Rust](https://rustup.rs/) (MSVC), [Node.js](https://nodejs.org/), and Visual Studio’s C++ build tools.

```powershell
cd koma
npm install
npm run tauri dev
```

`Scripts\Check.cmd` runs formatting, Clippy, Rust tests, TypeScript, ESLint, and Vitest ; `Scripts\Koma - Build-Portable.cmd` builds a portable copy with `Koma.exe` and `cli\Koma-CLI.exe`.

## Credits and License

Built with [Tauri](https://tauri.app/), [React](https://react.dev/), [SQLite](https://www.sqlite.org/), [CodeMirror](https://codemirror.net/), and [Lucide](https://lucide.dev/).

Koma is licensed under [MIT](LICENSE).
