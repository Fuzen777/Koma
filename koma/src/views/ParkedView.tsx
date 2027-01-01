import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence } from "motion/react"
import { ArrowRight, Inbox, Search } from "lucide-react"
import { Button, Select, Input } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { MarkdownBody } from "../components/MarkdownBody"
import { TaskCard } from "../components/TaskCard"
import { TaskContextMenu, type TaskMenuTarget } from "../components/TaskContextMenu"
import { useUpdateTask } from "../queries"
import { latestDeferral } from "../deferral"
import { strings } from "../strings"
import {
  findStatusIdByGroup,
  getParkedStatuses,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
} from "../taskUtils"
import { useToast } from "../toast"
import { EmptyState } from "../components/EmptyState"

interface ParkedViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  /** Full project task list used for cross-folder blocker resolution when viewing a subproject folder. */
  allProjectTasks?: TaskRecord[]
  searchFocusTrigger: number
  onSelectTask: (record: TaskRecord) => void
}

/** The latest Why Deferred and Trigger recorded on a parked task, inside its card. */
function DeferralSummary({ record }: { record: TaskRecord }) {
  const note = latestDeferral(record.task.comments)
  if (!note) {
    return null
  }
  return (
    <dl className="flex flex-col gap-0.5 text-xs leading-snug">
      {note.whyDeferred ? (
        <div className="flex gap-1">
          <dt className="shrink-0 font-medium text-fg-secondary">{strings.deferral.whyDeferredLabel}:</dt>
          <dd className="min-w-0 text-fg-muted">
            <MarkdownBody content={note.whyDeferred} compact className="text-xs text-fg-muted" />
          </dd>
        </div>
      ) : null}
      {note.trigger ? (
        <div className="flex gap-1">
          <dt className="shrink-0 font-medium text-fg-secondary">{strings.deferral.triggerLabel}:</dt>
          <dd className="min-w-0 text-fg-muted">
            <MarkdownBody content={note.trigger} compact className="text-xs text-fg-muted" />
          </dd>
        </div>
      ) : null}
    </dl>
  )
}

export function ParkedView({
  project,
  tasks,
  allProjectTasks,
  searchFocusTrigger,
  onSelectTask,
}: ParkedViewProps) {
  const blockerTasks = allProjectTasks ?? tasks
  const [search, setSearch] = useState("")
  const [quickWinOnly, setQuickWinOnly] = useState(false)
  const [cardMenu, setCardMenu] = useState<TaskMenuTarget | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const parkedStatuses = useMemo(
    () => getParkedStatuses(project.config),
    [project.config],
  )
  const triageStatusId = useMemo(
    () => findStatusIdByGroup(project.config, "triage"),
    [project.config],
  )
  const pendingStatusId = useMemo(
    () => findStatusIdByGroup(project.config, "pending"),
    [project.config],
  )

  const parkedTasks = useMemo(() => {
    return tasks.filter((rec) => {
      if (rec.status_group !== "parked") {
        return false
      }
      if (quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })
  }, [tasks, quickWinOnly, search])

  const moveTaskStatus = (record: TaskRecord, statusId: string) => {
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { status: statusId },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-fg">{strings.parked.title}</h2>
          <p className="mt-0.5 text-xs text-fg-secondary">{strings.parked.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={strings.parked.searchPlaceholder}
              wrapperClassName="w-56" leading={<Search className="size-3.5" aria-hidden="true" />}
            />

          <ExpandingIconButton
            actionId="quickWin"
            label={strings.board.quickWinsOnly}
            tone={quickWinOnly ? "accent" : "default"}
            pressed={quickWinOnly}
            onClick={() => setQuickWinOnly((prev) => !prev)}
          />
        </div>
      </div>

      {parkedTasks.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={strings.parked.emptyTitle}
          description={strings.parked.emptyBody}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {parkedStatuses.map((statusDef) => {
            const bucketItems = parkedTasks
              .filter((t) => t.task.status.toLowerCase() === statusDef.id.toLowerCase())
              .sort((a, b) => b.task.priority - a.task.priority || a.task.order - b.task.order)

            return (
              <section
                key={statusDef.id}
                className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-fg">{statusDef.label}</h3>
                  <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-xs text-fg-secondary">
                    {bucketItems.length}
                  </span>
                </div>

                {bucketItems.length === 0 ? (
                  <p className="py-4 text-xs text-fg-muted">{strings.parked.emptyColumn}</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {bucketItems.map((item) => (
                      <TaskCard
                        key={item.internal_uid}
                        record={item}
                        projectConfig={project.config}
                        isBlocked={isTaskBlocked(item, blockerTasks)}
                        onSelect={onSelectTask}
                        onOpenMenu={(rec, point) => setCardMenu({ record: rec, ...point })}
                        note={<DeferralSummary record={item} />}
                        actions={
                          <>
                            {parkedStatuses.length > 1 ? (
                              <Select
                                className="w-auto!"
                                ariaLabel={strings.parked.moveToStatusLabel}
                                value={item.task.status}
                                size="sm"
                                options={[
                                  ...parkedStatuses.map((opt) => ({ value: opt.id, label: opt.label })),
                                ]}
                                onChange={(next) => moveTaskStatus(item, next)}
                              />
                            ) : null}
                            {triageStatusId ? (
                              <Button
                                onClick={() => moveTaskStatus(item, triageStatusId)}
                                size="sm"
                              >
                                <ArrowRight className="size-3" aria-hidden="true" />
                                <span>{strings.actions.moveToTriage}</span>
                              </Button>
                            ) : null}
                            {pendingStatusId ? (
                              <Button
                                onClick={() => moveTaskStatus(item, pendingStatusId)}
                                size="sm"
                              >
                                <ArrowRight className="size-3" aria-hidden="true" />
                                <span>{strings.actions.moveToPending}</span>
                              </Button>
                            ) : null}
                          </>
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <AnimatePresence>
        {cardMenu ? (
          <TaskContextMenu
            key="parked-card-menu"
            target={cardMenu}
            projectConfig={project.config}
            onClose={() => setCardMenu(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  )
}
