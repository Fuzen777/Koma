import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  Bot,
  Eye,
  Link2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pencil,
  Send,
  Trash2,
  User,
  X,
  Zap,
} from "lucide-react"
import { formatApiError } from "../api"
import type { Effort } from "../bindings/Effort"
import type { MoveTaskResult } from "../bindings/MoveTaskResult"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskDetail } from "../bindings/TaskDetail"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  createDrawerDescriptionState,
  reconcileExternalDescription,
  resolveConflictLoadExternal,
  resolveConflictOverwriteMine,
  type DrawerDescriptionState,
} from "../draftState"
import {
  useAddComment,
  useDeleteTask,
  useMoveTask,
  useSettings,
  useTaskDetail,
  useUpdateTask,
} from "../queries"
import { strings } from "../strings"
import { projectSubprojects } from "../subprojects"
import {
  QUICK_WIN_LABEL,
  collectRelatedLinks,
  formatShortDate,
  hasActiveQuickWin,
  type RelatedLink,
} from "../taskUtils"
import { useToast } from "../toast"
import { MarkdownBody } from "./MarkdownBody"
import { MentionTextarea } from "./MentionTextarea"
import { EffortSelect } from "./EffortBadge"
import { ChangelogEntryField } from "./ChangelogEntryField"
import { SimilarTasksSection } from "./SimilarTasksSection"
import { TaskChecksSection } from "./TaskChecksSection"
import { PostCommentToGithub } from "./PostCommentToGithub"
import { TaskGithubSection } from "./TaskGithubSection"
import { TaskFilesSection } from "./TaskFilesSection"
import { SubprojectSelect } from "./SubprojectControls"
import { StructuredDescriptionEditor } from "./StructuredDescriptionEditor"
import { findTemplate, isOffTemplate, isStructuredTemplate } from "../templateStructure"
import { PrioritySlider } from "./PrioritySlider"
import { TaskPicker } from "./TaskPicker"
import { TaskId, TaskReference } from "./TaskReference"

interface TaskDrawerProps {
  taskId: string
  projectUid: string | null
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  onClose: () => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onMovedTask: (result: MoveTaskResult, targetProjectUid: string) => void
  onDeletedTask: () => void
}

function DrawerBody({
  detail,
  projects,
  allTasks,
  expanded,
  onToggleExpand,
  onClose,
  onOpenTask,
  onMovedTask,
  onDeletedTask,
}: {
  detail: TaskDetail
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  expanded: boolean
  onToggleExpand: () => void
  onClose: () => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onMovedTask: (result: MoveTaskResult, targetProjectUid: string) => void
  onDeletedTask: () => void
}) {
  const { record, blockers, mentions } = detail
  const { task } = record

  const [prevRemoteTitle, setPrevRemoteTitle] = useState(task.title)
  const [titleDraft, setTitleDraft] = useState(task.title)
  const [titleFocused, setTitleFocused] = useState(false)

  const [prevRemoteDesc, setPrevRemoteDesc] = useState(task.description)
  const [descState, setDescState] = useState<DrawerDescriptionState>(() =>
    createDrawerDescriptionState(task.description),
  )

  const [descEditMode, setDescEditMode] = useState(false)
  const [commentBody, setCommentBody] = useState("")
  const [moveOpen, setMoveOpen] = useState(false)
  const [targetProjectUid, setTargetProjectUid] = useState("")
  const [rewriteMentions, setRewriteMentions] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle")

  const updateTask = useUpdateTask()
  const addComment = useAddComment()
  const { data: settings } = useSettings()
  const moveTask = useMoveTask()
  const deleteTask = useDeleteTask()
  const { pushToast } = useToast()

  const titleTimerRef = useRef<number | null>(null)
  const descTimerRef = useRef<number | null>(null)

  if (task.title !== prevRemoteTitle) {
    setPrevRemoteTitle(task.title)
    if (!titleFocused && titleDraft === prevRemoteTitle) {
      setTitleDraft(task.title)
    }
  }

  if (task.description !== prevRemoteDesc) {
    setPrevRemoteDesc(task.description)
    setDescState((prev) => reconcileExternalDescription(prev, task.description))
  }

  const project = useMemo(
    () => projects.find((p) => p.uid === record.project_uid),
    [projects, record.project_uid],
  )
  const taskTemplate = findTemplate(
    task.template,
    settings?.global_templates ?? [],
    project?.config.templates ?? [],
  )
  const structuredTemplate = isStructuredTemplate(taskTemplate) ? taskTemplate : null
  const descriptionOffTemplate =
    structuredTemplate !== null && isOffTemplate(structuredTemplate, descState.localText)
  const otherProjects = useMemo(
    () => projects.filter((p) => p.uid !== record.project_uid),
    [projects, record.project_uid],
  )
  const parentCandidates = useMemo(
    () => allTasks.filter((candidate) => candidate.task.id !== task.id),
    [allTasks, task.id],
  )

  useEffect(() => {
    return () => {
      if (titleTimerRef.current !== null) {
        window.clearTimeout(titleTimerRef.current)
      }
      if (descTimerRef.current !== null) {
        window.clearTimeout(descTimerRef.current)
      }
    }
  }, [])

  const ownRelated = task.related ?? []
  const relatedLinks = collectRelatedLinks(record, allTasks)
  const relatedCandidates = allTasks.filter(
    (candidate) =>
      candidate.internal_uid !== record.internal_uid &&
      !relatedLinks.some((link) => link.record?.internal_uid === candidate.internal_uid),
  )

  const removeRelatedLink = async (link: RelatedLink) => {
    if (link.owner.internal_uid === record.internal_uid) {
      await saveField({ related: ownRelated.filter((id) => id !== link.id) })
      return
    }
    try {
      await updateTask.mutateAsync({
        idOrAlias: link.owner.task.id,
        projectUid: link.owner.project_uid,
        input: {
          related: (link.owner.task.related ?? []).filter(
            (id) =>
              id.toLowerCase() !== task.id.toLowerCase() &&
              !task.aliases.some((alias) => alias.toLowerCase() === id.toLowerCase()),
          ),
        },
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskDrawer.saveFailed,
        message: formatApiError(error),
      })
    }
  }

  const saveField = async (patch: {
    title?: string
    description?: string
    type?: string
    status?: string
    priority?: number
    effort?: Effort | null
    subproject?: string | null
    changelog_entry?: string | null
    labels?: string[]
    parent?: string | null
    blocked_by?: string[]
    related?: string[]
  }) => {
    setSaveState("saving")
    try {
      await updateTask.mutateAsync({
        idOrAlias: task.id,
        projectUid: record.project_uid,
        input: patch,
      })
      setSaveState("saved")
    } catch (error) {
      setSaveState("idle")
      pushToast({
        tone: "error",
        title: strings.taskDrawer.saveFailed,
        message: formatApiError(error),
      })
    }
  }

  const flushPendingEdits = () => {
    if (titleTimerRef.current !== null) {
      window.clearTimeout(titleTimerRef.current)
      titleTimerRef.current = null
    }
    if (descTimerRef.current !== null) {
      window.clearTimeout(descTimerRef.current)
      descTimerRef.current = null
    }

    const trimmedTitle = titleDraft.trim()
    const titleChanged = trimmedTitle.length > 0 && trimmedTitle !== prevRemoteTitle
    const descChanged =
      descState.externalConflict === null && descState.localText !== descState.savedText

    if (titleChanged || descChanged) {
      if (descChanged) {
        setDescState((prev) => ({ ...prev, savedText: prev.localText }))
      }
      void saveField({
        ...(titleChanged ? { title: trimmedTitle } : {}),
        ...(descChanged ? { description: descState.localText } : {}),
      })
    }
  }

  const handleRequestClose = () => {
    flushPendingEdits()
    onClose()
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (titleTimerRef.current !== null) {
          window.clearTimeout(titleTimerRef.current)
          titleTimerRef.current = null
        }
        if (descTimerRef.current !== null) {
          window.clearTimeout(descTimerRef.current)
          descTimerRef.current = null
        }
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const handleTitleChange = (nextTitle: string) => {
    setTitleDraft(nextTitle)
    if (titleTimerRef.current !== null) {
      window.clearTimeout(titleTimerRef.current)
    }
    titleTimerRef.current = window.setTimeout(() => {
      titleTimerRef.current = null
      const trimmed = nextTitle.trim()
      if (trimmed && trimmed !== prevRemoteTitle) {
        void saveField({ title: trimmed })
      }
    }, 450)
  }

  const handleTitleBlur = () => {
    setTitleFocused(false)
    if (titleTimerRef.current !== null) {
      window.clearTimeout(titleTimerRef.current)
      titleTimerRef.current = null
    }
    const trimmed = titleDraft.trim()
    if (trimmed && trimmed !== prevRemoteTitle) {
      void saveField({ title: trimmed })
    }
  }

  const handleDescriptionChange = (nextDesc: string) => {
    setDescState((prev) => ({ ...prev, localText: nextDesc }))
    if (descState.externalConflict !== null) {
      return
    }
    if (descTimerRef.current !== null) {
      window.clearTimeout(descTimerRef.current)
    }
    descTimerRef.current = window.setTimeout(() => {
      descTimerRef.current = null
      setDescState((prev) => {
        if (prev.externalConflict !== null || prev.localText === prev.savedText) {
          return prev
        }
        void saveField({ description: prev.localText })
        return { ...prev, savedText: prev.localText }
      })
    }, 600)
  }

  const handleDescriptionBlur = () => {
    setDescState((prev) => ({ ...prev, isFocused: false }))
    if (descTimerRef.current !== null) {
      window.clearTimeout(descTimerRef.current)
      descTimerRef.current = null
    }
    if (descState.externalConflict === null && descState.localText !== descState.savedText) {
      const textToSave = descState.localText
      setDescState((prev) => ({ ...prev, savedText: textToSave }))
      void saveField({ description: textToSave })
    }
  }

  const handleLoadExternal = () => {
    if (descTimerRef.current !== null) {
      window.clearTimeout(descTimerRef.current)
      descTimerRef.current = null
    }
    setDescState((prev) => resolveConflictLoadExternal(prev))
  }

  const handleOverwriteWithMine = () => {
    if (descTimerRef.current !== null) {
      window.clearTimeout(descTimerRef.current)
      descTimerRef.current = null
    }
    const textToSave = descState.localText
    setDescState((prev) => ({
      ...resolveConflictOverwriteMine(prev),
      savedText: textToSave,
    }))
    void saveField({ description: textToSave })
  }

  const toggleLabel = (labelId: string) => {
    const exists = task.labels.some(
      (existing) => existing.toLowerCase() === labelId.toLowerCase(),
    )
    const nextLabels = exists
      ? task.labels.filter((existing) => existing.toLowerCase() !== labelId.toLowerCase())
      : [...task.labels, labelId]
    void saveField({ labels: nextLabels })
  }

  const handleMove = async () => {
    const dest = targetProjectUid || otherProjects[0]?.uid
    if (!dest) {
      return
    }
    try {
      const result = await moveTask.mutateAsync({
        task_id: task.id,
        target_project_uid: dest,
        rewrite_mentions: rewriteMentions,
      })
      setMoveOpen(false)
      const warningText =
        result.warnings.length > 0 ? ` ${result.warnings.join(" ")}` : ""
      pushToast({
        tone: "success",
        title: strings.taskDrawer.movedToastTitle,
        message: `${result.old_id} → ${result.new_id}.${warningText}`,
      })
      onMovedTask(result, dest)
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskDrawer.moveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  // Created files live in the task's own folder; deleting the task asks before removing them.
  const hasOwnFiles = (task.files ?? []).some((file) =>
    file.path.toLowerCase().startsWith(`.tasks/files/${task.id.toLowerCase()}/`),
  )
  const confirmDeleteLabel = hasOwnFiles
    ? strings.taskDrawer.confirmDeleteWithFiles
    : strings.taskDrawer.confirmDelete

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    try {
      await deleteTask.mutateAsync({
        idOrAlias: task.id,
        projectUid: record.project_uid,
        deleteFiles: hasOwnFiles,
      })
      pushToast({
        tone: "info",
        title: strings.taskDrawer.deletedToastTitle,
        message: `${task.id} — ${task.title}`,
      })
      onDeletedTask()
    } catch (error) {
      setConfirmDelete(false)
      pushToast({
        tone: "error",
        title: strings.taskDrawer.deleteFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleAddComment = async () => {
    const trimmed = commentBody.trim()
    if (!trimmed) {
      return
    }
    try {
      await addComment.mutateAsync({
        idOrAlias: task.id,
        projectUid: record.project_uid,
        input: {
          author: settings?.comment_author_name.trim() || strings.taskDrawer.authorHuman,
          author_type: "human",
          body: trimmed,
        },
      })
      setCommentBody("")
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskDrawer.commentFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const isQuickWin = hasActiveQuickWin(task.labels)
  const extraLabels =
    project?.config.labels.filter(
      (label) => label.id.toLowerCase() !== QUICK_WIN_LABEL,
    ) ?? []

  return (
    <aside
      onClick={(event) => event.stopPropagation()}
      className={`flex h-full flex-col border-l border-line-strong bg-bg shadow-2xl transition-[width] duration-150 ${
        expanded ? "w-[min(880px,calc(100vw-4rem))]" : "w-[min(560px,calc(100vw-2rem))]"
      }`}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {/* The open task itself: its own hover card would add nothing. */}
          <TaskId
            id={task.id}
            showPreview={false}
            className="font-mono text-sm font-semibold text-fg"
          />
          <span className="rounded border border-line bg-input px-2 py-0.5 text-xs text-fg-secondary">
            {record.project_name}
          </span>
          {task.aliases.length > 0 ? (
            <span
              title={`${strings.taskDrawer.aliasesPrefix}: ${task.aliases.join(", ")}`}
              className="truncate rounded bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg-muted"
            >
              {task.aliases.join(", ")}
            </span>
          ) : null}
          {saveState === "saving" ? (
            <span className="text-[11px] text-fg-muted">{strings.taskDrawer.saving}</span>
          ) : saveState === "saved" ? (
            <span className="text-[11px] text-success">{strings.taskDrawer.saved}</span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={otherProjects.length === 0}
            title={strings.taskDrawer.moveToProject}
            onClick={() => setMoveOpen((prev) => !prev)}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
          >
            <ArrowRightLeft className="size-3.5" aria-hidden="true" />
            <span>{strings.taskDrawer.moveToProject}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            aria-label={confirmDelete ? confirmDeleteLabel : strings.taskDrawer.deleteTask}
            title={confirmDelete ? confirmDeleteLabel : strings.taskDrawer.deleteTask}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-xs font-medium transition-colors ${
              confirmDelete
                ? "border-danger-border bg-danger-fill text-on-danger hover:bg-danger-fill-hover"
                : "border-line bg-input text-fg-muted hover:border-danger-border hover:text-danger"
            }`}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {confirmDelete ? <span>{confirmDeleteLabel}</span> : null}
          </button>

          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={
              expanded ? strings.taskDrawer.collapseWidth : strings.taskDrawer.expandWidth
            }
            title={
              expanded ? strings.taskDrawer.collapseWidth : strings.taskDrawer.expandWidth
            }
            className="flex size-7 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            {expanded ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label={strings.taskDrawer.closeDrawer}
            title={strings.taskDrawer.closeDrawer}
            className="flex size-7 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {moveOpen ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-card px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-xs text-fg-secondary">
              <span>{strings.taskDrawer.moveTargetLabel}</span>
              <select
                value={targetProjectUid || otherProjects[0]?.uid || ""}
                onChange={(event) => setTargetProjectUid(event.target.value)}
                className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
              >
                {otherProjects.map((proj) => (
                  <option key={proj.uid} value={proj.uid}>
                    {proj.name} ({proj.prefix})
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={rewriteMentions}
                onChange={(event) => setRewriteMentions(event.target.checked)}
              />
              <span>{strings.taskDrawer.rewriteMentionsLabel}</span>
            </label>
          </div>

          <button
            type="button"
            disabled={moveTask.isPending}
            onClick={() => void handleMove()}
            className="h-7 rounded bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {strings.taskDrawer.moveConfirm}
          </button>
        </div>
      ) : null}

      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
        <input
          type="text"
          value={titleDraft}
          onFocus={() => setTitleFocused(true)}
          onBlur={handleTitleBlur}
          onChange={(event) => handleTitleChange(event.target.value)}
          placeholder={strings.taskDrawer.titlePlaceholder}
          className="w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-lg font-semibold text-fg transition-colors hover:border-line focus:border-line-strong focus:bg-input"
        />

        <div className="grid gap-3 rounded-xl border border-line bg-card p-3.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.list.columns.status}
            </span>
            <select
              value={task.status}
              onChange={(event) => void saveField({ status: event.target.value })}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              {(project?.config.statuses ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.list.columns.type}
            </span>
            <select
              value={task.type}
              onChange={(event) => void saveField({ type: event.target.value })}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              {(project?.config.types ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.list.columns.priority}
            </span>
            <PrioritySlider
              value={task.priority}
              onChange={(nextPriority) => void saveField({ priority: nextPriority })}
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.effort.label}
            </span>
            <EffortSelect
              ariaLabel={strings.effort.label}
              value={task.effort}
              onChange={(effort) => void saveField({ effort })}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            />
          </label>

          {projectSubprojects(project?.config).length > 0 ? (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-fg-muted">
                {strings.subprojects.label}
              </span>
              <SubprojectSelect
                config={project?.config}
                ariaLabel={strings.subprojects.label}
                value={task.subproject}
                onChange={(subproject) => void saveField({ subproject })}
                className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
            </label>
          ) : null}

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.list.columns.labels}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={isQuickWin}
                onClick={() => toggleLabel(QUICK_WIN_LABEL)}
                className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
                  isQuickWin
                    ? "border-accent-border bg-accent-soft text-accent"
                    : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                }`}
              >
                <Zap className="size-3" aria-hidden="true" />
                <span>{strings.task.quickWin}</span>
              </button>

              {extraLabels.map((label) => {
                const active = task.labels.some(
                  (existing) => existing.toLowerCase() === label.id.toLowerCase(),
                )
                return (
                  <button
                    key={label.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleLabel(label.id)}
                    className={`h-6 rounded border px-2 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-line-strong bg-active text-fg"
                        : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                    }`}
                  >
                    {label.label}
                  </button>
                )
              })}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.taskDrawer.parentLabel}
            </span>
            <TaskPicker
              value={task.parent}
              candidates={parentCandidates}
              scopeProjectUid={record.project_uid}
              placeholder={strings.newTaskModal.noParent}
              ariaLabel={strings.taskDrawer.parentLabel}
              onPick={(taskId) => void saveField({ parent: taskId })}
              onClear={() => void saveField({ parent: null })}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.taskDrawer.blockersHeading}
            </span>
            <TaskPicker
              value={null}
              candidates={allTasks.filter(
                (candidate) =>
                  candidate.task.id !== task.id && !task.blocked_by.includes(candidate.task.id),
              )}
              scopeProjectUid={record.project_uid}
              placeholder={strings.taskDrawer.addBlockerPlaceholder}
              ariaLabel={strings.taskDrawer.blockersHeading}
              onPick={(taskId) => {
                if (!task.blocked_by.includes(taskId)) {
                  void saveField({ blocked_by: [...task.blocked_by, taskId] })
                }
              }}
            />
          </label>

          {task.blocked_by.length > 0 || blockers.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 sm:col-span-2">
              {task.blocked_by.map((blockerId) => {
                const preview = blockers.find(
                  (b) => b.id.toLowerCase() === blockerId.toLowerCase(),
                )
                return (
                  <TaskReference
                    key={blockerId}
                    taskId={blockerId}
                    className="inline-flex h-6 items-center gap-1 rounded border border-danger-border bg-danger-soft px-2 text-[11px] text-danger"
                  >
                    <Ban className="size-2.5" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => onOpenTask(blockerId, null)}
                      className="font-mono font-medium hover:underline"
                    >
                      <TaskId id={blockerId} />
                    </button>
                    {preview ? (
                      <span className="max-w-44 truncate text-fg-secondary">
                        {preview.title}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`${strings.actions.dismiss} ${blockerId}`}
                      onClick={() =>
                        void saveField({
                          blocked_by: task.blocked_by.filter((id) => id !== blockerId),
                        })
                      }
                      className="hover:text-fg"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </TaskReference>
                )
              })}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.taskDrawer.relatedHeading}
            </span>
            <TaskPicker
              value={null}
              candidates={relatedCandidates}
              scopeProjectUid={record.project_uid}
              placeholder={strings.taskDrawer.addRelatedPlaceholder}
              ariaLabel={strings.taskDrawer.relatedHeading}
              onPick={(taskId) => void saveField({ related: [...ownRelated, taskId] })}
            />
            {relatedLinks.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {relatedLinks.map((link) => (
                  <TaskReference
                    key={`${link.owner.internal_uid}:${link.id}`}
                    taskId={link.id}
                    projectUid={link.record?.project_uid ?? null}
                    record={link.record ?? undefined}
                    className="inline-flex h-6 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] text-fg-secondary"
                  >
                    <Link2 className="size-2.5" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => onOpenTask(link.id, link.record?.project_uid ?? null)}
                      className="font-mono font-medium text-fg hover:underline"
                    >
                      <TaskId
                        id={link.id}
                        projectUid={link.record?.project_uid}
                        tintPrefix={Boolean(
                          link.record && link.record.project_uid !== record.project_uid,
                        )}
                      />
                    </button>
                    {link.record ? (
                      <span className="max-w-44 truncate">{link.record.task.title}</span>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`${strings.actions.dismiss} ${link.id}`}
                      onClick={() => void removeRelatedLink(link)}
                      className="hover:text-fg"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </TaskReference>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                {strings.taskDrawer.descriptionHeading}
              </h2>
              {descriptionOffTemplate ? (
                <span
                  title={strings.structuredDescription.offTemplateHint}
                  className="inline-flex h-5 items-center rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning"
                >
                  {strings.structuredDescription.offTemplate}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1 rounded-md border border-line bg-input p-0.5">
              <button
                type="button"
                aria-pressed={!descEditMode}
                onClick={() => setDescEditMode(false)}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                  !descEditMode
                    ? "bg-active text-fg"
                    : "text-fg-secondary hover:text-fg"
                }`}
              >
                <Eye className="size-3" aria-hidden="true" />
                <span>{strings.markdown.previewTab}</span>
              </button>
              <button
                type="button"
                aria-pressed={descEditMode}
                onClick={() => setDescEditMode(true)}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                  descEditMode
                    ? "bg-active text-fg"
                    : "text-fg-secondary hover:text-fg"
                }`}
              >
                <Pencil className="size-3" aria-hidden="true" />
                <span>{strings.markdown.writeTab}</span>
              </button>
            </div>
          </div>

          {descState.externalConflict !== null ? (
            <div className="flex flex-col gap-2 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-warning"
                  aria-hidden="true"
                />
                <p className="text-fg">{strings.notices.externalUpdateNotice}</p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleLoadExternal}
                  className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                >
                  {strings.taskDrawer.loadExternal}
                </button>
                <button
                  type="button"
                  onClick={handleOverwriteWithMine}
                  className="h-7 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
                >
                  {strings.taskDrawer.overwriteWithMine}
                </button>
              </div>
            </div>
          ) : null}

          {descEditMode && structuredTemplate ? (
            <StructuredDescriptionEditor
              template={structuredTemplate}
              value={descState.localText}
              onChange={handleDescriptionChange}
              onFocus={() => setDescState((prev) => ({ ...prev, isFocused: true }))}
              onBlur={handleDescriptionBlur}
              allTasks={allTasks}
            />
          ) : descEditMode ? (
            <MentionTextarea
              value={descState.localText}
              onChange={handleDescriptionChange}
              onFocus={() => setDescState((prev) => ({ ...prev, isFocused: true }))}
              onBlur={handleDescriptionBlur}
              allTasks={allTasks}
              rows={7}
              ariaLabel={strings.taskDrawer.descriptionHeading}
              placeholder={strings.taskDrawer.descriptionPlaceholder}
            />
          ) : (
            <div className="rounded-xl border border-line bg-card p-3.5">
              <MarkdownBody
                content={descState.localText}
                onOpenTask={(id) => onOpenTask(id, null)}
              />
            </div>
          )}

          {mentions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-medium text-fg-muted">
                {strings.taskDrawer.mentionsHeading}:
              </span>
              {mentions.map((mention) => (
                <TaskReference
                  as="button"
                  key={mention.id}
                  type="button"
                  taskId={mention.id}
                  projectUid={mention.project_uid}
                  onClick={() => onOpenTask(mention.id, mention.project_uid)}
                  className="inline-flex h-6 items-center gap-1 rounded border border-accent-border bg-accent-soft px-2 font-mono text-[11px] font-medium text-accent transition-colors hover:text-accent-hover"
                >
                  <span>
                    @<TaskId id={mention.id} />
                  </span>
                  <span className="font-sans text-fg-secondary">{mention.title}</span>
                </TaskReference>
              ))}
            </div>
          ) : null}
        </section>

        <ChangelogEntryField
          task={task}
          onSave={(entry) => void saveField({ changelog_entry: entry })}
        />

        <TaskChecksSection record={record} checks={detail.checks ?? []} />

        <TaskGithubSection record={record} config={project?.config} />

        <TaskFilesSection
          record={record}
          files={detail.files ?? []}
          projectPath={project?.path}
        />

        <SimilarTasksSection
          record={record}
          onLinkRelated={(taskId) => void saveField({ related: [...ownRelated, taskId] })}
        />

        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-3.5 text-fg-muted" aria-hidden="true" />
            <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
              {strings.taskDrawer.commentsHeading}
            </h2>
            <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-[11px] text-fg-secondary">
              {task.comments.length}
            </span>
          </div>

          {task.comments.length === 0 ? (
            <p className="text-xs text-fg-muted">{strings.taskDrawer.commentsEmpty}</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {task.comments.map((comment) => {
                const isAgent = comment.author_type === "agent"
                return (
                  <article
                    key={comment.id}
                    className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium ${
                            isAgent
                              ? "border-accent-border bg-accent-soft text-accent"
                              : "border-line bg-input text-fg-secondary"
                          }`}
                        >
                          {isAgent ? (
                            <Bot className="size-3" aria-hidden="true" />
                          ) : (
                            <User className="size-3" aria-hidden="true" />
                          )}
                          <span>
                            {isAgent
                              ? strings.taskDrawer.authorAgent
                              : strings.taskDrawer.authorHuman}
                          </span>
                        </span>
                        <span className="text-xs font-medium text-fg">{comment.author}</span>
                      </div>

                      <span className="flex items-center gap-2">
                        {task.github ? (
                          <PostCommentToGithub
                            record={record}
                            commentId={comment.id}
                            posted={comment.github_comment_id !== undefined}
                          />
                        ) : null}
                        <span className="tabular-nums text-[11px] text-fg-muted">
                          {formatShortDate(comment.created_at)}
                        </span>
                      </span>
                    </div>

                    <MarkdownBody
                      content={comment.body}
                      onOpenTask={(id) => onOpenTask(id, null)}
                    />
                  </article>
                )
              })}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <MentionTextarea
              value={commentBody}
              onChange={setCommentBody}
              allTasks={allTasks}
              rows={3}
              ariaLabel={strings.taskDrawer.commentsHeading}
              placeholder={strings.taskDrawer.commentPlaceholder}
              onSubmitShortcut={() => void handleAddComment()}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-fg-muted">
                {strings.taskDrawer.commentShortcutHint}
              </span>
              <button
                type="button"
                disabled={!commentBody.trim() || addComment.isPending}
                onClick={() => void handleAddComment()}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
              >
                <Send className="size-3" aria-hidden="true" />
                <span>{strings.taskDrawer.addComment}</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </aside>
  )
}

export function TaskDrawer({
  taskId,
  projectUid,
  projects,
  allTasks,
  onClose,
  onOpenTask,
  onMovedTask,
  onDeletedTask,
}: TaskDrawerProps) {
  const [expanded, setExpanded] = useState(false)
  const { data: detail, isLoading, isError } = useTaskDetail(taskId, projectUid)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={taskId}
      onClick={onClose}
      className="fixed inset-0 z-30 flex justify-end bg-backdrop"
    >
      {detail ? (
        <DrawerBody
          key={detail.record.internal_uid}
          detail={detail}
          projects={projects}
          allTasks={allTasks}
          expanded={expanded}
          onToggleExpand={() => setExpanded((prev) => !prev)}
          onClose={onClose}
          onOpenTask={onOpenTask}
          onMovedTask={onMovedTask}
          onDeletedTask={onDeletedTask}
        />
      ) : (
        <aside
          onClick={(event) => event.stopPropagation()}
          className="flex h-full w-[min(560px,calc(100vw-2rem))] flex-col border-l border-line-strong bg-bg shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <TaskId
              id={taskId}
              showPreview={false}
              className="font-mono text-sm font-semibold text-fg"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label={strings.taskDrawer.closeDrawer}
              title={strings.taskDrawer.closeDrawer}
              className="flex size-7 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </header>
          <div className="p-6 text-xs text-fg-secondary">
            {isLoading
              ? strings.taskDrawer.loadingTask
              : isError
                ? strings.taskDrawer.taskNotFound
                : strings.taskDrawer.loadingTask}
          </div>
        </aside>
      )}
    </div>
  )
}
