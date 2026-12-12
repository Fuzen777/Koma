import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react"
import {
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Import,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { createCheck, deleteCheck, formatApiError, importTestingMd } from "../api"
import type { CheckSummary } from "../bindings/CheckSummary"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  buildTaskIndex,
  filterAndGroupChecks,
  hasActiveChecksFilter,
  loadChecksFilter,
  saveChecksFilter,
  type CheckStatusBucket,
  type CheckStatusFilter,
  type CheckTasksBucket,
  type CheckTasksFilter,
  type ChecksFilterState,
  type ChecksGroup,
  type ChecksGroupBy,
} from "../checksFilter"
import { otherOutstandingChecksFromSummaries } from "../checkRunActions"
import { AutoGrowTextarea } from "../components/AutoGrowTextarea"
import { CheckResultBadge, CheckRunForm } from "../components/CheckRunForm"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { MarkdownBody } from "../components/MarkdownBody"
import { SegmentedControl } from "../components/SegmentedControl"
import { TaskId, TaskReference } from "../components/TaskReference"
import { useCheckMutation, useChecks } from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"

const fieldClass =
  "rounded-lg border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-muted"

const selectClass =
  "h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"

const STATUS_GROUP_META: Record<CheckStatusBucket, { label: string; pillClass: string }> = {
  failed: {
    label: strings.checks.failed,
    pillClass: "border-danger-border bg-danger-soft text-danger",
  },
  partial: {
    label: strings.checks.partial,
    pillClass: "border-warning-border bg-warning-soft text-warning",
  },
  none: {
    label: strings.checks.neverRun,
    pillClass: "border-line bg-input text-fg-muted",
  },
  passed: {
    label: strings.checks.passed,
    pillClass: "border-success-border bg-success-soft text-success",
  },
}

const TASKS_GROUP_META: Record<CheckTasksBucket, { label: string; pillClass: string }> = {
  needs_review: {
    label: strings.checks.needsReviewTasks,
    pillClass: "border-warning-border bg-warning-soft text-warning",
  },
  active: {
    label: strings.checks.activeTasks,
    pillClass: "border-group-active-border bg-group-active-soft text-group-active",
  },
  done: {
    label: strings.checks.doneTasks,
    pillClass: "border-success-border bg-success-soft text-success",
  },
  unlinked: {
    label: strings.checks.unlinkedTasks,
    pillClass: "border-line bg-input text-fg-muted",
  },
}

function groupPresentation(group: ChecksGroup): { label: string; pillClass: string } {
  if (group.kind === "status") {
    return STATUS_GROUP_META[group.key]
  }
  if (group.kind === "tasks") {
    return TASKS_GROUP_META[group.key]
  }
  return { label: strings.checks.allChecksHeading, pillClass: "" }
}

/** A project's manual checks library: filters, groups, last result, Run, and run history. */
export function ChecksView({
  project,
  tasks,
  searchFocusTrigger = 0,
  onSelectTask,
}: {
  project: ProjectSummary
  tasks: TaskRecord[]
  searchFocusTrigger?: number
  onSelectTask: (record: TaskRecord) => void
}) {
  const { data: checks = [] } = useChecks(project.uid)
  const mutation = useCheckMutation()
  const { pushToast } = useToast()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [running, setRunning] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [title, setTitle] = useState("")
  const [steps, setSteps] = useState("")
  const [expected, setExpected] = useState("")
  const [filters, setFiltersState] = useState<ChecksFilterState>(() =>
    loadChecksFilter(project.uid),
  )
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const updateFilters = (patch: Partial<ChecksFilterState>) => {
    setFiltersState((prev) => {
      const next = { ...prev, ...patch }
      saveChecksFilter(project.uid, next)
      return next
    })
  }

  const clearFilters = () => updateFilters({ search: "", status: "all", tasks: "all" })

  const toggleGroupCollapsed = (groupKey: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupKey)) {
        next.delete(groupKey)
      } else {
        next.add(groupKey)
      }
      return next
    })
  }

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    try {
      await mutation.mutateAsync({
        run: () => createCheck(project.uid, { title, steps, expected }),
      })
      setTitle("")
      setSteps("")
      setExpected("")
      setComposing(false)
    } catch (error) {
      fail(error)
    }
  }

  const importFile = async () => {
    try {
      const result = await importTestingMd(project.uid)
      await mutation.mutateAsync({ run: async () => result })
      pushToast({
        tone: "success",
        title: strings.checks.importedTitle,
        message: `${result.created.length} ${strings.checks.importedBody}`,
      })
    } catch (error) {
      fail(error)
    }
  }

  const taskIndex = useMemo(() => buildTaskIndex(tasks), [tasks])
  const taskRecord = (id: string) => taskIndex.get(id.toLowerCase())
  const taskButton = (id: string) => {
    const record = taskRecord(id)
    return (
      <TaskReference
        key={id}
        as="button"
        type="button"
        taskId={id}
        projectUid={project.uid}
        record={record}
        onClick={() => record && onSelectTask(record)}
        className="shrink-0 font-mono whitespace-nowrap text-fg-secondary hover:underline"
      >
        <TaskId id={id} />
      </TaskReference>
    )
  }
  const runForm = (summary: CheckSummary) => (
    <CheckRunForm
      projectUid={project.uid}
      checkId={summary.check.id}
      checkTitle={summary.check.title}
      gatedTaskIds={summary.outstanding_for}
      otherOutstanding={otherOutstandingChecksFromSummaries(
        summary.check.id,
        summary.outstanding_for,
        checks,
        (id) => taskRecord(id)?.task.id ?? id,
      )}
      onDone={() => setRunning(null)}
    />
  )

  const outstanding = (summary: CheckSummary) => summary.outstanding_for.length > 0
  const waiting = useMemo(() => checks.filter(outstanding), [checks])
  const groups = useMemo(
    () => filterAndGroupChecks(checks, tasks, filters),
    [checks, tasks, filters],
  )
  const filteredCount = groups.reduce((sum, group) => sum + group.items.length, 0)
  const filteredActive = hasActiveChecksFilter(filters)

  const renderCheckListCard = (items: ReadonlyArray<CheckSummary>) => (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
      {items.map((summary) => {
        const { check } = summary
        return (
          <CheckRow
            key={check.id}
            summary={summary}
            expanded={expanded === check.id}
            running={running === check.id}
            onToggleExpand={() => setExpanded(expanded === check.id ? null : check.id)}
            onToggleRun={() => setRunning(running === check.id ? null : check.id)}
            onDelete={() =>
              void mutation
                .mutateAsync({ run: () => deleteCheck(project.uid, check.id) })
                .catch(fail)
            }
            taskButton={taskButton}
            runForm={runForm(summary)}
          />
        )
      })}
    </ul>
  )

  return (
    <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {checks.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={filters.search}
                onChange={(event) => updateFilters({ search: event.target.value })}
                aria-label={strings.checks.searchPlaceholder}
                placeholder={strings.checks.searchPlaceholder}
                className="h-8 w-48 rounded-lg border border-line bg-input pr-2.5 pl-8 text-xs text-fg placeholder:text-fg-muted"
              />
            </div>

            <select
              aria-label={strings.checks.statusFilterLabel}
              value={filters.status}
              onChange={(event) =>
                updateFilters({ status: event.target.value as CheckStatusFilter })
              }
              className={selectClass}
            >
              <option value="all">{strings.checks.allStatuses}</option>
              <option value="not_passed">{strings.checks.notPassed}</option>
              <option value="failed">{strings.checks.failed}</option>
              <option value="partial">{strings.checks.partial}</option>
              <option value="none">{strings.checks.neverRun}</option>
              <option value="passed">{strings.checks.passed}</option>
            </select>

            <select
              aria-label={strings.checks.tasksFilterLabel}
              value={filters.tasks}
              onChange={(event) =>
                updateFilters({ tasks: event.target.value as CheckTasksFilter })
              }
              className={selectClass}
            >
              <option value="all">{strings.checks.allTasks}</option>
              <option value="needs_review">{strings.checks.needsReviewTasks}</option>
              <option value="active">{strings.checks.activeTasks}</option>
              <option value="done">{strings.checks.doneTasks}</option>
              <option value="unlinked">{strings.checks.unlinkedTasks}</option>
            </select>

            <SegmentedControl<ChecksGroupBy>
              label={strings.checks.groupByLabel}
              hideLabel
              options={[
                { value: "none", label: strings.checks.groupByNone },
                { value: "status", label: strings.checks.groupByStatus },
                { value: "tasks", label: strings.checks.groupByTasks },
              ]}
              value={filters.groupBy}
              onChange={(groupBy) => updateFilters({ groupBy })}
            />

            {filteredActive ? (
              <>
                <ExpandingIconButton
                  actionId="clearFilters"
                  label={strings.actions.clearFilters}
                  tone="ghost"
                  onClick={clearFilters}
                />
                <span className="tabular-nums text-xs text-fg-muted">
                  {filteredCount} {strings.checks.showingOf} {checks.length}
                </span>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void importFile()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <Import className="size-3.5" aria-hidden="true" />
            <span>{strings.checks.importTesting}</span>
          </button>
          <button
            type="button"
            onClick={() => setComposing(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{strings.checks.newCheck}</span>
          </button>
        </div>
      </div>

      {composing ? (
        <form
          onSubmit={(event) => void submit(event)}
          className="flex max-w-2xl flex-col gap-2 rounded-xl border border-line bg-card p-4"
        >
          <input
            type="text"
            autoFocus
            required
            aria-label={strings.checks.titleLabel}
            placeholder={strings.checks.titlePlaceholder}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className={`h-8 ${fieldClass}`}
          />
          <AutoGrowTextarea
            rows={3}
            aria-label={strings.checks.stepsLabel}
            placeholder={strings.checks.stepsLabel}
            value={steps}
            onChange={(event) => setSteps(event.target.value)}
            className={`resize-y ${fieldClass}`}
          />
          <AutoGrowTextarea
            rows={2}
            aria-label={strings.checks.expectedLabel}
            placeholder={strings.checks.expectedLabel}
            value={expected}
            onChange={(event) => setExpected(event.target.value)}
            className={`resize-y ${fieldClass}`}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposing(false)}
              className="h-8 rounded-lg px-3 text-sm font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              {strings.actions.cancel}
            </button>
            <button
              type="submit"
              disabled={!title.trim()}
              className="h-8 rounded-lg bg-accent-fill px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
            >
              {strings.checks.createCheck}
            </button>
          </div>
        </form>
      ) : null}

      {checks.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <FlaskConical className="size-8 text-fg-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-fg">{strings.checks.emptyTitle}</h2>
          <p className="text-xs text-fg-secondary">{strings.checks.emptyBody}</p>
        </div>
      ) : (
        <>
          {!filteredActive && waiting.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FlaskConical className="size-4 text-warning" aria-hidden="true" />
                {strings.checks.waitingHeading}
                <span className="tabular-nums rounded-full border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] leading-none font-medium text-warning">
                  {waiting.length}
                </span>
              </h2>
              <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(22rem,1fr))]">
                {waiting.map((summary) => (
                  <WaitingCheckCard
                    key={summary.check.id}
                    summary={summary}
                    taskRecord={taskRecord}
                    taskButton={taskButton}
                    running={running === `waiting:${summary.check.id}`}
                    onToggleRun={() =>
                      setRunning(
                        running === `waiting:${summary.check.id}` ? null : `waiting:${summary.check.id}`,
                      )
                    }
                    runForm={runForm(summary)}
                  />
                ))}
              </ul>
            </section>
          ) : null}

          {filteredCount === 0 ? (
            <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
              <FlaskConical className="size-8 text-fg-muted" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-fg">{strings.checks.noMatchesTitle}</h2>
              <p className="text-xs text-fg-secondary">{strings.checks.noMatchesBody}</p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                <X className="size-3.5" aria-hidden="true" />
                <span>{strings.actions.clearFilters}</span>
              </button>
            </div>
          ) : filters.groupBy === "none" ? (
            <section className="flex flex-col gap-2">
              {!filteredActive && waiting.length > 0 ? (
                <h2 className="text-sm font-semibold text-fg">{strings.checks.allChecksHeading}</h2>
              ) : null}
              {renderCheckListCard(groups[0].items)}
            </section>
          ) : (
            <div className="flex flex-col gap-4">
              {groups.map((group) => {
                const groupKey = `${group.kind}:${group.key}`
                const collapsed = collapsedGroups.has(groupKey)
                const { label, pillClass } = groupPresentation(group)
                return (
                  <section key={groupKey} className="flex flex-col gap-2">
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() => toggleGroupCollapsed(groupKey)}
                      className="flex w-fit items-center gap-2 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-input"
                    >
                      {collapsed ? (
                        <ChevronRight className="size-3.5 text-fg-muted" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3.5 text-fg-muted" aria-hidden="true" />
                      )}
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${pillClass}`}
                      >
                        {label}
                      </span>
                      <span className="tabular-nums rounded-full border border-line bg-input px-1.5 py-0.5 text-[11px] leading-none font-medium text-fg-secondary">
                        {group.items.length}
                      </span>
                    </button>
                    {!collapsed ? renderCheckListCard(group.items) : null}
                  </section>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** One expandable row in the checks list with last result, Run form, and history. */
function CheckRow({
  summary,
  expanded,
  running,
  onToggleExpand,
  onToggleRun,
  onDelete,
  taskButton,
  runForm,
}: {
  summary: CheckSummary
  expanded: boolean
  running: boolean
  onToggleExpand: () => void
  onToggleRun: () => void
  onDelete: () => void
  taskButton: (id: string) => ReactNode
  runForm: ReactNode
}) {
  const { check } = summary
  const isOutstanding = summary.outstanding_for.length > 0

  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={check.title}
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          )}
          <span className="truncate text-[13px] font-medium text-fg">{check.title}</span>
          {isOutstanding ? (
            <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
              <FlaskConical className="size-2.5" aria-hidden="true" />
              {strings.checks.needsTesting}
            </span>
          ) : null}
        </button>
        <CheckResultBadge result={summary.last_run?.result} />
        {summary.last_run ? (
          <span className="tabular-nums shrink-0 text-xs text-fg-muted">
            {formatShortDate(summary.last_run.ran_at)} · {summary.last_run.author}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onToggleRun}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <Play className="size-3" aria-hidden="true" />
          <span>{strings.checks.run}</span>
        </button>
      </div>

      {running ? runForm : null}

      {expanded ? (
        <div className="flex flex-col gap-2 pl-5">
          {check.steps ? (
            <div className="text-xs text-fg-secondary">
              <MarkdownBody content={check.steps} />
            </div>
          ) : null}
          {check.expected ? (
            <p className="text-xs text-fg-secondary">
              <span className="font-medium text-fg">{strings.checks.expectedLabel}: </span>
              {check.expected}
            </p>
          ) : null}
          {check.tasks.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
              <span>{strings.checks.linkedTasks}:</span>
              {check.tasks.map(taskButton)}
            </div>
          ) : null}
          {check.runs.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {[...check.runs].reverse().map((run) => (
                <li key={run.id} className="flex flex-wrap items-baseline gap-2 text-xs">
                  <CheckResultBadge result={run.result} />
                  <span className="tabular-nums text-fg-muted">
                    {formatShortDate(run.ran_at)} · {run.author}
                    {run.author_type === "agent" ? ` (${strings.checks.agentRun})` : ""}
                  </span>
                  {run.evidence ? (
                    <span className="text-fg-secondary select-text">{run.evidence}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex h-7 w-fit items-center gap-1 rounded px-2 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-danger"
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>{strings.checks.deleteCheck}</span>
          </button>
        </div>
      ) : null}
    </li>
  )
}

/** A check waiting on the user: what to test, the tasks it holds in Review, and Run. */
function WaitingCheckCard({
  summary,
  taskRecord,
  taskButton,
  running,
  onToggleRun,
  runForm,
}: {
  summary: CheckSummary
  taskRecord: (id: string) => TaskRecord | undefined
  taskButton: (id: string) => ReactNode
  running: boolean
  onToggleRun: () => void
  runForm: ReactNode
}) {
  const { check } = summary
  const agentRun = [...check.runs].reverse().find((run) => run.author_type === "agent")
  return (
    <li className="flex flex-col gap-2.5 rounded-xl border border-warning-border bg-card p-4">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-sm font-medium text-fg">{check.title}</span>
        <button
          type="button"
          aria-expanded={running}
          onClick={onToggleRun}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <Play className="size-3" aria-hidden="true" />
          <span>{strings.checks.run}</span>
        </button>
      </div>
      <ul className="flex flex-col gap-1">
        {summary.outstanding_for.map((id) => {
          const record = taskRecord(id)
          return (
            <li key={id} className="flex min-w-0 items-baseline gap-2 text-xs">
              {taskButton(id)}
              <span className="min-w-0 truncate text-fg-secondary">{record?.task.title}</span>
              {record?.task.review_since ? (
                <span className="tabular-nums ml-auto shrink-0 text-fg-muted">
                  {strings.checks.inReviewSince} {formatShortDate(record.task.review_since)}
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
      {check.steps.trim() ? (
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-fg-muted">{strings.checks.stepsLabel}</span>
          <MarkdownBody content={check.steps} className="text-xs text-fg-secondary" />
        </div>
      ) : null}
      {check.expected.trim() ? (
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-fg-muted">{strings.checks.expectedLabel}</span>
          <MarkdownBody content={check.expected} className="text-xs text-fg-secondary" />
        </div>
      ) : null}
      {agentRun ? (
        <div className="flex flex-col gap-0.5 border-t border-line pt-2">
          <span className="flex items-center gap-2 text-[11px] font-medium text-fg-muted">
            {strings.checks.latestAgentRun}
            <CheckResultBadge result={agentRun.result} />
            <span className="tabular-nums">
              {formatShortDate(agentRun.ran_at)} · {agentRun.author}
            </span>
          </span>
          {agentRun.evidence ? (
            <p className="text-xs text-fg-secondary select-text">{agentRun.evidence}</p>
          ) : null}
        </div>
      ) : null}
      {running ? runForm : null}
    </li>
  )
}
