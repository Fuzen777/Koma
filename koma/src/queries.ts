import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ChangelogRange } from "./bindings/ChangelogRange"
import type { SimilarTasksQuery } from "./bindings/SimilarTasksQuery"
import type { ReviewChoice } from "./bindings/ReviewChoice"
import type { AddCommentInput } from "./bindings/AddCommentInput"
import type { DeferralNoteInput } from "./bindings/DeferralNoteInput"
import type { AppSettings } from "./bindings/AppSettings"
import type { CreateTaskInput } from "./bindings/CreateTaskInput"
import type { MoveTaskInput } from "./bindings/MoveTaskInput"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ProjectSyncDirection } from "./bindings/ProjectSyncDirection"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { TaskFilter } from "./bindings/TaskFilter"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { TaskSyncResolution } from "./bindings/TaskSyncResolution"
import type { Template } from "./bindings/Template"
import type { UpdateTaskInput } from "./bindings/UpdateTaskInput"
import type { WatchEvent } from "./bindings/WatchEvent"
import {
  addComment,
  changelogPreview,
  dismissDuplicate,
  projectVersion,
  publishChangelog,
  findDuplicates,
  similarTasks,
  addDeferralNote,
  addWatchedRoot,
  createTask,
  deleteGlobalTemplate,
  deleteProjectTemplate,
  deleteTask,
  getAppMeta,
  getSettings,
  getTaskDetail,
  initProject,
  listProjectsSummary,
  listTasks,
  listTemplates,
  moveTask,
  pinProject,
  readyTasks,
  removeProject,
  setProjectArchived,
  previewAgentsMd,
  builtinTaxonomy,
  inheritanceReview,
  applyInheritanceReview,
  writeAgentsMd,
  reorderTask,
  resolveProjectSync,
  resolveTaskSync,
  saveSettings,
  scanProjectSync,
  scanWatchedRoots,
  subscribeKomaEvents,
  syncStatusAll,
  updateProjectConfig,
  updateTask,
  upsertGlobalTemplate,
  upsertProjectTemplate,
} from "./api"
import { announceTaskParked } from "./deferral"

export const queryKeys = {
  appMeta: ["appMeta"] as const,
  settings: ["settings"] as const,
  projects: ["projects"] as const,
  tasks: (filter?: Partial<TaskFilter>) => ["tasks", filter ?? {}] as const,
  readyTasks: (projectUid: string | null = null) => ["readyTasks", projectUid] as const,
  taskDetail: (idOrAlias: string, projectUid: string | null = null) =>
    ["taskDetail", idOrAlias, projectUid] as const,
  templates: (projectUid: string | null = null) => ["templates", projectUid] as const,
  syncStatusAll: ["syncStatusAll"] as const,
  projectSyncStatus: (projectUid: string) => ["projectSyncStatus", projectUid] as const,
}

export function useAppMeta() {
  return useQuery({
    queryKey: queryKeys.appMeta,
    queryFn: getAppMeta,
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

export function useSyncStatusAll() {
  return useQuery({
    queryKey: queryKeys.syncStatusAll,
    queryFn: syncStatusAll,
  })
}

export function useProjectSyncStatus(projectUid: string | null) {
  return useQuery({
    queryKey: queryKeys.projectSyncStatus(projectUid ?? ""),
    queryFn: () => scanProjectSync(projectUid ?? ""),
    enabled: Boolean(projectUid),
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

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      idOrAlias: string
      projectUid?: string | null
      input: Partial<UpdateTaskInput>
    }) => updateTask(args.idOrAlias, args.projectUid ?? null, args.input),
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useReorderTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ReorderTaskInput) => reorderTask(input),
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.syncStatusAll })
    },
  })
}

export function useInitProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { rootPath: string; name: string; prefix: string }) =>
      initProject(args.rootPath, args.name, args.prefix),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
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
    mutationFn: (projectUid: string) => writeAgentsMd(projectUid),
    onSuccess: (_, projectUid) => {
      void queryClient.invalidateQueries({ queryKey: ["agentsMd", projectUid] })
    },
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
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["templates"] })
    },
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
    },
  })
}

export function useResolveTaskSync() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      projectUid: string
      taskId: string
      resolution: TaskSyncResolution
    }) => resolveTaskSync(args.projectUid, args.taskId, args.resolution),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.syncStatusAll })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.projectSyncStatus(vars.projectUid),
      })
    },
  })
}

export function useResolveProjectSync() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { projectUid: string; direction: ProjectSyncDirection }) =>
      resolveProjectSync(args.projectUid, args.direction),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.syncStatusAll })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.projectSyncStatus(vars.projectUid),
      })
    },
  })
}

export function useKomaEventSync(onWatchEvent?: (event: WatchEvent) => void): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    let active = true
    let cleanup = () => {}

    const invalidateAllWork = (event: WatchEvent) => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["readyTasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: queryKeys.syncStatusAll })
      if (event.project_uid) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.projectSyncStatus(event.project_uid),
        })
      }
      onWatchEvent?.(event)
    }

    void subscribeKomaEvents({
      onTasksChanged: invalidateAllWork,
      onDivergenceChanged: invalidateAllWork,
      onProjectsChanged: (event) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
        void queryClient.invalidateQueries({ queryKey: ["templates"] })
        onWatchEvent?.(event)
      },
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
  }, [queryClient, onWatchEvent])
}
