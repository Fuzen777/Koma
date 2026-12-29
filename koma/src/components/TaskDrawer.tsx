import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  AlertTriangle,
  Ban,
  Bot,
  FileText,
  Link2,
  Maximize2,
  MessageSquare,
  Minimize2,
  RefreshCw,
  Send,
  Trash2,
  User,
  X,
} from "lucide-react"
import {
  addTaskFile,
  formatApiError,
  openTaskFile,
  pickFile,
  relinkTaskFile,
  removeTaskFile,
  revealTaskFile,
} from "../api"
import type { Effort } from "../bindings/Effort"
import type { MoveTaskResult } from "../bindings/MoveTaskResult"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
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
  useTaskFileMutation,
  useUpdateTask,
} from "../queries"
import { strings } from "../strings"
import { activeSubprojects, findSubproject } from "../subprojects"
import {
  collectRelatedLinks,
  formatShortDate,
  type RelatedLink,
} from "../taskUtils"
import { useToast } from "../toast"
import { projectNotificationTarget, taskNotificationTarget } from "../notificationTargets"
import { MarkdownBody } from "./MarkdownBody"
import { MarkdownEditor } from "./MarkdownEditor"
import { CheckReturnCommentCard } from "./CheckReturnCommentCard"
import { resolveCheckReturnComment } from "../checkReturnComment"
import { EffortSelect } from "./EffortBadge"
import { ReasoningEffortMeter } from "./ReasoningEffortMeter"
import { ChangelogEntryField } from "./ChangelogEntryField"
import { SimilarTasksSection } from "./SimilarTasksSection"
import { TaskChecksSection } from "./TaskChecksSection"
import { PostCommentToGithub } from "./PostCommentToGithub"
import { TaskGithubSection } from "./TaskGithubSection"
import { TaskFilesSection } from "./TaskFilesSection"
import { TaskFileRow } from "./TaskFileRow"
import { FilePreviewModal } from "./FilePreviewModal"
import { getPreviewableFiles, isPreviewableFilePath } from "../filePreview"
import { PasteFileButton } from "./PasteFileButton"
import { filesFromPaste, pendingFromFiles, type PendingTaskFile } from "../pastedFiles"
import { SubprojectSelect } from "./SubprojectControls"
import { StructuredDescriptionEditor } from "./StructuredDescriptionEditor"
import { TypeBadge } from "./TypeBadge"
import { ExpandingIconButton } from "./ExpandingIconButton"
import { TaskLabelsRow } from "./TaskLabelsRow"
import { acceptsPasses } from "../ongoing"
import { jumpToDescription } from "../shortcuts"
import { useLogPass } from "../useLogPass"
import {
  isOffTemplate,
  isStructuredTemplate,
  resolveTaskTemplate,
} from "../templateStructure"
import { PrioritySlider } from "./PrioritySlider"
import { ProjectIcon } from "./ProjectIcon"
import { getProjectColor, projectColorStyle } from "../projectColor"
import { tintedBadgeStyle } from "../taxonomyColors"
import { LinkedTaskRow } from "./LinkedTaskRow"
import { TaskPicker } from "./TaskPicker"
import { TaskId, TaskReference } from "./TaskReference"
import { BACKDROP_MOTION, DRAWER_PANEL_MOTION } from "../motion"
import { useAutoGrow } from "../useAutoGrow"

interface TaskDrawerProps {
  taskId: string
  projectUid: string | null
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  onClose: () => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onOpenCheck?: (projectUid: string, checkId: string) => void
  onMovedTask: (result: MoveTaskResult, targetProjectUid: string) => void
  onDeletedTask: () => void
  /** A dialog is open over the drawer, so Escape belongs to it. */
  isCovered?: boolean
}

function DrawerBody({
  detail,
  projects,
  allTasks,
  expanded,
  onToggleExpand,
  onClose,
  onOpenTask,
  onOpenCheck,
  onMovedTask,
  onDeletedTask,
  isCovered,
}: {
  detail: TaskDetail
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  expanded: boolean
  onToggleExpand: () => void
  onClose: () => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onOpenCheck?: (projectUid: string, checkId: string) => void
  onMovedTask: (result: MoveTaskResult, targetProjectUid: string) => void
  onDeletedTask: () => void
  isCovered: boolean
}) {
  const { record, blockers, mentions } = detail
  const { task } = record

  const [prevRemoteTitle, setPrevRemoteTitle] = useState(task.title)
  const [titleDraft, setTitleDraft] = useState(task.title)
  const titleRef = useRef<HTMLTextAreaElement | null>(null)
  const descriptionRef = useRef<HTMLElement | null>(null)
  useAutoGrow(titleRef, titleDraft)
  const [titleFocused, setTitleFocused] = useState(false)

  const [prevRemoteDesc, setPrevRemoteDesc] = useState(task.description)
  const [descState, setDescState] = useState<DrawerDescriptionState>(() =>
    createDrawerDescriptionState(task.description),
  )

  const [commentBody, setCommentBody] = useState("")
  const [pendingCommentFiles, setPendingCommentFiles] = useState<PendingTaskFile[]>([])
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null)
  const [previewFilePath, setPreviewFilePath] = useState<string | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [targetProjectUid, setTargetProjectUid] = useState("")
  const [rewriteMentions, setRewriteMentions] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle")

  const updateTask = useUpdateTask()
  const addComment = useAddComment()
  const { logPass, isLogging } = useLogPass(record)
  const fileMutation = useTaskFileMutation()
  const { data: settings } = useSettings()
  const moveTask = useMoveTask()
  const deleteTask = useDeleteTask()
  const { pushToast } = useToast()

  const titleTimerRef = useRef<number | null>(null)
  const descTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const commentRefs = useRef<Map<string, HTMLElement>>(new Map())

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
  const taskTemplate = resolveTaskTemplate(
    task.type,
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
  const previewableFiles = useMemo(
    () => getPreviewableFiles(detail.files ?? []),
    [detail.files],
  )

  useEffect(() => {
    return () => {
      if (titleTimerRef.current !== null) {
        window.clearTimeout(titleTimerRef.current)
      }
      if (descTimerRef.current !== null) {
        window.clearTimeout(descTimerRef.current)
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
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
    changelog_icon?: string | null
    include_in_changelog?: boolean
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
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !isCovered &&
        previewFilePath === null
      ) {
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
  }, [isCovered, onClose, previewFilePath])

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
      const destination = projects.find((candidate) => candidate.uid === dest)
      const destinationName = destination?.name ?? strings.notices.unknownProjectLabel
      pushToast({
        tone: "success",
        title: strings.taskDrawer.movedToastTitle,
        message: `${result.old_id} → ${result.new_id}.${warningText}`,
        detail: destinationName,
        target: taskNotificationTarget(result.new_id, destinationName, dest),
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
  const lowerTaskId = task.id.toLowerCase()
  const hasOwnFiles = (task.files ?? []).some((file) => {
    const lowerPath = file.path.toLowerCase()
    return (
      lowerPath.startsWith(`.koma-data/files/${lowerTaskId}/`) ||
      lowerPath.startsWith(`.tasks/files/${lowerTaskId}/`)
    )
  })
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
        detail: project?.name ?? record.project_name,
        target: projectNotificationTarget(record.project_uid, project?.name ?? record.project_name),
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

  const runFileAction = async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskFiles.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleJumpToComment = (commentId: string) => {
    const node = commentRefs.current.get(commentId)
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" })
    }
    setHighlightedCommentId(commentId)
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null
      setHighlightedCommentId((prev) => (prev === commentId ? null : prev))
    }, 1800)
  }

  const addCommentPastedFiles = async (pasted: File[]) => {
    const pending = await pendingFromFiles(pasted)
    setPendingCommentFiles((prev) => [...prev, ...pending])
  }

  const linkPendingCommentFile = () =>
    void runFileAction(async () => {
      const picked = await pickFile(strings.taskFiles.linkToCommentDialogTitle, project?.path)
      if (picked) {
        const name = picked.split(/[\\/]/).pop() ?? picked
        setPendingCommentFiles((prev) => [
          ...prev,
          { key: `comment-link-${Date.now()}-${picked}`, name, input: { path: picked } },
        ])
      }
    })

  const linkFileToExistingComment = (commentId: string) =>
    void runFileAction(async () => {
      const picked = await pickFile(strings.taskFiles.linkToCommentDialogTitle, project?.path)
      if (picked) {
        await fileMutation.mutateAsync({
          run: () => addTaskFile(task.id, record.project_uid, { path: picked, comment_id: commentId }),
        })
      }
    })

  const relinkFile = (file: ResolvedTaskFile) =>
    void runFileAction(async () => {
      const picked = await pickFile(strings.taskFiles.relinkDialogTitle, project?.path)
      if (picked) {
        await fileMutation.mutateAsync({
          run: () => relinkTaskFile(task.id, record.project_uid, file.path, picked),
        })
      }
    })

  const handleAddComment = async () => {
    const trimmed = commentBody.trim()
    if (!trimmed || addComment.isPending) {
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
          files: pendingCommentFiles.map((item) => item.input),
        },
      })
      setCommentBody("")
      setPendingCommentFiles([])
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskDrawer.commentFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  /** Logs a pass, with whatever is typed in the comment box as its note. */
  const handleLogPass = async () => {
    if (await logPass(commentBody)) {
      setCommentBody("")
    }
  }

  const projectTasks = useMemo(
    () => allTasks.filter((item) => item.project_uid === record.project_uid),
    [allTasks, record.project_uid],
  )
  const projectColor = getProjectColor(project?.config)

  return (
    <motion.aside
      {...DRAWER_PANEL_MOTION}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => jumpToDescription(event, descriptionRef.current)}
      style={projectColorStyle(projectColor)}
      className={`flex h-full flex-col border-l border-line-strong bg-bg shadow-2xl transition-[width] duration-[var(--motion-panel)] ease-[var(--ease-standard)] motion-reduce:transition-none ${
        expanded ? "w-[min(880px,calc(100vw-4rem))]" : "w-[min(560px,calc(100vw-2rem))]"
      } ${projectColor ? "koma-project-accent-top" : ""}`}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {/* The open task itself: its own hover card would add nothing. */}
          <TaskId
            id={task.id}
            showPreview={false}
            className="font-mono text-sm font-semibold text-fg"
          />
          <span
            style={tintedBadgeStyle(projectColor)}
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium ${
              projectColor
                ? "koma-tinted-badge"
                : "border-line bg-input text-fg-secondary"
            }`}
          >
            <ProjectIcon config={project?.config} projectUid={record.project_uid} className="size-3.5" />
            <span>{record.project_name}</span>
          </span>
          <TypeBadge typeId={task.type} projectConfig={project?.config} />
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
          <ExpandingIconButton
            actionId="moveToProject"
            label={strings.taskDrawer.moveToProject}
            size="sm"
            disabled={otherProjects.length === 0}
            onClick={() => setMoveOpen((prev) => !prev)}
          />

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
        <textarea
          ref={titleRef}
          rows={1}
          value={titleDraft}
          onFocus={() => setTitleFocused(true)}
          onBlur={handleTitleBlur}
          onChange={(event) => handleTitleChange(event.target.value.replace(/\r?\n/g, " "))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          placeholder={strings.taskDrawer.titlePlaceholder}
          className="w-full shrink-0 resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-1 py-1 text-lg leading-7 font-semibold text-fg transition-colors hover:border-line focus:border-line-strong focus:bg-input"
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

          {activeSubprojects(project?.config).length > 0 ||
          Boolean(findSubproject(project?.config, task.subproject)) ? (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-fg-muted">
                {strings.subprojects.label}
              </span>
              <SubprojectSelect
                projectUid={record.project_uid}
                config={project?.config}
                ariaLabel={strings.subprojects.label}
                value={task.subproject}
                preserveArchivedCurrent
                onChange={(subproject) => void saveField({ subproject })}
              />
            </label>
          ) : null}

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.list.columns.labels}
            </span>
            <TaskLabelsRow
              project={project}
              projectTasks={projectTasks}
              selectedLabels={task.labels}
              onToggle={toggleLabel}
              size="sm"
            />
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
            <div className="flex flex-col gap-1 sm:col-span-2">
              {task.blocked_by.map((blockerId) => {
                const preview = blockers.find(
                  (b) => b.id.toLowerCase() === blockerId.toLowerCase(),
                )
                return (
                  <LinkedTaskRow
                    key={blockerId}
                    taskId={blockerId}
                    title={preview?.title}
                    tone="danger"
                    icon={<Ban className="size-2.5" aria-hidden="true" />}
                    onOpen={() => onOpenTask(blockerId, null)}
                    onRemove={() =>
                      void saveField({
                        blocked_by: task.blocked_by.filter((id) => id !== blockerId),
                      })
                    }
                  />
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
              <div className="flex flex-col gap-1">
                {relatedLinks.map((link) => (
                  <LinkedTaskRow
                    key={`${link.owner.internal_uid}:${link.id}`}
                    taskId={link.id}
                    projectUid={link.record?.project_uid ?? null}
                    record={link.record ?? undefined}
                    title={link.record?.task.title}
                    icon={<Link2 className="size-2.5" aria-hidden="true" />}
                    tintPrefix={Boolean(
                      link.record && link.record.project_uid !== record.project_uid,
                    )}
                    onOpen={() => onOpenTask(link.id, link.record?.project_uid ?? null)}
                    onRemove={() => void removeRelatedLink(link)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <section ref={descriptionRef} className="flex flex-col gap-2">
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

          {structuredTemplate ? (
            <StructuredDescriptionEditor
              template={structuredTemplate}
              value={descState.localText}
              onChange={handleDescriptionChange}
              onFocus={() => setDescState((prev) => ({ ...prev, isFocused: true }))}
              onBlur={handleDescriptionBlur}
              allTasks={allTasks}
              currentProjectUid={record.project_uid}
              onOpenTask={(id) => onOpenTask(id, null)}
            />
          ) : (
            <MarkdownEditor
              autoHeight
              value={descState.localText}
              onChange={handleDescriptionChange}
              onFocus={() => setDescState((prev) => ({ ...prev, isFocused: true }))}
              onBlur={handleDescriptionBlur}
              allTasks={allTasks}
              currentProjectUid={record.project_uid}
              onOpenTask={(id) => onOpenTask(id, null)}
              rows={7}
              ariaLabel={strings.taskDrawer.descriptionHeading}
              placeholder={strings.taskDrawer.descriptionPlaceholder}
            />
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
                  className="inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded border border-accent-border bg-accent-soft px-2 font-mono text-[11px] font-medium text-accent transition-colors hover:text-accent-hover"
                >
                  <span className="shrink-0 whitespace-nowrap">
                    @<TaskId id={mention.id} />
                  </span>
                  <span className="min-w-0 truncate font-sans text-fg-secondary">
                    {mention.title}
                  </span>
                </TaskReference>
              ))}
            </div>
          ) : null}
        </section>

        <ChangelogEntryField
          task={task}
          onSave={(entry) => void saveField({ changelog_entry: entry })}
          onSelectIcon={(icon) => void saveField({ changelog_icon: icon })}
          onToggleInclude={(include) => void saveField({ include_in_changelog: include })}
        />

        <TaskChecksSection
          record={record}
          checks={detail.checks ?? []}
          onOpenTask={(id) => onOpenTask(id, null)}
        />

        <TaskGithubSection record={record} config={project?.config} />

        <TaskFilesSection
          record={record}
          files={detail.files ?? []}
          projectPath={project?.path}
          onJumpToComment={handleJumpToComment}
          onPreviewFile={(file) => setPreviewFilePath(file.path)}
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
                const checkReturn = resolveCheckReturnComment(comment, detail.checks)
                const commentFiles = (detail.files ?? []).filter(
                  (file) => file.comment_id === comment.id,
                )
                const isHighlighted = highlightedCommentId === comment.id
                return (
                  <article
                    key={comment.id}
                    ref={(node) => {
                      if (node) {
                        commentRefs.current.set(comment.id, node)
                      } else {
                        commentRefs.current.delete(comment.id)
                      }
                    }}
                    className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors duration-300 ${
                      isHighlighted
                        ? "border-accent-border bg-accent-soft"
                        : "border-line bg-card"
                    }`}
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
                        <ReasoningEffortMeter effort={comment.reasoning_effort} />
                        {checkReturn ? (
                          <span
                            className={`inline-flex h-5 items-center rounded border px-1.5 text-[10px] leading-none font-medium ${
                              checkReturn.result === "partial"
                                ? "border-warning-border bg-warning-soft text-warning"
                                : "border-danger-border bg-danger-soft text-danger"
                            }`}
                          >
                            {strings.checks.sentBackBadge}
                          </span>
                        ) : null}
                      </div>

                      <span className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => linkFileToExistingComment(comment.id)}
                          aria-label={strings.taskDrawer.linkFileToComment}
                          title={strings.taskDrawer.linkFileToComment}
                          className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
                        >
                          <Link2 className="size-3.5" aria-hidden="true" />
                        </button>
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

                    {checkReturn ? (
                      <CheckReturnCommentCard
                        data={checkReturn}
                        onOpenCheck={
                          onOpenCheck
                            ? (checkId) => onOpenCheck(record.project_uid, checkId)
                            : undefined
                        }
                      />
                    ) : (
                      <MarkdownBody
                        content={comment.body}
                        onOpenTask={(id) => onOpenTask(id, null)}
                      />
                    )}

                    {commentFiles.length > 0 ? (
                      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-bg">
                        {commentFiles.map((file) => (
                          <TaskFileRow
                            key={`${file.path}::${comment.id}`}
                            file={file}
                            compact
                            onPreview={
                              file.exists && isPreviewableFilePath(file.path)
                                ? () => setPreviewFilePath(file.path)
                                : undefined
                            }
                            onOpen={() =>
                              void runFileAction(() =>
                                openTaskFile(task.id, record.project_uid, file.path),
                              )
                            }
                            onReveal={() =>
                              void runFileAction(() =>
                                revealTaskFile(task.id, record.project_uid, file.path),
                              )
                            }
                            onRelink={() => relinkFile(file)}
                            onRemove={() =>
                              void runFileAction(() =>
                                fileMutation.mutateAsync({
                                  run: () =>
                                    removeTaskFile(
                                      task.id,
                                      record.project_uid,
                                      file.path,
                                      comment.id,
                                    ),
                                }),
                              )
                            }
                          />
                        ))}
                      </ul>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}

          <div
            onPasteCapture={(event) => {
              const pasted = filesFromPaste(event.clipboardData)
              if (pasted.length > 0) {
                event.preventDefault()
                event.stopPropagation()
                void addCommentPastedFiles(pasted)
              }
            }}
            className="flex flex-col gap-2 pt-1"
          >
            <MarkdownEditor
              value={commentBody}
              onChange={setCommentBody}
              allTasks={allTasks}
              currentProjectUid={record.project_uid}
              onOpenTask={(id) => onOpenTask(id, null)}
              rows={3}
              ariaLabel={strings.taskDrawer.commentsHeading}
              placeholder={strings.taskDrawer.commentPlaceholder}
              onSubmitShortcut={() => void handleAddComment()}
            />
            {pendingCommentFiles.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {pendingCommentFiles.map((pending) => (
                  <li
                    key={pending.key}
                    className="inline-flex h-6 max-w-full items-center gap-1.5 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
                  >
                    <FileText className="size-3 shrink-0 text-fg-muted" aria-hidden="true" />
                    <span className="max-w-52 truncate">{pending.name}</span>
                    <button
                      type="button"
                      aria-label={`${strings.taskFiles.remove}: ${pending.name}`}
                      title={strings.taskFiles.remove}
                      onClick={() =>
                        setPendingCommentFiles((prev) => prev.filter((p) => p.key !== pending.key))
                      }
                      className="shrink-0 text-fg-muted hover:text-fg"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <PasteFileButton onFiles={(pasted) => void addCommentPastedFiles(pasted)} />
                <button
                  type="button"
                  onClick={linkPendingCommentFile}
                  className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  <span>{strings.taskDrawer.linkFileToComment}</span>
                </button>
                <span className="text-[11px] text-fg-muted">
                  {pendingCommentFiles.length > 0
                    ? strings.taskFiles.commentPendingHint
                    : strings.taskDrawer.commentShortcutHint}
                </span>
              </div>
              {acceptsPasses(record) ? (
                <button
                  type="button"
                  data-tooltip={strings.ongoing.logPassHint}
                  disabled={isLogging || pendingCommentFiles.length > 0}
                  onClick={() => void handleLogPass()}
                  className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  <span>{strings.ongoing.logPass}</span>
                </button>
              ) : null}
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
      <AnimatePresence>
        {previewFilePath !== null ? (
          <FilePreviewModal
            taskId={task.id}
            projectUid={record.project_uid}
            files={previewableFiles}
            activePath={previewFilePath}
            onSelectPath={setPreviewFilePath}
            onClose={() => setPreviewFilePath(null)}
            onOpen={(path) =>
              void runFileAction(() => openTaskFile(task.id, record.project_uid, path))
            }
            onReveal={(path) =>
              void runFileAction(() => revealTaskFile(task.id, record.project_uid, path))
            }
            onOpenTask={(id) => {
              setPreviewFilePath(null)
              onOpenTask(id, null)
            }}
          />
        ) : null}
      </AnimatePresence>
    </motion.aside>
  )
}

export function TaskDrawer({
  taskId,
  projectUid,
  projects,
  allTasks,
  onClose,
  onOpenTask,
  onOpenCheck,
  onMovedTask,
  onDeletedTask,
  isCovered = false,
}: TaskDrawerProps) {
  const [expanded, setExpanded] = useState(false)
  const { data: detail, isLoading, isError } = useTaskDetail(taskId, projectUid)

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label={taskId}
      onClick={onClose}
      className="fixed inset-x-0 top-11 bottom-0 z-30 flex justify-end bg-backdrop"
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
          onOpenCheck={onOpenCheck}
          onMovedTask={onMovedTask}
          onDeletedTask={onDeletedTask}
          isCovered={isCovered}
        />
      ) : (
        <motion.aside
          {...DRAWER_PANEL_MOTION}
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
        </motion.aside>
      )}
    </motion.div>
  )
}
