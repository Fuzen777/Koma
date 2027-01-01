import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence } from "motion/react"
import {
  Ban,
  Bot,
  FileText,
  Link2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Send,
  Trash2,
  User,
  X,
} from "lucide-react"
import {
  Button,
  DRAWER_EXIT_MS,
  DrawerContent,
  FocusDrawer,
  SectionHeading,
  SectionJumpNav,
  Select,
  StatusMessage,
} from "@fuzen/ui/react"
import {
  addTaskFile,
  formatApiError,
  openTaskFile,
  pickFile,
  relinkTaskFile,
  removeTaskFile,
  revealTaskFile,
  unlinkSyncedTask,
} from "../api"
import type { Effort } from "../bindings/Effort"
import type { MoveTaskResult } from "../bindings/MoveTaskResult"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
import type { SharedField } from "../bindings/SharedField"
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
  useChecks,
  useDeleteTask,
  useMoveTask,
  useSettings,
  useSyncedTaskMutation,
  useTaskDetail,
  useTaskFileMutation,
  useUpdateTask,
  useTasks,
} from "../queries"
import { strings } from "../strings"
import { activeSubprojects, findSubproject } from "../subprojects"
import {
  SHARED_FIELDS,
  isOwnLabel,
  sharesField,
  syncedTemplateOf,
  tasksFollowing,
} from "../syncedTasks"
import {
  collectRelatedLinks,
  formatLabelName,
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
import { useSharedFieldEdits } from "../useSharedFieldEdits"
import {
  isOffTemplate,
  isStructuredTemplate,
  resolveTaskTemplate,
} from "../templateStructure"
import { PrioritySlider } from "./PrioritySlider"
import { ProjectIcon } from "./ProjectIcon"
import { getProjectColor } from "../projectColor"
import { tintedBadgeStyle } from "../taxonomyColors"
import { LabelChip } from "./LabelChip"
import { LinkedTaskRow } from "./LinkedTaskRow"
import { PriorityBadge } from "./PriorityBadge"
import { SyncedTaskStrip } from "./SyncedTaskStrip"
import { TaskNotesSection } from "./TaskNotesSection"
import { TaskPicker } from "./TaskPicker"
import { TaskId, TaskReference } from "./TaskReference"
import { useFloatingPresence } from "../floatingPresence"
import { TASK_SECTION_IDS } from "../taskSections"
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

  const { data: settings } = useSettings()
  const syncedTemplate = syncedTemplateOf(settings, task)
  // On a project template, `allTasks` holds only its own.
  const { data: everyProjectTask = [] } = useTasks({ include_archived: true })
  const syncedTasks = syncedTemplate
    ? tasksFollowing(
        everyProjectTask.some((row) => row.internal_uid === record.internal_uid)
          ? everyProjectTask
          : [record, ...everyProjectTask],
        syncedTemplate.id,
      )
    : []
  const [editingShared, setEditingShared] = useState(false)
  const isShared = (field: SharedField) => sharesField(syncedTemplate, field)
  const isLocked = (field: SharedField) => isShared(field) && !editingShared
  // While they are unlocked, shared texts show as the template has them, with {project}.
  const titleSource = (editing: boolean) =>
    syncedTemplate && editing && isShared("title") ? syncedTemplate.title : task.title
  const descriptionSource = (editing: boolean) =>
    syncedTemplate && editing && isShared("description")
      ? syncedTemplate.description
      : task.description
  const remoteTitle = titleSource(editingShared)
  const remoteDescription = descriptionSource(editingShared)

  const [prevRemoteTitle, setPrevRemoteTitle] = useState(task.title)
  const [titleDraft, setTitleDraft] = useState(task.title)
  const titleRef = useRef<HTMLTextAreaElement | null>(null)
  const descriptionRef = useRef<HTMLElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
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
  const saveSharedFields = useSharedFieldEdits()
  const syncedMutation = useSyncedTaskMutation()
  const moveTask = useMoveTask()
  const deleteTask = useDeleteTask()
  const { pushToast } = useToast()

  const titleTimerRef = useRef<number | null>(null)
  const descTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const commentRefs = useRef<Map<string, HTMLElement>>(new Map())

  if (remoteTitle !== prevRemoteTitle) {
    setPrevRemoteTitle(remoteTitle)
    if (!titleFocused && titleDraft === prevRemoteTitle) {
      setTitleDraft(remoteTitle)
    }
  }

  if (remoteDescription !== prevRemoteDesc) {
    setPrevRemoteDesc(remoteDescription)
    setDescState((prev) => reconcileExternalDescription(prev, remoteDescription))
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
    () => projects.filter((p) => p.uid !== record.project_uid && !p.config.is_template),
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

  const reportSaveFailure = (error: unknown) => {
    setSaveState("idle")
    pushToast({
      tone: "error",
      title: strings.taskDrawer.saveFailed,
      message: formatApiError(error),
    })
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
    notes?: string | null
  }) => {
    setSaveState("saving")
    const entries = Object.entries(patch)
    const goesToTemplate = (field: string) =>
      editingShared && SHARED_FIELDS.some((shared) => shared === field && isShared(shared))
    const sharedPatch = Object.fromEntries(entries.filter(([field]) => goesToTemplate(field)))
    const ownPatch = Object.fromEntries(entries.filter(([field]) => !goesToTemplate(field)))
    try {
      if (syncedTemplate && Object.keys(sharedPatch).length > 0) {
        await saveSharedFields(syncedTemplate, sharedPatch, syncedTasks.length)
      }
      if (Object.keys(ownPatch).length > 0) {
        await updateTask.mutateAsync({
          idOrAlias: task.id,
          projectUid: record.project_uid,
          input: ownPatch,
        })
      }
      setSaveState("saved")
    } catch (error) {
      reportSaveFailure(error)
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

  /** Saves what is typed, then shows the texts as the other mode has them. */
  const handleEditingSharedChange = (editing: boolean) => {
    flushPendingEdits()
    setEditingShared(editing)
    setTitleDraft(titleSource(editing))
    setPrevRemoteTitle(titleSource(editing))
    setDescState(createDrawerDescriptionState(descriptionSource(editing)))
    setPrevRemoteDesc(descriptionSource(editing))
  }

  const handleUnlink = async () => {
    flushPendingEdits()
    try {
      await syncedMutation.mutateAsync({
        run: () => unlinkSyncedTask(task.id, record.project_uid),
      })
      setEditingShared(false)
      pushToast({ tone: "info", title: strings.synced.unlinkedTitle, message: task.id })
    } catch (error) {
      reportSaveFailure(error)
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

  // Labels that go with the task's own status are never shared, even while the others are unlocked.
  const ownLabels = task.labels.filter(isOwnLabel)
  const editsSharedLabels = syncedTemplate !== null && editingShared && isShared("labels")
  const selectedLabels = editsSharedLabels
    ? [...syncedTemplate.labels, ...ownLabels]
    : task.labels

  const toggleLabel = (labelId: string) => {
    if (editsSharedLabels && !isOwnLabel(labelId)) {
      const { labels } = syncedTemplate
      void saveField({
        labels: labels.includes(labelId)
          ? labels.filter((existing) => existing !== labelId)
          : [...labels, labelId],
      })
      return
    }
    if (editsSharedLabels) {
      const field = task.labels.includes(labelId) ? "remove_labels" : "add_labels"
      void updateTask
        .mutateAsync({
          idOrAlias: task.id,
          projectUid: record.project_uid,
          input: { [field]: [labelId] },
        })
        .catch(reportSaveFailure)
      return
    }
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

  // Each part's own condition for showing up, so no shortcut leads nowhere.
  const { data: checkLibrary = [] } = useChecks(record.project_uid)
  const jumpSections = [
    { id: TASK_SECTION_IDS.description, label: strings.taskDrawer.descriptionHeading },
    ...(detail.checks?.length || checkLibrary.length > 0
      ? [{ id: TASK_SECTION_IDS.checks, label: strings.checks.heading, count: detail.checks?.length || undefined }]
      : []),
    ...(project?.config.github || task.github
      ? [{ id: TASK_SECTION_IDS.github, label: strings.github.commentsHeading }]
      : []),
    { id: TASK_SECTION_IDS.files, label: strings.taskFiles.heading, count: detail.files?.length || undefined },
    { id: TASK_SECTION_IDS.comments, label: strings.taskDrawer.commentsHeading, count: task.comments.length || undefined },
  ]

  return (
    <div className="contents" onKeyDown={(event) => jumpToDescription(event, descriptionRef.current)}>
      <DrawerContent
        onClose={handleRequestClose}
        closeLabel={strings.taskDrawer.closeDrawer}
        bodyRef={bodyRef}
        eyebrow={
          <>
          {/* The open task itself: its own hover card would add nothing. */}
          <TaskId
            id={task.id}
            showPreview={false}
            className="font-mono text-sm font-semibold text-fg"
          />
          <span
            style={tintedBadgeStyle(projectColor)}
            data-tone={projectColor ? undefined : "neutral"}
            className="fui-badge"
          >
            <ProjectIcon config={project?.config} projectUid={record.project_uid} className="size-3" />
            <span>{record.project_name}</span>
          </span>
          <TypeBadge typeId={task.type} projectConfig={project?.config} />
          {task.aliases.length > 0 ? (
            <span
              data-tooltip={`${strings.taskDrawer.aliasesPrefix}: ${task.aliases.join(", ")}`}
              data-tone="neutral"
              className="fui-badge font-mono!"
            >
              {task.aliases.join(", ")}
            </span>
          ) : null}
          {saveState === "saving" ? (
            <span className="text-xs text-fg-muted">{strings.taskDrawer.saving}</span>
          ) : saveState === "saved" ? (
            <span className="text-xs text-success">{strings.taskDrawer.saved}</span>
          ) : null}
          </>
        }
        actions={
          <>
          <ExpandingIconButton
            actionId="moveToProject"
            label={strings.taskDrawer.moveToProject}
            size="sm"
            disabled={otherProjects.length === 0 || Boolean(project?.config.is_template)}
            onClick={() => setMoveOpen((prev) => !prev)}
          />

          <Button
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            aria-label={confirmDelete ? confirmDeleteLabel : strings.taskDrawer.deleteTask}
            tooltip={confirmDelete ? confirmDeleteLabel : strings.taskDrawer.deleteTask}
            size="sm"
            variant={confirmDelete ? "danger" : "secondary"}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {confirmDelete ? <span>{confirmDeleteLabel}</span> : null}
          </Button>

          <Button
            onClick={onToggleExpand}
            aria-label={
              expanded ? strings.taskDrawer.collapseWidth : strings.taskDrawer.expandWidth
            }
            tooltip={
              expanded ? strings.taskDrawer.collapseWidth : strings.taskDrawer.expandWidth
            }
            variant="ghost"
            size="icon-sm"
          >
            {expanded ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
          </Button>
          </>
        }
        banner={syncedTemplate || moveOpen ? (
        <>
        {syncedTemplate ? (
          <SyncedTaskStrip
            record={record}
            templateId={syncedTemplate.id}
            tasks={syncedTasks}
            editing={editingShared}
            onEditingChange={handleEditingSharedChange}
            onOpenTask={onOpenTask}
            onUnlink={() => void handleUnlink()}
          />
        ) : null}
        {moveOpen ? (
        <div className={`flex flex-wrap items-center justify-between gap-2 ${syncedTemplate ? "mt-2.5 border-t border-line pt-2.5" : ""}`}>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-xs text-fg-secondary">
              <span>{strings.taskDrawer.moveTargetLabel}</span>
              <Select
                value={targetProjectUid || otherProjects[0]?.uid || ""}
                size="sm"
                options={[
                  ...otherProjects.map((proj) => ({ value: proj.uid, label: `${proj.name} (${proj.prefix})` })),
                ]}
                onChange={(next) => setTargetProjectUid(next)}
              />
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

          <Button
            disabled={moveTask.isPending}
            onClick={() => void handleMove()}
            variant="primary"
            size="sm"
          >
            {strings.taskDrawer.moveConfirm}
          </Button>
        </div>
        ) : null}
        </>
        ) : null}
      >
        {isLocked("title") ? (
          <h2 className="shrink-0 px-1 py-1 text-lg leading-7 font-semibold break-words text-fg">
            {task.title}
          </h2>
        ) : (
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
          className={`w-full shrink-0 resize-none overflow-hidden rounded-lg border px-1 py-1 text-lg leading-7 font-semibold text-fg transition-colors focus:bg-input ${
            isShared("title")
              ? "koma-shared-unlocked"
              : "border-transparent bg-transparent hover:border-line focus:border-line-strong"
          }`}
        />
        )}

        <SectionJumpNav sections={jumpSections} scrollRef={bodyRef} label={strings.taskDrawer.jumpTo} />

        <div className="flex flex-col gap-5 pt-4">
        <div className="grid gap-3 rounded-xl border border-line bg-card p-3.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.list.columns.status}
            </span>
            <Select
              value={task.status}
              options={[
                ...(project?.config.statuses ?? []).map((st) => ({ value: st.id, label: st.label })),
              ]}
              onChange={(next) => void saveField({ status: next })}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.list.columns.type}
            </span>
            {isLocked("type") ? (
              <span className="flex h-[30px] items-center">
                <TypeBadge typeId={task.type} projectConfig={project?.config} />
              </span>
            ) : (
            <Select
              value={task.type}
              options={[
                ...(project?.config.types ?? []).map((item) => ({ value: item.id, label: item.label })),
              ]}
              onChange={(next) => void saveField({ type: next })}
            />
            )}
          </label>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-xs font-medium text-fg-muted">
              {strings.list.columns.priority}
            </span>
            {isLocked("priority") ? (
              <span className="flex h-[26px] items-center">
                <PriorityBadge priority={task.priority} />
              </span>
            ) : (
              <PrioritySlider
                value={task.priority}
                onChange={(nextPriority) => void saveField({ priority: nextPriority })}
              />
            )}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.effort.label}
            </span>
            <EffortSelect
              ariaLabel={strings.effort.label}
              value={task.effort}
              onChange={(effort) => void saveField({ effort })}
            />
          </label>

          {activeSubprojects(project?.config).length > 0 ||
          Boolean(findSubproject(project?.config, task.subproject)) ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-muted">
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
            <span className="text-xs font-medium text-fg-muted">
              {strings.list.columns.labels}
            </span>
            {isLocked("labels") ? (
              <span className="flex min-h-6 flex-wrap items-center gap-1.5">
                {task.labels.length > 0
                  ? task.labels.map((labelId) => (
                      <LabelChip
                        key={labelId}
                        labelId={labelId}
                        labelText={formatLabelName(project?.config, labelId)}
                        projectConfig={project?.config}
                      />
                    ))
                  : <span className="text-xs text-fg-muted">{strings.synced.noLabels}</span>}
              </span>
            ) : (
              <TaskLabelsRow
                project={project}
                projectTasks={projectTasks}
                selectedLabels={selectedLabels}
                onToggle={toggleLabel}
                size="sm"
              />
            )}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.taskDrawer.parentLabel}
            </span>
            <TaskPicker
              value={task.parent}
              candidates={parentCandidates}
              scopeProjectUid={record.project_uid}
              subproject={task.subproject ?? null}
              placeholder={strings.newTaskModal.noParent}
              ariaLabel={strings.taskDrawer.parentLabel}
              onPick={(taskId) => void saveField({ parent: taskId })}
              onClear={() => void saveField({ parent: null })}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.taskDrawer.blockersHeading}
            </span>
            <TaskPicker
              value={null}
              candidates={allTasks.filter(
                (candidate) =>
                  candidate.task.id !== task.id && !task.blocked_by.includes(candidate.task.id),
              )}
              scopeProjectUid={record.project_uid}
              subproject={task.subproject ?? null}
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
            <span className="text-xs font-medium text-fg-muted">
              {strings.taskDrawer.relatedHeading}
            </span>
            <TaskPicker
              value={null}
              candidates={relatedCandidates}
              scopeProjectUid={record.project_uid}
              subproject={task.subproject ?? null}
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

        <section ref={descriptionRef} id={TASK_SECTION_IDS.description} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionHeading level={2} title={strings.taskDrawer.descriptionHeading} className="min-w-0 flex-1" />
            {descriptionOffTemplate && !isShared("description") ? (
              <span
                data-tooltip={strings.structuredDescription.offTemplateHint}
                data-tone="warning" className="fui-badge"
              >
                {strings.structuredDescription.offTemplate}
              </span>
            ) : null}
          </div>

          {descState.externalConflict !== null ? (
            <StatusMessage
              tone="warning"
              message={strings.notices.externalUpdateNotice}
              primaryAction={{
                label: strings.taskDrawer.overwriteWithMine,
                onClick: handleOverwriteWithMine,
              }}
              secondaryAction={{
                label: strings.taskDrawer.loadExternal,
                onClick: handleLoadExternal,
              }}
            />
          ) : null}

          {isLocked("description") ? (
            <MarkdownBody content={task.description} onOpenTask={(id) => onOpenTask(id, null)} />
          ) : structuredTemplate && !isShared("description") ? (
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
            <div className={isShared("description") ? "koma-shared-unlocked rounded-lg border" : undefined}>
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
            </div>
          )}

          {mentions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs font-medium text-fg-muted">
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
                  className="fui-mention inline-flex! max-w-full min-w-0 items-center gap-1"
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

        {syncedTemplate ? (
          <TaskNotesSection
            record={record}
            allTasks={allTasks}
            onSave={(notes) => void saveField({ notes })}
            onOpenTask={(id) => onOpenTask(id, null)}
          />
        ) : null}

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

        <section id={TASK_SECTION_IDS.comments} className="flex flex-col gap-3">
          <SectionHeading
            level={2}
            title={strings.taskDrawer.commentsHeading}
            count={task.comments.length || undefined}
          />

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
                          data-tone={isAgent ? "signature" : "neutral"}
                          className="fui-badge"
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
                            data-tone={checkReturn.result === "partial" ? "warning" : "error"}
                            className="fui-badge"
                          >
                            {strings.checks.sentBackBadge}
                          </span>
                        ) : null}
                      </div>

                      <span className="flex items-center gap-1.5">
                        <Button
                          onClick={() => linkFileToExistingComment(comment.id)}
                          aria-label={strings.taskDrawer.linkFileToComment}
                          tooltip={strings.taskDrawer.linkFileToComment}
                          variant="ghost"
                          size="icon-sm"
                        >
                          <Link2 className="size-3.5" aria-hidden="true" />
                        </Button>
                        {task.github ? (
                          <PostCommentToGithub
                            record={record}
                            commentId={comment.id}
                            posted={comment.github_comment_id !== undefined}
                          />
                        ) : null}
                        <span className="tabular-nums text-xs text-fg-muted">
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
                      data-tooltip={strings.taskFiles.remove}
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
                <Button
                  onClick={linkPendingCommentFile}
                  size="sm"
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  <span>{strings.taskDrawer.linkFileToComment}</span>
                </Button>
                <span className="text-xs text-fg-muted">
                  {pendingCommentFiles.length > 0
                    ? strings.taskFiles.commentPendingHint
                    : strings.taskDrawer.commentShortcutHint}
                </span>
              </div>
              {acceptsPasses(record) ? (
                <Button
                  tooltip={strings.ongoing.logPassHint}
                  disabled={isLogging || pendingCommentFiles.length > 0}
                  onClick={() => void handleLogPass()}
                  className="ml-auto"
                  variant="boxless"
                  size="sm"
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  <span>{strings.ongoing.logPass}</span>
                </Button>
              ) : null}
              <Button
                disabled={!commentBody.trim() || addComment.isPending}
                onClick={() => void handleAddComment()}
                variant="primary"
                size="sm"
              >
                <Send className="size-3" aria-hidden="true" />
                <span>{strings.taskDrawer.addComment}</span>
              </Button>
            </div>
          </div>
        </section>
        </div>
      </DrawerContent>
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
    </div>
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

  const isOpen = useFloatingPresence(DRAWER_EXIT_MS + 40)
  const project = projects.find((candidate) => candidate.uid === detail?.record.project_uid)

  return (
    <FocusDrawer
      open={isOpen}
      onClose={onClose}
      label={taskId}
      top="2.75rem"
      width={expanded ? "min(880px, calc(100vw - 4rem))" : "min(560px, calc(100vw - 2rem))"}
      color={getProjectColor(project?.config) ?? undefined}
      // Once the task is loaded, Escape is its own: a preview or a dialog over it closes first.
      closeOnEscape={!detail}
      className="fui-floating"
      content={
        detail ? (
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
          <DrawerContent
            onClose={onClose}
            closeLabel={strings.taskDrawer.closeDrawer}
            eyebrow={
              <TaskId id={taskId} showPreview={false} className="font-mono text-sm font-semibold text-fg" />
            }
          >
            <p className="text-xs text-fg-secondary">
              {isError && !isLoading ? strings.taskDrawer.taskNotFound : strings.taskDrawer.loadingTask}
            </p>
          </DrawerContent>
        )
      }
    />
  )
}
