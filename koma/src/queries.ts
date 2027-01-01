import { useCallback, useEffect, useMemo } from "react"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import type { BundledSkillId } from "./bindings/BundledSkillId"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { ChangelogRange } from "./bindings/ChangelogRange"
import type { PublishReleaseInput } from "./bindings/PublishReleaseInput"
import type { ReleaseKind } from "./bindings/ReleaseKind"
import type { SaveReleaseDraftInput } from "./bindings/SaveReleaseDraftInput"
import type { UpdatePublishedReleaseInput } from "./bindings/UpdatePublishedReleaseInput"
import type { SimilarTasksQuery } from "./bindings/SimilarTasksQuery"
import type { ReviewChoice } from "./bindings/ReviewChoice"
import type { AddCommentInput } from "./bindings/AddCommentInput"
import type { DeferralNoteInput } from "./bindings/DeferralNoteInput"
import type { AppSettings } from "./bindings/AppSettings"
import type { CreateTaskInput } from "./bindings/CreateTaskInput"
import type { DeleteSubprojectInput } from "./bindings/DeleteSubprojectInput"
import type { MoveTaskInput } from "./bindings/MoveTaskInput"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { TaskFilter } from "./bindings/TaskFilter"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { CheckTemplate } from "./bindings/CheckTemplate"
import type { SyncedTemplate } from "./bindings/SyncedTemplate"
import type { Template } from "./bindings/Template"
import type { UpdateTaskInput } from "./bindings/UpdateTaskInput"
import type { WatchEvent } from "./bindings/WatchEvent"
import type { BackupConflictResolution } from "./bindings/BackupConflictResolution"
import type { RestoreBackupInput } from "./bindings/RestoreBackupInput"
import type { UpdateBackupSettingsInput } from "./bindings/UpdateBackupSettingsInput"
import type { ApplySmartRelinkItem } from "./bindings/ApplySmartRelinkItem"
import {
  addComment,
  changelogPreview,
  getTask,
  listChecks,
  outstandingChecks,
  dismissDuplicate,
  projectVersion,
  publishChangelog,
  publishRelease,
  releaseWorkspace,
  saveReleaseDraft,
  discardReleaseDraft,
  updatePublishedRelease,
  findDuplicates,
  similarTasks,
  addDeferralNote,
  addWatchedRoot,
  listTemplateProjects,
  createTask,
  checkTemplateUsage,
  deleteGlobalTemplate,
  deleteProjectTemplate,
  deleteSubproject,
  deleteTask,
  discoverProjectIcons,
  importProjectIcon,
  resolveProjectFileIcon,
  getAppChangelog,
  getAppMeta,
  getGitRepositories,
  getProjectFolderIcon,
  getSettings,
  isDevBuild,
  getTaskDetail,
  initProject,
  listProjectsSummary,
  listTasks,
  listTemplates,
  moveTask,
  pinProject,
  previewDeleteSubproject,
  readyTasks,
  removeProject,
  setProjectArchived,
  previewAgentsMd,
  previewAllAgentsMd,
  linkClaudeMd,
  restoreAgentsMdBackup,
  updateAllAgentsMd,
  getBundledSkillStatus,
  installBundledSkill,
  updateOutdatedSkills,
  restoreSkillBackup,
  cliPathStatus,
  getCliHealth,
  addCliToPath,
  builtinTaxonomy,
  inheritanceReview,
  applyInheritanceReview,
  writeAgentsMd,
  reorderTask,
  saveSettings,
  saveSyncedTemplate,
  scanWatchedRoots,
  subscribeKomaEvents,
  updateProjectConfig,
  updateTask,
  upsertGlobalTemplate,
  upsertProjectTemplate,
  getBackupStatus,
  updateBackupSettings,
  runBackupNow,
  inspectRestorePoints,
  restoreBackup,
  resolveBackupConflict,
  relinkProjectPath,
  previewSmartRelink,
  applySmartRelink,
  inspectLegacyTasksFolders,
  removeLegacyTasksFolders,
} from "./api"
import { announceTaskParked } from "./deferral"
import { askDoneGate } from "./doneGate"
import { isOngoing } from "./ongoing"
import { isFileIcon } from "./projectIcons"
import { strings } from "./strings"

export const queryKeys = {
  appMeta: ["appMeta"] as const,
  appChangelog: ["appChangelog"] as const,
  isDevBuild: ["isDevBuild"] as const,
  settings: ["settings"] as const,
  gitRepositories: ["gitRepositories"] as const,
  projects: ["projects"] as const,
  // Under "projects", so whatever refreshes those refreshes the templates too.
  templateProjects: ["projects", "templates"] as const,
  tasks: (filter?: Partial<TaskFilter>) => ["tasks", filter ?? {}] as const,
  readyTasks: (projectUid: string | null = null) => ["readyTasks", projectUid] as const,
  taskDetail: (idOrAlias: string, projectUid: string | null = null) =>
    ["taskDetail", idOrAlias, projectUid] as const,
  templates: (projectUid: string | null = null) => ["templates", projectUid] as const,
  projectFolderIcon: (projectUid: string) => ["projectFolderIcon", projectUid] as const,
  projectFileIcon: (projectUid: string, icon: string) =>
    ["projectFileIcon", projectUid, icon] as const,
  discoveredProjectIcons: (projectUid: string, subprojectFolder: string | null = null) =>
    ["discoveredProjectIcons", projectUid, subprojectFolder ?? ""] as const,
  backupStatus: ["backupStatus"] as const,
  restorePoints: (sourceFolder: string | null = null) =>
    ["restorePoints", sourceFolder ?? ""] as const,
  legacyTasks: ["legacyTasks"] as const,
  smartRelink: (scanRoot: string | null = null, onlyMissing = true) =>
    ["smartRelink", scanRoot ?? "", onlyMissing] as const,
}

export function useAppMeta() {
  return useQuery({
    queryKey: queryKeys.appMeta,
    queryFn: getAppMeta,
  })
}

export function useAppChangelog() {
  return useQuery({
    queryKey: queryKeys.appChangelog,
    queryFn: getAppChangelog,
    staleTime: Infinity,
  })
}

/** The projects' Git repositories as of their last fetch; reads this PC only. */
export function useGitRepositories() {
  return useQuery({
    queryKey: queryKeys.gitRepositories,
    queryFn: getGitRepositories,
  })
}

export function useIsDevBuild() {
  return useQuery({
    queryKey: queryKeys.isDevBuild,
    queryFn: isDevBuild,
    staleTime: Infinity,
  })
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: getSettings,
  })
}

export function useProjects() {
  return useQuery({
    queryKey: queryKeys.projects,
    queryFn: listProjectsSummary,
  })
}

/** Project templates, which `useProjects` leaves out. */
export function useTemplateProjects() {
  return useQuery({
    queryKey: queryKeys.templateProjects,
    queryFn: listTemplateProjects,
  })
}

/** Everything with a board: the projects, then the project templates. For looking one up by UID. */
export function useBoards(): ProjectSummary[] {
  const { data: projects } = useProjects()
  const { data: templates } = useTemplateProjects()
  return useMemo(() => [...(projects ?? []), ...(templates ?? [])], [projects, templates])
}

/**
 * The tasks that one on this board can link to or mention: every project's or, on a project
 * template, only its own.
 */
export function useLinkableTasks(projectUid: string | null, enabled = true) {
  const { data: templates } = useTemplateProjects()
  const isTemplate = templates?.some((template) => template.uid === projectUid) ?? false
  return useTasks(
    isTemplate && projectUid
      ? { project_uid: projectUid, include_archived: true }
      : { include_archived: true },
    enabled,
  )
}

/** The tasks of every project template. */
export function useTemplateProjectTasks(): TaskRecord[] {
  const { data: templates = [] } = useTemplateProjects()
  return useQueries({
    queries: templates.map((template) => {
      const filter = { project_uid: template.uid, include_archived: true }
      return { queryKey: queryKeys.tasks(filter), queryFn: () => listTasks(filter) }
    }),
    combine: joinTasks,
  })
}

function joinTasks(results: ReadonlyArray<{ data?: TaskRecord[] }>): TaskRecord[] {
  return results.flatMap((result) => result.data ?? [])
}

/** Making, filling or deleting a project template changes projects, tasks and check templates. */
export function useTemplateProjectMutation() {
  const onSuccess = useInvalidateSynced()
  return useMutation({
    mutationFn: (args: { run: () => Promise<unknown> }) => args.run(),
    onSuccess,
  })
}

export function useTasks(filter?: Partial<TaskFilter>, enabled = true) {
  return useQuery({
    queryKey: queryKeys.tasks(filter),
    queryFn: () => listTasks(filter),
    enabled,
  })
}

export function useReadyTasks(projectUid: string | null = null, limit: number | null = null) {
  return useQuery({
    queryKey: queryKeys.readyTasks(projectUid),
    queryFn: () => readyTasks(projectUid, limit),
  })
}

export function useTaskDetail(
  idOrAlias: string | null,
  projectUid: string | null = null,
) {
  return useQuery({
    queryKey: queryKeys.taskDetail(idOrAlias ?? "", projectUid),
    queryFn: () => getTaskDetail(idOrAlias ?? "", projectUid),
    enabled: Boolean(idOrAlias),
  })
}

/** The project's current version; keyed under "projects" so settings changes refresh it. */
export function useProjectVersion(projectUid: string, enabled = true) {
  return useQuery({
    queryKey: ["projects", "version", projectUid] as const,
    queryFn: () => projectVersion(projectUid),
    enabled,
  })
}

export function useChangelogPreview(projectUid: string, range: ChangelogRange) {
  return useQuery({
    queryKey: ["tasks", "changelog", projectUid, range] as const,
    queryFn: () => changelogPreview(projectUid, range),
  })
}

export function usePublishChangelog() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; range: ChangelogRange }) =>
      publishChangelog(args.projectUid, args.range),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useReleaseWorkspace(
  projectUid: string,
  targetVersion: string | null = null,
  kind: ReleaseKind | null = null,
) {
  return useQuery({
    queryKey: ["releaseWorkspace", projectUid, targetVersion ?? "", kind ?? ""] as const,
    queryFn: () => releaseWorkspace(projectUid, targetVersion, kind),
  })
}

export function useSaveReleaseDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; input: SaveReleaseDraftInput }) =>
      saveReleaseDraft(args.projectUid, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
    },
  })
}

export function useDiscardReleaseDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (projectUid: string) => discardReleaseDraft(projectUid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
    },
  })
}

export function usePublishRelease() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; input: PublishReleaseInput }) =>
      publishRelease(args.projectUid, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useUpdatePublishedRelease() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; input: UpdatePublishedReleaseInput }) =>
      updatePublishedRelease(args.projectUid, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

/** A project's checks; keyed under "tasks" so task status changes refresh what is outstanding. */
export function useChecks(projectUid: string, enabled = true) {
  return useQuery({
    queryKey: ["tasks", "checks", projectUid] as const,
    queryFn: () => listChecks(projectUid),
    enabled,
  })
}

export function useOutstandingChecks() {
  return useQuery({
    queryKey: ["tasks", "outstandingChecks"] as const,
    queryFn: () => outstandingChecks(),
  })
}

/** Runs a check change and refreshes checks, tasks and the open drawer. */
export function useCheckMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { run: () => Promise<unknown> }) => args.run(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

/** Look-alike tasks for a title; keyed under "tasks" so task changes refresh it. */
export function useSimilarTasks(query: SimilarTasksQuery, enabled = true) {
  return useQuery({
    queryKey: ["tasks", "similar", query] as const,
    queryFn: () => similarTasks(query),
    enabled: enabled && query.title.trim().length > 0,
  })
}

export function useDuplicates(projectUid: string, enabled = true) {
  return useQuery({
    queryKey: ["tasks", "duplicates", projectUid] as const,
    queryFn: () => findDuplicates(projectUid),
    enabled,
  })
}

export function useDismissDuplicate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { idOrAlias: string; otherId: string; projectUid: string | null }) =>
      dismissDuplicate(args.idOrAlias, args.otherId, args.projectUid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
    },
  })
}

export function useTemplates(projectUid: string | null = null) {
  return useQuery({
    queryKey: queryKeys.templates(projectUid),
    queryFn: () => listTemplates(projectUid),
  })
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (
      input: Pick<CreateTaskInput, "project_uid" | "title"> & Partial<CreateTaskInput>,
    ) => createTask(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

/** Whether the cached copy of a task is parked, so a move can tell when the user just parked it. */
/**
 * A task from any cached task list. Other queries share the "tasks" prefix (similar tasks,
 * duplicates, checks, changelog) so task changes refresh them; only arrays of task records count.
 */
function findCachedTask(
  queryClient: ReturnType<typeof useQueryClient>,
  idOrAlias: string,
  projectUid: string | null | undefined,
): TaskRecord | undefined {
  const wanted = idOrAlias.toLowerCase()
  for (const [, data] of queryClient.getQueriesData<unknown>({ queryKey: ["tasks"] })) {
    if (!Array.isArray(data)) {
      continue
    }
    const match = (data as TaskRecord[]).find(
      (rec) =>
        typeof rec?.internal_uid === "string" &&
        (!projectUid || rec.project_uid === projectUid) &&
        (rec.task.id.toLowerCase() === wanted ||
          rec.task.aliases.some((alias) => alias.toLowerCase() === wanted)),
    )
    if (match) {
      return match
    }
  }
  return undefined
}

function wasCachedParked(
  queryClient: ReturnType<typeof useQueryClient>,
  idOrAlias: string,
  projectUid: string | null | undefined,
): boolean {
  return findCachedTask(queryClient, idOrAlias, projectUid)?.status_group === "parked"
}

/**
 * Whether a move to `statusId` may go ahead: moving an ongoing task into Done, or any task while
 * linked manual checks are outstanding, asks first (and never blocks). Other moves pass at once.
 */
async function passesDoneGate(
  queryClient: ReturnType<typeof useQueryClient>,
  idOrAlias: string,
  projectUid: string | null | undefined,
  statusId: string,
  skipChecks = false,
): Promise<boolean> {
  const cached = findCachedTask(queryClient, idOrAlias, projectUid)
  const uid = projectUid ?? cached?.project_uid
  const projects = queryClient.getQueryData<ProjectSummary[]>(queryKeys.projects) ?? []
  const project = projects.find((p) => p.uid === uid)
  const group = project?.config.statuses.find(
    (status) => status.id.toLowerCase() === statusId.toLowerCase(),
  )?.group
  if (group !== "done") {
    return true
  }
  // The stored task decides, not the cache: a board drag has already moved it optimistically.
  const detail = await getTaskDetail(idOrAlias, uid ?? null)
  if (detail.record.status_group === "done") {
    return true
  }
  const task = {
    projectUid: detail.record.project_uid,
    taskId: detail.record.task.id,
    taskTitle: detail.record.task.title,
  }
  if (
    isOngoing(detail.record.task.labels) &&
    !(await askDoneGate({ ...task, checks: [], isOngoing: true }))
  ) {
    return false
  }
  if (skipChecks) {
    return true
  }
  const outstanding = (detail.checks ?? []).filter((check) => check.outstanding)
  if (outstanding.length === 0) {
    return true
  }
  const projectChecks = await listChecks(detail.record.project_uid).catch(() => [])
  return askDoneGate({
    ...task,
    checks: outstanding.map((status) => {
      const check = projectChecks.find((summary) => summary.check.id === status.check_id)?.check
      return {
        id: status.check_id,
        title: status.title,
        sections: check?.sections ?? null,
        steps: check?.steps ?? "",
        expected: check?.expected ?? "",
      }
    }),
  })
}

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (args: {
      idOrAlias: string
      projectUid?: string | null
      input: Partial<UpdateTaskInput>
      /** The caller already dealt with the task's outstanding checks. */
      skipCheckGate?: boolean
    }) => {
      if (
        args.input.status &&
        !(await passesDoneGate(
          queryClient,
          args.idOrAlias,
          args.projectUid,
          args.input.status,
          args.skipCheckGate,
        ))
      ) {
        void queryClient.invalidateQueries({ queryKey: ["tasks"] })
        return getTask(args.idOrAlias, args.projectUid ?? null)
      }
      return updateTask(args.idOrAlias, args.projectUid ?? null, args.input)
    },
    onMutate: (args) => ({
      wasParked: wasCachedParked(queryClient, args.idOrAlias, args.projectUid),
    }),
    onSuccess: (record, args, context) => {
      if (args.input.status && record.status_group === "parked" && !context?.wasParked) {
        announceTaskParked(record)
      }
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useReorderTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: ReorderTaskInput) => {
      if (
        !(await passesDoneGate(queryClient, input.task_id, input.project_uid, input.target_status))
      ) {
        void queryClient.invalidateQueries({ queryKey: ["tasks"] })
        return []
      }
      return reorderTask(input)
    },
    onMutate: (input) => ({
      wasParked: wasCachedParked(queryClient, input.task_id, input.project_uid),
    }),
    onSuccess: (records, input, context) => {
      const moved = records.find((rec) => rec.task.id === input.task_id)
      if (moved?.status_group === "parked" && !context?.wasParked) {
        announceTaskParked(moved)
      }
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useAddDeferralNote() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { idOrAlias: string; projectUid: string; input: DeferralNoteInput }) =>
      addDeferralNote(args.idOrAlias, args.projectUid, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
    },
  })
}

export function useAddComment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      idOrAlias: string
      projectUid?: string | null
      input: AddCommentInput
    }) => addComment(args.idOrAlias, args.projectUid ?? null, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
    },
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { idOrAlias: string; projectUid?: string | null; deleteFiles?: boolean }) =>
      deleteTask(args.idOrAlias, args.projectUid ?? null, args.deleteFiles ?? false),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

/** Links, creates, unlinks or relinks a task's files; every change refreshes the task and its detail. */
export function useTaskFileMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { run: () => Promise<TaskRecord> }) => args.run(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
    },
  })
}

export function useMoveTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: MoveTaskInput) => moveTask(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useScanWatchedRoots() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: scanWatchedRoots,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.legacyTasks })
      void queryClient.invalidateQueries({ queryKey: ["projectFolderIcon"] })
    },
  })
}

export function useInitProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      rootPath: string
      name: string
      prefix: string
      templateUid?: string | null
    }) => initProject(args.rootPath, args.name, args.prefix, args.templateUid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
    },
  })
}

export function useAddWatchedRoot() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (rootPath: string) => addWatchedRoot(rootPath),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function usePinProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (rootPath: string) => pinProject(rootPath),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useRemoveProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (projectUid: string) => removeProject(projectUid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
    },
  })
}

export function useBuiltinTaxonomy() {
  return useQuery({
    queryKey: ["builtinTaxonomy"],
    queryFn: builtinTaxonomy,
    staleTime: Infinity,
  })
}

export function useInheritanceReview(projectUid: string, enabled: boolean) {
  return useQuery({
    queryKey: ["inheritanceReview", projectUid],
    queryFn: () => inheritanceReview(projectUid),
    enabled,
  })
}

export function useApplyInheritanceReview() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; choices: Record<string, ReviewChoice> }) =>
      applyInheritanceReview(args.projectUid, args.choices),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["inheritanceReview"] })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
    },
  })
}

export function useAgentsMdPreview(projectUid: string, enabled = true) {
  return useQuery({
    queryKey: ["agentsMd", projectUid],
    queryFn: () => previewAgentsMd(projectUid),
    enabled,
  })
}

export function useWriteAgentsMd() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; agentNotes?: string }) =>
      writeAgentsMd(args.projectUid, args.agentNotes),
    onSuccess: (_, { agentNotes }) => {
      // Also refreshes the all-projects check in Settings.
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
      if (agentNotes !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      }
    },
  })
}

/** Every project's AGENTS.md state; checked again whenever a view showing it mounts. */
export function useAgentsMdStatusAll(enabled = true) {
  return useQuery({
    queryKey: ["agentsMd", "all"],
    queryFn: previewAllAgentsMd,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
  })
}

export function useUpdateAllAgentsMd() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateAllAgentsMd,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useLinkClaudeMd() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: linkClaudeMd,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["agentsMd"] }),
  })
}

export function useRestoreAgentsMdBackup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: restoreAgentsMdBackup,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["agentsMd"] }),
  })
}

export function useBundledSkillStatus(enabled = true) {
  return useQuery({
    queryKey: ["bundledSkill"],
    queryFn: getBundledSkillStatus,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
  })
}

export function useInstallBundledSkill() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      target,
      skillId = null,
    }: {
      target: import("./bindings/SkillTargetId").SkillTargetId
      skillId?: BundledSkillId | null
    }) => installBundledSkill(target, skillId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["bundledSkill"] }),
  })
}

export function useUpdateOutdatedSkills() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (skillId?: BundledSkillId | null) => updateOutdatedSkills(skillId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["bundledSkill"] }),
  })
}

export function useRestoreSkillBackup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      target,
      skillId,
    }: {
      target: import("./bindings/SkillTargetId").SkillTargetId
      skillId: BundledSkillId
    }) => restoreSkillBackup(target, skillId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["bundledSkill"] }),
  })
}

export function useCliPathStatus() {
  return useQuery({ queryKey: ["cliPath"], queryFn: cliPathStatus })
}

/** Read when shown, never in the background: it runs the command line to ask its version. */
export function useCliHealth() {
  return useQuery({
    queryKey: ["cliHealth"],
    queryFn: getCliHealth,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
}

export function useAddCliToPath() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: addCliToPath,
    onSuccess: (status) => queryClient.setQueryData(["cliPath"], status),
  })
}

export function useSetProjectArchived() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectUid, archived }: { projectUid: string; archived: boolean }) =>
      setProjectArchived(projectUid, archived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
    },
  })
}

export function useUpdateProjectConfig() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; config: ProjectConfig }) =>
      updateProjectConfig(args.projectUid, args.config),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["projectFileIcon"] })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
      // Agent notes are part of the AGENTS.md section.
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
    },
  })
}

/** The check templates a project can use, global ones first; without a project, only those. */
export function useCheckTemplates(projectUid?: string): CheckTemplate[] {
  const { data: settings } = useSettings()
  const boards = useBoards()
  return useMemo(
    () => [
      ...(settings?.check_templates ?? []),
      ...(boards.find((project) => project.uid === projectUid)?.config.check_templates ?? []),
    ],
    [settings, boards, projectUid],
  )
}

/** Keyed under "tasks", as the checks are, since linking or deleting one changes the counts. */
export function useCheckTemplateUsage() {
  return useQuery({
    queryKey: ["tasks", "checkTemplateUsage"] as const,
    queryFn: () => checkTemplateUsage(),
  })
}

/** Saving or deleting a check template also changes the checks made from it and the task templates. */
export function useCheckTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { run: () => Promise<unknown> }) => args.run(),
    onSuccess: () => {
      for (const queryKey of [
        queryKeys.settings,
        queryKeys.projects,
        ["templates"],
        ["tasks"],
        ["taskDetail"],
      ]) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
  })
}

/** Saving, deleting or unlinking synced tasks changes tasks in several projects at once. */
function useInvalidateSynced() {
  const queryClient = useQueryClient()
  return () => {
    for (const queryKey of [
      queryKeys.settings,
      queryKeys.projects,
      ["tasks"],
      ["readyTasks"],
      ["taskDetail"],
      ["releaseWorkspace"],
    ]) {
      void queryClient.invalidateQueries({ queryKey })
    }
  }
}

export function useSyncedTaskMutation() {
  const onSuccess = useInvalidateSynced()
  return useMutation({
    mutationFn: (args: { run: () => Promise<unknown> }) => args.run(),
    onSuccess,
  })
}

/** Edits to shared fields, one at a time, so a quick second edit never brings back the first's old value. */
let syncedEdits: Promise<unknown> = Promise.resolve()

/** Changes some shared fields from a task, over the template as it is stored at that moment. */
export function useEditSyncedTemplate() {
  const onSuccess = useInvalidateSynced()
  return useMutation({
    mutationFn: (args: { templateId: string; patch: Partial<SyncedTemplate> }) => {
      const edit = syncedEdits.then(async () => {
        const settings = await getSettings()
        const before = settings.synced_templates?.find((item) => item.id === args.templateId)
        if (!before) {
          throw new Error(strings.synced.templateGone)
        }
        await saveSyncedTemplate({ ...before, ...args.patch })
        return before
      })
      syncedEdits = edit.catch(() => undefined)
      return edit
    },
    onSuccess,
  })
}

export function useUpsertGlobalTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (template: Template) => upsertGlobalTemplate(template),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
  })
}

export function useDeleteGlobalTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (templateId: string) => deleteGlobalTemplate(templateId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
  })
}

export function useUpsertProjectTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; template: Template }) =>
      upsertProjectTemplate(args.projectUid, args.template),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
  })
}

export function useDeleteProjectTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; templateId: string }) =>
      deleteProjectTemplate(args.projectUid, args.templateId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
  })
}

export function useSaveSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (settings: AppSettings) => saveSettings(settings),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
    },
  })
}

/** Saves a few settings fields, showing them at once and rolling back if the save fails. */
export function usePatchSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (patch: Partial<AppSettings>) => {
      const current = queryClient.getQueryData<AppSettings>(queryKeys.settings)
      if (!current) {
        throw new Error("Settings are not loaded yet.")
      }
      return saveSettings({ ...current, ...patch })
    },
    onMutate: (patch: Partial<AppSettings>) => {
      const previous = queryClient.getQueryData<AppSettings>(queryKeys.settings)
      if (previous) {
        queryClient.setQueryData<AppSettings>(queryKeys.settings, { ...previous, ...patch })
      }
      return { previous }
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.settings, context.previous)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
    },
  })
}

/** Saves a new project order, showing it at once and rolling back if the save fails. */
export function useReorderProjects() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (projectOrder: string[]) => {
      const current = queryClient.getQueryData<AppSettings>(queryKeys.settings)
      if (!current) {
        throw new Error("Settings are not loaded yet.")
      }
      return saveSettings({ ...current, project_order: projectOrder })
    },
    onMutate: (projectOrder: string[]) => {
      const previous = queryClient.getQueryData<AppSettings>(queryKeys.settings)
      if (previous) {
        queryClient.setQueryData<AppSettings>(queryKeys.settings, {
          ...previous,
          project_order: projectOrder,
        })
      }
      return { previous }
    },
    onError: (_error, _order, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.settings, context.previous)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
    },
  })
}

export function useSubprojectDeletePreview(
  projectUid: string,
  subprojectId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["projects", "subprojectDeletePreview", projectUid, subprojectId] as const,
    queryFn: () => previewDeleteSubproject(projectUid, subprojectId),
    enabled,
  })
}

export function useDeleteSubproject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; input: DeleteSubprojectInput }) =>
      deleteSubproject(args.projectUid, args.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["projectFileIcon"] })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
  })
}

export function useRelinkProjectPath() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; newPath: string }) =>
      relinkProjectPath(args.projectUid, args.newPath),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["projectFileIcon"] })
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.legacyTasks })
      void queryClient.invalidateQueries({ queryKey: ["smartRelink"] })
    },
  })
}

export function usePreviewSmartRelink(
  scanRoot: string | null,
  onlyMissing: boolean,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.smartRelink(scanRoot, onlyMissing),
    queryFn: () => previewSmartRelink(scanRoot, onlyMissing),
    enabled,
  })
}

export function useApplySmartRelink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (items: ApplySmartRelinkItem[]) => applySmartRelink(items),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["projectFileIcon"] })
      void queryClient.invalidateQueries({ queryKey: ["agentsMd"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.legacyTasks })
      void queryClient.invalidateQueries({ queryKey: ["smartRelink"] })
    },
  })
}

export function useInspectLegacyTasksFolders(enabled = true) {
  return useQuery({
    queryKey: queryKeys.legacyTasks,
    queryFn: inspectLegacyTasksFolders,
    enabled,
  })
}

export function useRemoveLegacyTasksFolders() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => removeLegacyTasksFolders(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.legacyTasks })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

/** The Windows icon of a project's folder, read again now and then so it follows a change. */
export function useProjectFolderIcon(projectUid: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.projectFolderIcon(projectUid ?? ""),
    queryFn: () => getProjectFolderIcon(projectUid as string),
    enabled: Boolean(projectUid && enabled),
    staleTime: 60_000,
  })
}

/** Reads folder icons again: one project's, or everyone's. */
export function useRescanFolderIcons() {
  const queryClient = useQueryClient()
  return useCallback(
    (projectUid?: string) =>
      queryClient.invalidateQueries({
        queryKey: projectUid ? queryKeys.projectFolderIcon(projectUid) : ["projectFolderIcon"],
      }),
    [queryClient],
  )
}

export function useProjectFileIcon(
  projectUid: string | null | undefined,
  icon: string | null | undefined,
) {
  const valid = Boolean(projectUid && isFileIcon(icon))
  return useQuery({
    queryKey: queryKeys.projectFileIcon(projectUid ?? "", icon ?? ""),
    queryFn: () => resolveProjectFileIcon(projectUid as string, icon as string),
    enabled: valid,
    staleTime: 60_000,
  })
}

export function useDiscoveredProjectIcons(
  projectUid: string | null | undefined,
  subprojectFolder: string | null | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.discoveredProjectIcons(projectUid ?? "", subprojectFolder ?? null),
    queryFn: () => discoverProjectIcons(projectUid as string, subprojectFolder ?? null),
    enabled: Boolean(projectUid && enabled),
    staleTime: 15_000,
  })
}

export function useImportProjectIcon() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      projectUid: string
      subprojectId: string | null
      sourcePath: string
    }) => importProjectIcon(args.projectUid, args.subprojectId, args.sourcePath),
    onSuccess: (result, vars) => {
      queryClient.setQueryData(queryKeys.projectFileIcon(vars.projectUid, result.icon), {
        icon: result.icon,
        relative_path: result.relative_path,
        exists: true,
        data_url: result.data_url,
      })
    },
  })
}

export function useBackupStatus() {
  return useQuery({
    queryKey: queryKeys.backupStatus,
    queryFn: getBackupStatus,
  })
}

export function useUpdateBackupSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateBackupSettingsInput) => updateBackupSettings(input),
    onSuccess: (status) => {
      queryClient.setQueryData(queryKeys.backupStatus, status)
      void queryClient.invalidateQueries({ queryKey: ["restorePoints"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
    },
  })
}

export function useRunBackupNow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => runBackupNow(),
    onSuccess: (report) => {
      queryClient.setQueryData(queryKeys.backupStatus, report.status)
      void queryClient.invalidateQueries({ queryKey: ["restorePoints"] })
    },
  })
}

export function useInspectRestorePoints(sourceFolder: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.restorePoints(sourceFolder),
    queryFn: () => inspectRestorePoints(sourceFolder),
    enabled,
  })
}

export function useRestoreBackup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: RestoreBackupInput) => restoreBackup(input),
    onSuccess: (report) => {
      queryClient.setQueryData(queryKeys.backupStatus, report.status)
      void queryClient.invalidateQueries()
    },
  })
}

export function useResolveBackupConflict() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (resolution: BackupConflictResolution) => resolveBackupConflict(resolution),
    onSuccess: (status) => {
      queryClient.setQueryData(queryKeys.backupStatus, status)
      void queryClient.invalidateQueries()
    },
  })
}

export function useKomaEventSync(
  onWatchEvent?: (event: WatchEvent) => void,
  onTrayNewTask?: () => void,
): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    let active = true
    let cleanup = () => {}

    const invalidateAllWork = (event: WatchEvent) => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: ["releaseWorkspace"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      onWatchEvent?.(event)
    }

    void subscribeKomaEvents({
      onTasksChanged: invalidateAllWork,
      onProjectsChanged: (event) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
        void queryClient.invalidateQueries({ queryKey: ["projectFileIcon"] })
        void queryClient.invalidateQueries({ queryKey: ["templates"] })
        onWatchEvent?.(event)
      },
      onBackupStatusChanged: () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.backupStatus })
        void queryClient.invalidateQueries({ queryKey: ["restorePoints"] })
      },
      onTrayNewTask,
    }).then((unlisten) => {
      if (active) {
        cleanup = unlisten
      } else {
        unlisten()
      }
    })

    return () => {
      active = false
      cleanup()
    }
  }, [queryClient, onWatchEvent, onTrayNewTask])
}
