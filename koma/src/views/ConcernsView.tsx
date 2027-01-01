import { useState, type FormEvent } from "react"
import { Check, Eye, Plus, Search, SquarePlus } from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { MarkdownEditor } from "../components/MarkdownEditor"
import { TaskId, TaskReference } from "../components/TaskReference"
import {
  CONCERN_SECTIONS,
  CONCERN_TYPE_ID,
  buildConcernDescription,
  followUpTypeFor,
  hasConcernType,
  isConcern,
  sectionFirstLine,
} from "../concerns"
import {
  useCreateTask,
  useSettings,
  useLinkableTasks,
  useUpdateProjectConfig,
  useUpdateTask,
} from "../queries"
import { EMPTY_TAXONOMY, followingEdits, legacyEdits } from "../taxonomyModel"
import { strings } from "../strings"
import { findTemplateForTaskType } from "../templateStructure"
import { findStatusIdByGroup, formatShortDate, matchesTaskTextQuery } from "../taskUtils"
import { useToast } from "../toast"
import { EmptyState } from "../components/EmptyState"

interface ConcernsViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  activeSubprojectId?: string | null
  onSelectTask: (record: TaskRecord) => void
}

/** Per-project list of concerns (observations, risks, open questions), kept apart from the board. */
export function ConcernsView({
  project,
  tasks,
  activeSubprojectId = null,
  onSelectTask,
}: ConcernsViewProps) {
  const [search, setSearch] = useState("")
  const [composing, setComposing] = useState(false)
  const [title, setTitle] = useState("")
  const [sections, setSections] = useState<string[]>(["", "", ""])
  const createTask = useCreateTask()
  const updateTask = useUpdateTask()
  const updateConfig = useUpdateProjectConfig()
  const { data: settings } = useSettings()
  const { data: allTasks = [] } = useLinkableTasks(project.uid)
  const { pushToast } = useToast()
  const config = project.config
  const typeReady = hasConcernType(config)
  const doneStatus = findStatusIdByGroup(config, "done")
  // Open concerns sit in Pending, so they stay out of Command Center's triage bucket.
  const openStatus =
    findStatusIdByGroup(config, "pending") ?? findStatusIdByGroup(config, "triage")

  const concerns = tasks
    .filter(isConcern)
    .filter((rec) => matchesTaskTextQuery(rec, search))
    .sort((a, b) => {
      const closedA = a.status_group === "done" ? 1 : 0
      const closedB = b.status_group === "done" ? 1 : 0
      return closedA - closedB || b.task.updated_at.localeCompare(a.task.updated_at)
    })

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: strings.concerns.failedTitle, message: formatApiError(error) })

  // Adds the Concern type the way project settings would: a project following the global
  // configuration shows a hidden global Concern type or adds its own; others extend their list.
  const addConcernType = () => {
    const globalTaxonomy = settings?.global_taxonomy ?? EMPTY_TAXONOMY
    const following = Boolean(config.overrides) && project.inheritance === "in_sync"
    const globalHasConcern = globalTaxonomy.types.some(
      (t) => t.id.toLowerCase() === CONCERN_TYPE_ID,
    )
    const next = !following
      ? legacyEdits.add(config, "type", strings.concerns.typeLabel)
      : globalHasConcern
        ? followingEdits.setHidden(config, "type", CONCERN_TYPE_ID, false)
        : followingEdits.add(config, globalTaxonomy, "type", strings.concerns.typeLabel)
    if (next) {
      void updateConfig.mutateAsync({ projectUid: project.uid, config: next }).catch(fail)
    }
  }

  const concernTemplate = findTemplateForTaskType(
    CONCERN_TYPE_ID,
    settings?.global_templates ?? [],
    config.templates,
  )

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      return
    }
    try {
      await createTask.mutateAsync({
        project_uid: project.uid,
        title: title.trim(),
        type: CONCERN_TYPE_ID,
        status: openStatus ?? undefined,
        subproject: activeSubprojectId ?? undefined,
        template_id: concernTemplate?.id ?? undefined,
        description: buildConcernDescription(
          sections,
          concernTemplate?.allow_empty_headers ?? true,
        ),
      })
      setTitle("")
      setSections(["", "", ""])
      setComposing(false)
    } catch (error) {
      fail(error)
    }
  }

  const close = (record: TaskRecord) => {
    if (!doneStatus) {
      return
    }
    void updateTask
      .mutateAsync({ idOrAlias: record.task.id, projectUid: project.uid, input: { status: doneStatus } })
      .catch(fail)
  }

  /** Makes a normal task related to the concern, then closes the concern as the record. */
  const createTaskFrom = async (record: TaskRecord) => {
    try {
      const created = await createTask.mutateAsync({
        project_uid: project.uid,
        title: record.task.title,
        type: followUpTypeFor(config),
        subproject: record.task.subproject ?? activeSubprojectId ?? undefined,
        description: `${strings.concerns.fromConcernPrefix} @${record.task.id}.`,
        related: [record.task.id],
      })
      if (doneStatus) {
        await updateTask.mutateAsync({
          idOrAlias: record.task.id,
          projectUid: project.uid,
          input: { status: doneStatus },
        })
      }
      pushToast({
        tone: "success",
        title: strings.concerns.taskCreatedTitle,
        message: `${created.task.id} — ${created.task.title}`,
      })
      onSelectTask(created)
    } catch (error) {
      fail(error)
    }
  }

  return (
    <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={strings.concerns.searchPlaceholder}
            wrapperClassName="w-56" leading={<Search className="size-3.5" aria-hidden="true" />}
          />
        {typeReady ? (
          <Button
            onClick={() => setComposing(true)}
            variant="primary"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{strings.concerns.newConcern}</span>
          </Button>
        ) : null}
      </div>

      {!typeReady ? (
        <EmptyState
          title={strings.concerns.noTypeTitle}
          description={strings.concerns.noTypeBody}
          action={
            <Button
              onClick={addConcernType}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{strings.concerns.addType}</span>
            </Button>
          }
        />
      ) : null}

      {composing ? (
        <form
          onSubmit={(event) => void submit(event)}
          className="flex max-w-2xl flex-col gap-2 rounded-xl border border-line bg-card p-4"
        >
          <Input
                        autoFocus
            required
            aria-label={strings.concerns.titleLabel}
            value={title}
            placeholder={strings.concerns.titlePlaceholder}
            onChange={(event) => setTitle(event.target.value)}

          />
          {CONCERN_SECTIONS.map((heading, index) => (
            <div key={heading} className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">{heading}</span>
              <MarkdownEditor
                ariaLabel={heading}
                rows={2}
                value={sections[index]}
                onChange={(next) =>
                  setSections((prev) => prev.map((v, i) => (i === index ? next : v)))
                }
                allTasks={allTasks}
                currentProjectUid={project.uid}
              />
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              onClick={() => setComposing(false)}
              variant="ghost"
            >
              {strings.actions.cancel}
            </Button>
            <Button
              type="submit"
              disabled={!title.trim() || createTask.isPending}
              variant="primary"
            >
              {strings.concerns.createConcern}
            </Button>
          </div>
        </form>
      ) : null}

      {concerns.length === 0 ? (
        typeReady ? (
          <EmptyState
            icon={Eye}
            title={strings.concerns.emptyTitle}
            description={strings.concerns.emptyBody}
          />
        ) : null
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
          {concerns.map((rec) => {
            const closed = rec.status_group === "done"
            const trigger = sectionFirstLine(rec.task.description, CONCERN_SECTIONS[2])
            return (
              <li key={rec.internal_uid} className="flex items-center gap-3 px-3 py-2.5">
                <TaskReference
                  as="button"
                  type="button"
                  taskId={rec.task.id}
                  projectUid={rec.project_uid}
                  record={rec}
                  onClick={() => onSelectTask(rec)}
                  className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <TaskId
                      id={rec.task.id}
                      className="shrink-0 font-mono text-xs font-medium text-fg-secondary"
                    />
                    <span
                      className={`truncate text-[13px] font-medium ${closed ? "text-fg-muted line-through" : "text-fg"}`}
                    >
                      {rec.task.title}
                    </span>
                  </span>
                  {trigger ? (
                    <span className="truncate text-xs text-fg-secondary">
                      {strings.concerns.triggerPrefix}: {trigger}
                    </span>
                  ) : null}
                </TaskReference>
                <span className="tabular-nums shrink-0 text-xs text-fg-muted">
                  {closed ? strings.concerns.closed : formatShortDate(rec.task.updated_at)}
                </span>
                {!closed ? (
                  <>
                    <Button
                      onClick={() => void createTaskFrom(rec)}
                      className="shrink-0"
                      size="sm"
                    >
                      <SquarePlus className="size-3.5" aria-hidden="true" />
                      <span>{strings.concerns.createTask}</span>
                    </Button>
                    <Button
                      disabled={!doneStatus}
                      onClick={() => close(rec)}
                      className="shrink-0"
                      variant="ghost"
                      size="sm"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      <span>{strings.concerns.close}</span>
                    </Button>
                  </>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
