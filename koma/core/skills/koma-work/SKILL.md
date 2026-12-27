---
name: koma-work
description: >-
  Use when the user wants an agent to autonomously pick up and implement
  agent-ready Koma tasks in a loop until the queue is empty or stopped.
  Triggers on /koma-work (optionally with a project, subproject, task IDs, or
  limit) and requests like "check Koma for agent-ready tasks", "work through
  the Koma queue", "drain the agent-ready backlog", "pick up ready tasks in
  Koma", "start working on ready tasks autonomously", or "keep working through
  Koma tasks until I tell you to stop". Do NOT use for refining or clarifying
  unready tasks (use koma-grill), chaining grill and work together (use
  koma-cycle), plain backlog listings or status checks, one-off implementation
  of a single task that still needs plan approval, or cutting releases (use
  release).
---

# Koma Work

Autonomously pick up and implement `agent-ready` Koma tasks one by one until the eligible queue is empty, a limit is reached, or the user tells you to stop.

Invoking this skill grants pre-authorized permission to plan internally and implement **only** tasks labeled `agent-ready` without pausing for per-task plan approval (overriding `AGENTS.md`'s default per-task approval gate strictly for vetted `agent-ready` tasks). Every other project rule stays mandatory: ground yourself in docs and code first, follow `DESIGN.md`, run tests and linting, update `FEATURES.md` when user-facing, bump the patch version, update Koma, commit, and push. Never implement tasks that lack `agent-ready`.

## Agent Compatibility

- **Koma tools**: Prefer Koma MCP (`koma_prime`, `koma_list_projects`, `koma_ready_tasks`, `koma_list_tasks`, `koma_get_task`, `koma_update_task`, `koma_create_task`, `koma_list_checks`, `koma_create_check`, `koma_update_check`, `koma_link_check`, `koma_record_check_run`, `koma_notify`). Fall back to the `koma` CLI (`koma prime`, `koma projects list --json`, `koma ready --json`, `koma list --json`, `koma show <ID> --json`, `koma update`, `koma comment`, `koma create`, `koma notify`) only when MCP is unavailable.
- **`AskUserQuestion`**: Use your harness's interactive option picker when asking a startup question; fall back to numbered plain-text questions when none exists.
- **`AGENTS.md` / `CLAUDE.md`**: Treat as interchangeable project instruction files.
- **Commits**: Follow the repository's commit convention (`AGENTS.md` / recent `git log`), defaulting to `[TYPE] - [Short Title] | [brief description]` (or `Routine Update` for doc/routine-only commits), with no co-author trailers, no `--no-verify`, no `--amend`, and no force-push.

## Step 0: Arguments & Startup Preflight

Optional arguments may name a project or prefix, a subproject, one or more task IDs, or a count cap (e.g., `/koma-work`, `/koma-work MyProject`, `/koma-work MyProject --limit 3`, `/koma-work KOMA-042 KOMA-045`).

1. Call `koma_prime` first to load valid status IDs/groups, labels, subprojects, `version_source`, and `agent_notes`.
2. Resolve target scope:
   - If explicit task IDs were passed, fetch them via `koma_get_task(ids: [...])`. If any lacks `"agent-ready"`, stop and ask whether the user wants to exclude it or run `/koma-grill` on it first.
   - Otherwise use the named project or `koma_prime`'s `active_project`. If `active_project` is `null` (for example, when invoked from a workspace root) and no project or task IDs were passed, call `koma_list_projects`, show non-archived projects with open counts, and ask which project to run before pulling tasks.
3. Read the project's core docs once upfront (`AGENTS.md` / `CLAUDE.md`, `DESIGN.md`, `FEATURES.md`, `.release.json` if present, and `koma_prime`'s `agent_notes`).
4. Check repository and board hygiene before starting Task #1:
   - Run `git status --porcelain` in the project directory. Record any pre-existing dirty files so you never blindly stage, overwrite, or revert unrelated work. If pre-existing uncommitted changes directly collide with the selected task, pause and ask the user.
   - Check `koma_list_tasks(group: "active")` for existing `In Progress` tasks. Do not hijack them (another session or agent may own them); mention them once in your opening note or final summary unless the user explicitly passed their ID.

## Step 1: Select the Next Task

Re-query Koma at the start of every iteration instead of freezing a static upfront queue, so newly unblocked or newly added `agent-ready` tasks enter automatically.

1. If `--limit N` (or `max N`) has been reached, go to Step 6.
2. Call `koma_ready_tasks` for the target project (returns unblocked `triage` and `pending` tasks, excluding `concern`) and filter to tasks whose `labels` include `"agent-ready"` (plus `subproject` or explicit task IDs if scoped).
3. If no eligible tasks remain, go to Step 6.
4. Pick the next task using this exact priority order:
   1. Tasks labeled `quick-win` first, ordered by `priority` descending.
   2. Remaining `agent-ready` tasks, ordered by `priority` descending.
   3. Tie-breakers (in order): unblocks other `agent-ready` tasks (`blocked_by` dependents) → smaller `effort` (`xs` → `s` → `m` → `l` → `xl`, unestimated last) → same `subproject` or code area as the just-finished task → `Pending` before `Triage` → board `order`.
5. Fetch full details with `koma_get_task(id: ...)` — read the full description, every chronological comment (especially `## Design Decisions` from `/koma-grill`), attached files (`files[].absolute_path`), `subproject`, resolved `@ID-###` mentions, and its linked manual checks (`checks[]`: `check_id`, `title`, `last_run`, `outstanding`). Don't list the project's checks for this.

## Step 2: Sanity Check & Claim

1. Inspect the relevant code before editing anything.
2. If the task is already implemented/obsolete or clearly missing a load-bearing decision upfront, jump straight to Step 4 without modifying files.
3. Otherwise claim it via `koma_update_task(id, status: "<active-status-id>")` (from `koma_prime`, typically `"current"`) so Koma reflects live work.

## Step 3: Implement, Decide Minor Calls, & Verify

1. **Judgement Call Rubric**:
   - **Decide autonomously and log**: Reversible implementation details, internal naming or helper organization, test structure, and minor edge cases that stay consistent with `DESIGN.md` and existing patterns. Note each call concisely under `Decided autonomously` in the closing comment.
   - **Load-bearing — stop and defer (Step 4)**: Unsettled or conflicting product/UX behavior where the task and comments do not settle intent; destructive or irreversible data, schema, or migration choices not explicitly approved; unapproved breaking changes or new external dependencies; security, auth, or permission-boundary ambiguities; or scope that turns out materially larger than the task's `effort` or contradicts `DESIGN.md` / another open task.
2. **Retry Circuit Breaker**: Cap fix attempts on the same root build, lint, or test failure at **2 focused diagnostic passes**. If it still fails — or hits an environment/tooling block you cannot resolve (such as a missing SDK or a pre-existing broken test suite) — defer via Step 4 rather than looping or shipping broken code.
3. **Verification**:
   - Run the project's tests, linter, and typecheck/build with hard timeout ceilings (per `AGENTS.md`) so stalled processes fail loudly.
   - Follow `AGENTS.md`'s check rule: never create a manual check for something you can verify yourself. If human, visual, hardware, or in-game verification is genuinely required (or a linked manual check already exists), create or update it using structured `sections` (`main` core items + optional `sub` edge cases, with optional subheaders and inline `expected`) via `koma_create_check` / `koma_update_check` / `koma_link_check` and record your automated evidence via `koma_record_check_run`. Before changing an existing check's `sections`, read that one check in full with `koma_list_checks(check: "<id>", include_details: true)` (CLI: `koma check list --check <id> --full --json`) and send back everything you keep: an edit replaces all of its sections.

## Step 4: Defer a Load-Bearing Blocker

When a task hits a load-bearing decision or unresolvable blocker, hand it back cleanly so the user (or `/koma-grill`) can unblock it and continue to the next ready task.

1. **Revert partial edits**: Capture any diagnostic findings first, then revert only the files you modified or created for this task (never touch pre-existing unrelated dirty files) so the next task starts from a clean working tree.
2. **Update Koma atomically** via `koma_update_task`:
   - `status`: return to the project's `pending`-group status ID (from `koma_prime`, typically `"pending"`). Do **not** move to Koma's `Parked` status (which hides deferred ideas off the board with `why_deferred` + `trigger`).
   - `remove_labels: ["agent-ready"]` — never pass `labels`, which overwrites the whole label list. Removing `agent-ready` keeps future `/koma-work` runs from retrying the same blocker and surfaces the task directly in `/koma-grill`.
   - `comment` (`comment_author_type: "agent"`, `comment_author`: your model name, not your harness name (e.g., `Claude`, `Gemini`), with the version only when your system prompt or environment states it, and `comment_reasoning_effort` when your environment states your effort level (in Claude Code, `echo $CLAUDE_EFFORT` in the Bash tool; never guessed)) using the Blocker Comment Template below. Never overwrite `description`.
3. Output a 2-line update naming the deferred task and blocker, then immediately loop to Step 1.

## Step 5: Complete, Bump, Update Koma, & Push

Complete each task end to end before pulling the next one so every completed item is a clean, recoverable checkpoint.

1. **Docs**: Update `FEATURES.md` if the task added or changed a user-facing feature (plus any project doc required by the repo's `AGENTS.md`). Never edit `CHANGELOG.md` or create/push `v*` tags (strictly reserved for the project's release workflow or `/release` skill).
2. **Patch Version Bump**: If the repo tracks app versions (check `.release.json` or `koma_prime`'s `version_source`), bump the patch version (`X.Y.Z` → `X.Y.(Z+1)`) across every configured version file and keep `package-lock.json` / `Cargo.lock` in sync. Skip if the repo has no version files.
3. **Update Koma atomically** via `koma_update_task`:
   - **Status**: Move to the `done`-group status ID (`"done"`) when you ran and passed all checks and no manual human check is required. Move to the `review`-group status ID (`"review"`) when a manual check waits on human verification or when the project's local `AGENTS.md` mandates `review`.
   - **`changelog_entry`**: Write one concise plain-English user-facing line in `**Label** - Definition` style for user-visible changes; leave empty (or set `include_in_changelog: false`) for chores, refactors, and internal work.
   - **`comment`** (`comment_author_type: "agent"`, `comment_author`: your model name, not your harness name (e.g., `Claude`, `Gemini`), with the version only when your system prompt or environment states it, and `comment_reasoning_effort` when your environment states your effort level (in Claude Code, `echo $CLAUDE_EFFORT` in the Bash tool; never guessed)) using the Completion Comment Template below. Never overwrite `description`.
4. **Unrelated discoveries**: Never silently widen scope for unrelated bugs or follow-ups; file a separate `Triage` task via `koma_create_task` without `agent-ready` (linking via `related` when helpful).
5. **Commit & Push**:
   - Stage only files touched for this task plus git-tracked `.tasks/` updates for tasks worked on (`agent-ready`, active, `review`, or `done`) — never stage unready backlog drafts (`Triage`/`Pending` without `agent-ready`), unrelated `.tasks/` files, or run `git add -A` when unrelated dirty files exist.
   - Run a secrets and redaction check across **all** staged files (code, docs, `.tasks/`, and attachments) before committing — never commit `.env`, `.env.*`, `credentials.*`, `*secret*`, `*token*`, `*.key`, `*.pem`, or personally identifying info (local user paths like `C:\Users\<name>\...`, emails, real names, private URLs); replace with repo-relative paths or placeholders, and if identifying info sits inside a `.tasks/` task or attachment, update it through Koma or leave that `.tasks/` file unstaged and notify the user rather than editing `.tasks/` by hand.
   - Commit with `[TYPE] - [Short Title] | [brief description]` (or `Routine Update` for doc/routine-only changes) and push to the remote if one is configured.
6. **Progress Ping & Continue**: Print a 2–3 line status line (`ID: Title — Done/Review, vX.Y.Z pushed; next: NEXT-ID`) and immediately continue to Step 1 without pausing for a reply.

## Graceful Stop & Steering

- **Normal stop request** (e.g., "stop", "wrap up", "stop after this one"): Finish the active task cleanly through Step 5 (verify, update Koma, bump, commit, and push), then go straight to Step 6.
- **Explicit immediate abort** (e.g., "stop immediately", "abort now"): Stop editing, revert only your partial edits for the active task, return the task to `Pending` **keeping** `agent-ready` intact, note the abort in a brief comment, and go to Step 6.
- **Mid-run steering**: Honor commands like `skip`, `jump to ID-###`, or `limit N` between tasks without restarting the session.

## Comment Templates

Completion comment:

```markdown
## Implementation Summary (YYYY-MM-DD)

> [!abstract] TL;DR
> One or two plain-English sentences summarizing what changed for the user — no file paths or code symbols.

- **What changed**: Short plain-English bullets describing the behavior or fix.
- **Decided autonomously**: Minor low-risk calls made (omit if none).

> [!note]- Technical Details
> - **Implementation**: Files, symbols, constants, or schema changes.
> - **Verification**: Commands/checks run and exact results (note any manual check waiting in Review).

> [!tip] **Now:** Verified locally — marked Done.
```

Use `> [!info] **Now:** Verified locally — waiting on <check> in Review.` when moving a task to `Review`.

Blocker comment:

```markdown
## Blocked — Needs Decision (YYYY-MM-DD)

> [!abstract] TL;DR
> One or two plain-English sentences naming the blocker — no file paths or code symbols.

- **Option A (Recommended)**: Plain-English choice and trade-off.
- **Option B**: Alternative choice and trade-off.

> [!note]- Technical Details
> - **Found**: Relevant code, test output, or constraint discovered.
> - **Workspace state**: Confirmed no partial edits left in working tree; returned to `Pending` and removed `agent-ready`.

> [!warning] **Now:** Returned to Pending (`agent-ready` removed) — waiting on decision.
```

## Step 6: Session Wrap-Up

When the eligible queue is empty, the limit is reached, or the user stops the run:

1. If the run processed at least 1 task (completed or deferred) or stopped because of a blocker or limit — **skipping** empty-queue startups and explicit `stop immediately` aborts — call `koma_notify` (or `koma notify` CLI fallback) with:
   - `project` (and `subproject` if scoped)
   - `kind: "work_complete"`
   - `done_count`, `review_count`, `deferred_count`, `remaining_count`
   - `stop_reason`: `"queue_empty"`, `"limit_reached"`, `"stopped"`, or `"blocked"`
   - `summary`: concise one-line wrap-up summary.
   Koma decides delivery (global toggle, per-project PC-local override, focus state, completion chime, taskbar flash, and missed-alert history); `/koma-cycle` inherits this automatically via `/koma-work`.
2. Present a concise numbered summary:

```markdown
## My Turn

- 1 - Completed: list each task (`Done` vs `Review`), version bumped, and notable autonomous minor calls.
- 2 - Deferred to `Pending` (`agent-ready` removed): list each blocked task and the one-line decision needed.
- 3 - Newly filed `Triage` tasks (omit if none).
- 4 - Remaining `agent-ready` queue: count and top items (or confirm queue is empty).

## Your Turn

- 5 - Review / verify any tasks in `Review` with open manual checks (omit if none).
- 6 - Resolve deferred blockers or run `/koma-grill` to re-ready them (omit if none).
```

## Guardrails

| Temptation | Reality |
| --- | --- |
| "I should pause and ask the user to approve my plan first." | Invoking `/koma-work` already authorizes implementing `agent-ready` tasks; plan internally and only defer on genuine load-bearing forks. |
| "This unready task looks obvious, I'll knock it out too." | Never touch tasks without `agent-ready`; unready items belong to `/koma-grill`. |
| "I'll guess this UX fork to keep momentum." | Guessing product intent causes rework; remove `agent-ready`, log the concrete options, and move to the next ready task. |
| "I'll leave partial edits around and fix them later." | Dirty trees contaminate tests and commits; always revert partial task edits before switching tasks. |
| "Tests failed, but I'll commit anyway and note it in Review." | Never commit broken builds or failing tests; cap retries at 2 and defer to `Pending` instead. |
| "I'll update `CHANGELOG.md` or tag a release while bumping patch." | Only the project's release workflow or `/release` skill edits `CHANGELOG.md` and tags `v*`; dev tasks only bump patch versions and set Koma `changelog_entry`. |
| "I'll edit `.tasks/` files directly to save a tool call." | Direct edits desync Koma's SQLite index; always mutate Koma through MCP or the `koma` CLI. |
