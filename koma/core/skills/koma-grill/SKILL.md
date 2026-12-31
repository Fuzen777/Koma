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
  tasks that are already agent-ready (use koma-work).
---

# Koma Grill

Refine unready Koma backlog tasks (`Triage` and `Pending` without `agent-ready`) through grounded, bounded interviews until another agent can pick each task up cold and implement it without guessing. This skill only refines the backlog — never write or edit application code and never move tasks to `In Progress`.

## Agent Compatibility

- **Koma tools**: Prefer Koma MCP (`koma_prime`, `koma_list_projects`, `koma_list_tasks`, `koma_get_task`, `koma_update_task`, `koma_create_task`, `koma_find_duplicates`). Fall back to the `koma` CLI (`koma prime`, `koma projects list --json`, `koma list --json`, `koma show <ID> --json`, `koma update`, `koma comment`, `koma create`) only when MCP is unavailable.
- **`AskUserQuestion`**: Use your harness's interactive option picker; fall back to numbered plain-text questions when none exists.
- **`AGENTS.md` / `CLAUDE.md`**: Treat as interchangeable project instruction files.

## Arguments & Project Resolution

Optional arguments may name a project or prefix, a subproject, or one or more task IDs (e.g., `/koma-grill`, `/koma-grill Tsundoku`, `/koma-grill KOMA-042 KOMA-045`).

1. Call `koma_prime` first to load valid status IDs/groups, labels, subprojects, structured `template_headings`, and `agent_notes`.
2. If specific task ID(s) were passed, fetch them via `koma_get_task(ids: [...])` and work directly on those (keeping the passed order unless tasks share design decisions and belong in a tight cluster). If any already carries `agent-ready`, confirm whether the user wants to re-grill it.
3. Otherwise use the named project or `koma_prime`'s `active_project`. If `active_project` is `null` (for example, when invoked from a parent workspace root) and no project or task ID was passed, call `koma_list_projects`, show non-archived projects with open counts, and ask which project to grill before fetching tasks.

## Step 1: Gather Non-Agent-Ready Candidates

1. Fetch open backlog tasks via `koma_list_tasks` for `group: "triage"` and `group: "pending"` (and `subproject` if specified), without `include_descriptions`: step 4 brings the descriptions.
2. Exclude tasks whose `labels` already include `"agent-ready"` and exclude `type: "concern"`. Keep blocked tasks (`blocked_by` non-empty) in the list and note their blockers explicitly.
3. If no candidates remain, report that all open `Triage` and `Pending` tasks in the project are already `agent-ready` and stop.
4. Batch-fetch details with `koma_get_task(ids: [...])` for every candidate so descriptions, existing comments, attached files, blockers, and mentions are read before triaging. Finished tasks among mentions and blockers come with older comments shortened; pass `full: true` (CLI: `koma show <ID> --json --full`) when you need them whole.

## Step 2: Ground & Order the Queue

1. Read the project's core docs (`AGENTS.md` / `CLAUDE.md`, `DESIGN.md`, `FEATURES.md`, plus `koma_prime`'s `agent_notes`) and skim relevant code areas when needed so your assessment is grounded in the codebase.
2. Silently classify candidates — **do not** print an upfront triage overview or pause to confirm the queue order:
   - **Already Clear** — bugs with obvious repro/location or already-specified tasks with no open product/UX forks. Prepare a proposed `effort` and any minor assumed defaults for each.
   - **Needs Grilling** — tasks with open product/UX, scope, split, or trade-off decisions.
   - **Duplicates / Park Candidates** — suspected duplicates (use `koma_find_duplicates` when helpful) or premature ideas that may belong in `Parked`.
3. Order the grilling queue yourself:
   - Priority descending.
   - Blockers ahead of the tasks they block (when both are in the queue).
   - Pull tasks sharing design decisions into a tight cluster when the highest-priority member comes up.
   - Group same-priority items by `subproject` / code area to minimize context switches (tie-breaking by `Triage` before `Pending`, then board `order`).
   - Push externally blocked tasks, suspected duplicates, and park candidates to the end of the queue (obvious duplicate/park recommendations at the tail may be batched together to save turns).
4. Start Turn 1 immediately with no confirmation pause:
   - **Tasks need grilling**: Open Step 3 directly for the first queued task (or tight cluster) under a one-line progress header (e.g., `1 of N — ID: Title`, or `1–2 of N — ID-1 + ID-2` for a cluster).
   - **Piggyback *Already Clear* tasks on Turn 1**: When *Already Clear* candidates exist alongside tasks needing grilling, include a concise default-accept block in Turn 1 (ID, title, proposed `effort`, and any minor assumed defaults) stating: *"Unless you object, I'll mark these `agent-ready` when I save this task."* Do not write them to Koma before the user's first reply; on that reply, save uncontested ones alongside Task #1 and move any contested one into the grilling queue.
   - **Only *Already Clear* candidates**: If zero tasks need grilling, show that concise *Already Clear* list and ask for a single nod before marking them `agent-ready`.

## Step 3: Grill One Task (or Tight Cluster) at a Time

Open each turn with a one-line progress header (`X of N — ID: Title`, noting `subproject` or `blocked_by` when present) and respect mid-session steering at any point (e.g., `skip`, `jump to ID-###`, `show remaining queue`, `stop`) without asking permission to advance.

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
   - **Comment**: Pass `comment` with `comment_author_type: "agent"` and `comment_author` set to your model name, not your harness name (e.g., `Claude`, `Gemini`), with the version only when your system prompt or environment states it, and `comment_reasoning_effort` when your environment states your effort level (in Claude Code, `echo $CLAUDE_EFFORT` in the Bash tool; never guessed). **Never overwrite `description`.**
   - **Title**: Update `title` when the original on-the-fly title is vague, shorthand, placeholder-like, or drifted from what the grill session settled on. Write a concise, informative **Title Case** title reflecting the settled scope; leave already-clear titles untouched to avoid churn, and note any rename (`old` → `new`) in your save summary.
   - **Labels**: Use `add_labels: ["agent-ready"]` (and `remove_labels` if needed) — never pass `labels`, which replaces the entire label list. Add `quick-win` (when `xs`/`s` and self-contained) or `breaking-change` when appropriate.
   - **Status promotion**: If the task is in the `triage` status group and passes the Agent-Ready Gate, set `status` to the project's `pending`-group status ID (from `koma_prime`, typically `"pending"`). Leave `Pending` tasks in `Pending`.
   - **Effort**: Set `effort` (`xs` | `s` | `m` | `l` | `xl`) and explain the sizing briefly in the comment.
   - **Links, splits, and parking**: Update `related` or `blocked_by` when dependencies surface. Only create split follow-up tasks (`koma_create_task`) or park a task (`status: "parked"`, `add_labels: ["later"|"maybe"|"conditional"]`, `why_deferred`, `trigger`) after explicit user approval. When creating split follow-up tasks via `koma_create_task`, use the expected Markdown headings for that task type from `koma_prime`'s `template_headings` (or `koma_list_templates`), since any other headings are shown under `## Notes`.
3. On the first save, also apply any uncontested *Already Clear* tasks piggybacked onto Turn 1 (using the *Already Clear* comment template) and move any contested one into the grilling queue. Report in 1–2 lines what was saved (including any title rename and *Already Clear* saves), then move directly to the next queued task until done or the user stops.

## Comment Template

Standard ready comment:

```markdown
## Design Decisions (YYYY-MM-DD)

> [!abstract] TL;DR
> One or two plain-English sentences summarizing the settled plan — no file paths or code symbols.

1. **Topic**: Confirmed choice and key behavior/edge case in plain English.
2. **Topic**: ...

> [!note]- Technical Details
> - **Current state**: Relevant files, symbols, or patterns observed in the codebase.
> - **Assumed, not discussed**: Low-risk defaults taken unless overridden.
> - **Effort (`xs`|`s`|`m`|`l`|`xl`)**: One-line sizing rationale.

> [!tip] **Now:** Agent-ready (`effort: s`) — ready for autonomous implementation.
```

- **Partial / unready**: Title `## Design Decisions (YYYY-MM-DD — Partial)`, keep the same TL;DR + collapsed `Technical Details` layout, list what remains open, explicitly note that `agent-ready` was intentionally withheld, and end with `> [!warning] **Now:** Left unready in Pending (agent-ready withheld) — waiting on <open decision>.`
- **Already Clear (accepted without grilling)**: Omit the numbered decisions list, include a brief `> [!abstract] TL;DR`, tuck `Current state`, any `Assumed, not discussed` defaults, and `Effort` inside `> [!note]- Technical Details`, and end with `> [!tip] **Now:** Agent-ready (`effort: xs`) — accepted without grilling.`

## Step 5: Session Wrap-Up

When the queue finishes or the user stops early, summarize in numbered bullets:

1. Tasks marked `agent-ready` (with `effort`, any `Triage` → `Pending` moves, and any title renames).
2. Tasks updated as partial/unready.
3. Tasks split or parked.
4. Skipped or remaining candidates.

## Guardrails

- **Never write code or move tasks to `In Progress`**: This skill prepares the backlog; implementation is a separate, explicitly-authorized step.
- **Never overwrite `description` or bypass Koma's tools**: Descriptions are the user's original record, and Koma's SQLite database is the sole source of truth. (Tightening a vague `title` via `koma_update_task` is allowed and encouraged when the grill clarifies what the task is about.)
- **Never ask what code, docs, attached files, or comments already answer**: Grounding keeps interviews short and prevents question fatigue.
- **Never add `agent-ready` while product/UX forks remain open**: Premature readiness forces the implementing agent to guess.
- **Stop after at most two question rounds per task**: Spiraling questions rarely converge; save partial decisions without `agent-ready` or offer to park/spike instead.
- **Never pause for an upfront queue-order confirmation or mutate Koma before the first user reply**: Pick the queue order yourself, start Turn 1 directly with Task #1's questions (or the single *Already Clear* check when nothing needs grilling), and wait for the user's first reply before saving piggybacked *Already Clear* tasks.
