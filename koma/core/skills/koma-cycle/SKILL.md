---
name: koma-cycle
description: >-
  Use when the user wants to run the full Koma backlog cycle: refine unready
  tasks interactively first (koma-grill), then implement the resulting
  agent-ready queue autonomously (koma-work). Triggers on /koma-cycle
  (optionally with a project, subproject, task IDs, --limit N, or --auto) and
  requests like "grill and work through Koma tasks", "refine and implement
  KOMA-123", "run a full Koma cycle", or "prep the backlog then implement it".
  Do NOT use for refining tasks only without implementing (use koma-grill),
  implementing already-ready tasks without grilling (use koma-work), plain
  backlog listings, or cutting releases (use release).
---

# Koma Cycle

Orchestrate a two-phase Koma cycle in one session:

1. **Phase 1 — Grill (`koma-grill`)**: Refine unready tasks in scope until they are `agent-ready` (or left partial / parked).
2. **Transition Gate**: Confirm the ready queue once before autonomous implementation starts (bypassed only when `--auto` or a single explicit task ID is passed).
3. **Phase 2 — Work (`koma-work`)**: Implement eligible `agent-ready` tasks autonomously one by one.

This skill composes `koma-grill` and `koma-work` instead of duplicating their rules. When `koma-cycle` is loaded directly, read the sibling `koma-grill/SKILL.md` and `koma-work/SKILL.md` files (in the same skills directory) before running each phase so every guardrail and comment template stays exact.

## Agent Compatibility

- **Koma tools**: Prefer Koma MCP (`koma_prime`, `koma_list_projects`, `koma_ready_tasks`, `koma_list_tasks`, `koma_get_task`, `koma_update_task`, `koma_create_task`, `koma_find_duplicates`, `koma_list_checks`, `koma_create_check`, `koma_link_check`, `koma_record_check_run`). Fall back to the `koma` CLI only when MCP is unavailable.
- **`AskUserQuestion`**: Use your harness's interactive option picker for interviews and the transition confirmation; fall back to numbered plain-text prompts when none exists.
- **`AGENTS.md` / `CLAUDE.md`**: Treat as interchangeable project instruction files.

## Step 0: Arguments & Scope Resolution

Optional arguments may name a project or prefix, a subproject, one or more explicit task IDs, `--limit N` (forwarded to Phase 2), and `--auto` (skips the Phase 1 → Phase 2 confirmation pause).

1. Call `koma_prime` once upfront to load valid status IDs/groups, labels, subprojects, `version_source`, `template_headings`, and `agent_notes`.
2. Resolve the target scope:
   - Explicit task ID(s) take priority. Remember whether **exactly one** explicit task ID was passed (eligible for skipping the transition pause).
   - Otherwise use the named project or `koma_prime`'s `active_project`. If `active_project` is `null` and no project or task IDs were passed, call `koma_list_projects`, show non-archived projects with open counts, and ask once which project to run.

## Phase 1: Grill (Refine Unready Backlog Tasks)

Follow `koma-grill` strictly over the resolved scope:

- Grill all unready `Triage` and `Pending` tasks (or any passed explicit task IDs that lack `agent-ready`).
- Preserve all `koma-grill` guardrails during Phase 1: **never** edit application code, run git commands, overwrite task descriptions, or move tasks to `In Progress`.
- If every task in scope is already `agent-ready`, note that briefly and go straight to the Transition Gate.
- If the user stops Phase 1 early, ask whether to stop the whole cycle or proceed to the Transition Gate with already-ready tasks.

## Transition Gate (Single "Go" Confirmation)

Re-query `koma_ready_tasks` for the resolved scope and filter to tasks labeled `agent-ready` (matching any subproject or explicit task IDs passed in Step 0).

1. If **0** eligible tasks remain, present the Phase 1 summary and stop cleanly without entering Phase 2.
2. If **`--auto`** was passed **OR** a **single explicit task ID** was passed and is eligible, announce Phase 2 in one line and start immediately without pausing.
3. Otherwise, show a concise numbered summary of the ready queue (task IDs, titles, `effort`, priority order, and `--limit N` cap if set) and pause for **one confirmation** using `AskUserQuestion`:
   - `(Recommended) Go — start implementing these tasks autonomously`
   - `Adjust scope or limit first`
   - `Stop here and keep them ready for later`

## Phase 2: Work (Autonomous Implementation)

Once cleared by the Transition Gate, follow `koma-work` strictly over the resolved scope:

- Forward the resolved project, subproject, explicit task IDs, and `--limit N` (if provided).
- Never implement tasks left partial, parked, or skipped during Phase 1 (they lack `agent-ready`).
- Complete each task cleanly through verification, docs, patch version bump, Koma update, commit, and push before pulling the next one.

## Final Wrap-Up

When Phase 2 finishes (or if stopped at Phase 1 / Transition Gate), present one unified numbered summary:

```markdown
## My Turn

### Phase 1 — Grill
- 1 - Refined and marked `agent-ready` (with `effort` and any renames).
- 2 - Left partial, parked, or skipped (omit if none).

### Phase 2 — Work
- 3 - Completed (`Done` vs `Review`), versions bumped, and notable autonomous minor calls (omit if skipped).
- 4 - Deferred to `Pending` (`agent-ready` removed) and blockers (omit if none).
- 5 - Newly filed `Triage` tasks (omit if none).
- 6 - Remaining `agent-ready` queue (count or empty).

## Your Turn

- 7 - Review / verify any tasks in `Review` with open manual checks (omit if none).
- 8 - Resolve deferred blockers or unready items when ready (omit if none).
```

## Guardrails

| Temptation | Reality |
| --- | --- |
| "Let me start coding right after grilling the first task." | Finish Phase 1 for the entire scope first, then pass through the Transition Gate before Phase 2 starts. |
| "Let me skip the Transition Gate on a multi-task backlog run." | Only `--auto` or a single explicit task ID skips the single "Go" confirmation. |
| "A task stayed partial in Phase 1, I'll implement it anyway in Phase 2." | Phase 2 only touches unblocked tasks labeled `agent-ready`. |
| "Let me duplicate `koma-grill` and `koma-work` steps here." | Delegate to the sibling `SKILL.md` files so the suite stays single-source and never drifts. |
