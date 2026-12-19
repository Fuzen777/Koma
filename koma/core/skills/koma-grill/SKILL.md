---
name: koma-grill
description: >-
  Use when the user wants to grill, refine, triage, or prepare Koma backlog
  tasks so they become agent-ready. Triggers on /koma-grill (optionally with a
  project, subproject, or task IDs) and requests like "grill me on Koma tasks",
  "make the pending tasks agent-ready", "prep the backlog for this project",
  "go through unready tasks in Koma", "refine our Koma tasks", "which tasks
  aren't agent-ready yet", or "clarify KOMA-123". Do NOT use for ad-hoc feature
  requests not tracked in Koma (use clarify), standalone plan or architecture
  interviews outside Koma (use grill-me), plain task listings, or implementing
  tasks that are already agent-ready.
---

# Koma Grill

Refine unready Koma backlog tasks (`Triage` and `Pending` without `agent-ready`) through grounded, bounded interviews until another agent can pick each task up cold and implement it without guessing. This skill only refines the backlog — never write or edit application code and never move tasks to `In Progress`.

## Agent Compatibility

- **Koma tools**: Prefer Koma MCP (`koma_prime`, `koma_list_projects`, `koma_list_tasks`, `koma_get_task`, `koma_update_task`, `koma_create_task`, `koma_find_duplicates`). Fall back to the `koma` CLI (`koma prime`, `koma projects list --json`, `koma list --json`, `koma show <ID> --json`, `koma update`, `koma comment`, `koma create`) only when MCP is unavailable.
- **`AskUserQuestion`**: Use your harness's interactive option picker; fall back to numbered plain-text questions when none exists.
- **`AGENTS.md` / `CLAUDE.md`**: Treat as interchangeable project instruction files.

## Arguments & Project Resolution

Optional arguments may name a project or prefix, a subproject, or one or more task IDs (e.g., `/koma-grill`, `/koma-grill Tsundoku`, `/koma-grill KOMA-042 KOMA-045`).

1. Call `koma_prime` first to load valid status IDs/groups, labels, subprojects, and `agent_notes`.
2. If specific task ID(s) were passed, fetch them via `koma_get_task(ids: [...])` and work directly on those. If any already carries `agent-ready`, confirm whether the user wants to re-grill it.
3. Otherwise use the named project or `koma_prime`'s `active_project`. If `active_project` is `null` (for example, when invoked from a parent workspace root) and no project or task ID was passed, call `koma_list_projects`, show non-archived projects with open counts, and ask which project to grill before fetching tasks.

## Step 1: Gather Non-Agent-Ready Candidates

1. Fetch open backlog tasks via `koma_list_tasks` for `group: "triage"` and `group: "pending"` with `include_descriptions: true` (and `subproject` if specified).
2. Exclude tasks whose `labels` already include `"agent-ready"` and exclude `type: "concern"`. Keep blocked tasks (`blocked_by` non-empty) in the list and note their blockers explicitly.
3. If no candidates remain, report that all open `Triage` and `Pending` tasks in the project are already `agent-ready` and stop.
4. Batch-fetch full details with `koma_get_task(ids: [...])` for every candidate that has `comment_count > 0`, `file_count > 0`, a `subproject`, or `@ID-###` mentions (or all candidates at once when there are 15 or fewer) so existing comments, attached files, blockers, and mentions are read before triaging.

## Step 2: Ground & Present the Triage Overview

1. Read the project's core docs (`AGENTS.md` / `CLAUDE.md`, `DESIGN.md`, `FEATURES.md`, plus `koma_prime`'s `agent_notes`) and skim relevant code areas when needed so your assessment is grounded in the codebase.
2. Present a concise, numbered triage overview ordered by priority descending, grouping candidates into:
   - **Already Clear** — bugs with obvious repro/location or already-specified tasks. State the proposed `effort` and any minor assumed defaults so the user can bulk-approve marking them `agent-ready` in one nod without unnecessary grilling.
   - **Needs Grilling** — ID, title, status (`Triage` or `Pending`), priority, type, `subproject` and `blocked_by` if any, plus the 1–2 headline ambiguities blocking readiness.
   - **Cluster / Split / Park Candidates** — tasks sharing design decisions that should be grilled together, oversized epics that may want splitting, suspected duplicates (use `koma_find_duplicates` if helpful), or premature ideas that may belong in `Parked`.
3. Ask the user (option picker or numbered reply) to confirm the order, bulk-approve any *Already Clear* tasks, skip tasks, or focus on specific IDs. Wait for confirmation before starting interviews.

## Step 3: Grill One Task (or Tight Cluster) at a Time

1. **Ground before asking**: Read the relevant source files/components (including the subproject folder when set), all attached files (`files[].absolute_path`), full comment history, and resolved `@ID-###` mentions/blockers. Build on any prior partial `## Design Decisions` comment instead of re-asking settled choices.
2. **Bucket every uncertainty**:
   - **Answered by code, docs, or prior comments** — do not ask; summarize under `Current state`.
   - **Obvious, low-risk default** — do not ask permission; state alongside your questions as `Unless you say otherwise, I'll assume: ...` (overridable in the same reply).
   - **Genuine user call** (product/UX intent, scope boundaries, non-obvious trade-offs, data/workflow impact, splitting vs keeping single, parking vs keeping open) — turn into a question.
3. **Ask grounded, bounded questions**:
   - Name the existing code pattern or constraint and state the concrete consequence of each branch.
   - Use `AskUserQuestion` (or your interactive option picker) for either/or and multi-option calls, putting your recommended option first prefixed with `(Recommended)` and a brief trade-off.
   - Use numbered free-form questions (`1`, `2`, `2-1`...) for open design, always stating your own recommendation so the user can accept all defaults in one breath.
   - Batch related questions for the current task (or cluster) together; do not dribble one question per turn.
4. **Convergence bound**: Run 1 round, plus at most 1 focused follow-up round if answers genuinely surfaced a new fork. If it still does not converge (or the user wants to defer/revisit), stop asking, record a partial decisions comment without adding `agent-ready`, and move on.

## Step 4: Save Each Task to Koma

1. **Agent-Ready Gate**: Add `"agent-ready"` ONLY when another agent could read the task and its comments cold, write an implementation plan, and build it without guessing product/UX intent or scope. If material decisions remain open or the user leaves the task unsplit/unsettled, save a partial decisions comment and explicitly withhold `"agent-ready"`.
2. Write all changes for a task in one atomic `koma_update_task` call (or `koma update` + `koma comment` CLI fallback):
   - **Comment**: Pass `comment` with `comment_author_type: "agent"` and `comment_author` set to your agent name (e.g., `Claude`, `Codex`, `Gemini`). **Never overwrite `description`.**
   - **Title**: Update `title` when the original on-the-fly title is vague, shorthand, placeholder-like, or drifted from what the grill session settled on. Write a concise, informative **Title Case** title reflecting the settled scope; leave already-clear titles untouched to avoid churn, and note any rename (`old` → `new`) in your save summary.
   - **Labels**: Use `add_labels: ["agent-ready"]` (and `remove_labels` if needed) — never pass `labels`, which replaces the entire label list. Add `quick-win` (when `xs`/`s` and self-contained) or `breaking-change` when appropriate.
   - **Status promotion**: If the task is in the `triage` status group and passes the Agent-Ready Gate, set `status` to the project's `pending`-group status ID (from `koma_prime`, typically `"pending"`). Leave `Pending` tasks in `Pending`.
   - **Effort**: Set `effort` (`xs` | `s` | `m` | `l` | `xl`) and explain the sizing briefly in the comment.
   - **Links, splits, and parking**: Update `related` or `blocked_by` when dependencies surface. Only create split follow-up tasks (`koma_create_task`) or park a task (`status: "parked"`, `add_labels: ["later"|"maybe"|"conditional"]`, `why_deferred`, `trigger`) after explicit user approval.
3. Report in 1–2 lines what was saved (including any title rename), then move directly to the next queued task until done or the user stops.

## Comment Template

Standard ready comment:

```markdown
## Design Decisions (YYYY-MM-DD)

1. **Topic**: Confirmed choice and key behavior/edge case.
2. **Topic**: ...

**Current state**: Relevant files, symbols, or patterns observed in the codebase.

**Assumed, not discussed**: Low-risk defaults taken unless overridden.

**Effort (`xs`|`s`|`m`|`l`|`xl`)**: One-line sizing rationale.
```

- **Partial / unready**: Title `## Design Decisions (YYYY-MM-DD — Partial)`, record what was decided, list what remains open, and note explicitly that `agent-ready` was intentionally withheld.
- **Already Clear (approved without grilling)**: Omit the numbered decisions list and record a brief note with `Current state`, any `Assumed, not discussed` defaults, and `Effort`.

## Step 5: Session Wrap-Up

When the queue finishes or the user stops early, summarize in numbered bullets:

1. Tasks marked `agent-ready` (with `effort`, any `Triage` → `Pending` moves, and any title renames).
2. Tasks updated as partial/unready.
3. Tasks split or parked.
4. Skipped or remaining candidates.

## Guardrails

- **Never write code or move tasks to `In Progress`**: This skill prepares the backlog; implementation is a separate, explicitly-authorized step.
- **Never overwrite `description` or edit `.tasks/` files by hand**: Descriptions are the user's original record, and manual edits desync Koma's SQLite index. (Tightening a vague `title` via `koma_update_task` is allowed and encouraged when the grill clarifies what the task is about.)
- **Never ask what code, docs, attached files, or comments already answer**: Grounding keeps interviews short and prevents question fatigue.
- **Never add `agent-ready` while product/UX forks remain open**: Premature readiness forces the implementing agent to guess.
- **Stop after at most two question rounds per task**: Spiraling questions rarely converge; save partial decisions without `agent-ready` or offer to park/spike instead.
