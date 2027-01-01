import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { open as openDialog } from "@tauri-apps/plugin-dialog"
import { openUrl } from "@tauri-apps/plugin-opener"
import type { GitAction } from "./bindings/GitAction"
import type { GitRepository } from "./bindings/GitRepository"
import type { GitStatus } from "./bindings/GitStatus"
import type { ReviewChoice } from "./bindings/ReviewChoice"
import type { InheritanceDifference } from "./bindings/InheritanceDifference"
import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { AddTaskFileInput } from "./bindings/AddTaskFileInput"
import type { ChangelogPreview } from "./bindings/ChangelogPreview"
import type { Check } from "./bindings/Check"
import type { GhStatus } from "./bindings/GhStatus"
import type { GithubSyncReport } from "./bindings/GithubSyncReport"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { CreateCheckInput } from "./bindings/CreateCheckInput"
import type { UpdateCheckInput } from "./bindings/UpdateCheckInput"
import type { ImportChecksResult } from "./bindings/ImportChecksResult"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { RecordRunInput } from "./bindings/RecordRunInput"
import type { ChangelogRange } from "./bindings/ChangelogRange"
import type { DetectedVersion } from "./bindings/DetectedVersion"
import type { AgentsMdPreview } from "./bindings/AgentsMdPreview"
import type { AgentsMdStatus } from "./bindings/AgentsMdStatus"
import type { BundledSkillId } from "./bindings/BundledSkillId"
import type { BundledSkillOverview } from "./bindings/BundledSkillOverview"
import type { SkillTargetId } from "./bindings/SkillTargetId"
import type { SkillTargetStatus } from "./bindings/SkillTargetStatus"
import type { CliHealth } from "./bindings/CliHealth"
import type { CliPathStatus } from "./bindings/CliPathStatus"
import type { DuplicatePair } from "./bindings/DuplicatePair"
import type { SimilarTask } from "./bindings/SimilarTask"
import type { SimilarTasksQuery } from "./bindings/SimilarTasksQuery"
import type { AddCommentInput } from "./bindings/AddCommentInput"
import type { DeferralNoteInput } from "./bindings/DeferralNoteInput"
import type { AppMeta } from "./bindings/AppMeta"
import type { AppSettings } from "./bindings/AppSettings"
import type { CreateTaskInput } from "./bindings/CreateTaskInput"
import type { DeleteSubprojectInput } from "./bindings/DeleteSubprojectInput"
import type { DeleteSubprojectResult } from "./bindings/DeleteSubprojectResult"
import type { MoveTaskInput } from "./bindings/MoveTaskInput"
import type { MoveTaskResult } from "./bindings/MoveTaskResult"
import type { NotifySignal } from "./bindings/NotifySignal"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { DiscoveredIconCandidate } from "./bindings/DiscoveredIconCandidate"
import type { ImportProjectIconResult } from "./bindings/ImportProjectIconResult"
import type { ResolvedFileIcon } from "./bindings/ResolvedFileIcon"
import type { PublishReleaseInput } from "./bindings/PublishReleaseInput"
import type { PublishReleaseResult } from "./bindings/PublishReleaseResult"
import type { ReleaseKind } from "./bindings/ReleaseKind"
import type { ReleaseRecord } from "./bindings/ReleaseRecord"
import type { ReleaseWorkspace } from "./bindings/ReleaseWorkspace"
import type { SaveReleaseDraftInput } from "./bindings/SaveReleaseDraftInput"
import type { UpdatePublishedReleaseInput } from "./bindings/UpdatePublishedReleaseInput"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SubprojectDeletePreview } from "./bindings/SubprojectDeletePreview"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { TaskDetail } from "./bindings/TaskDetail"
import type { TaskFilePreview } from "./bindings/TaskFilePreview"
import type { TaskFilter } from "./bindings/TaskFilter"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { CheckTemplate } from "./bindings/CheckTemplate"
import type { SyncedLinkPreview } from "./bindings/SyncedLinkPreview"
import type { SyncedTaskLink } from "./bindings/SyncedTaskLink"
import type { SyncedTemplate } from "./bindings/SyncedTemplate"
import type { Template } from "./bindings/Template"
import type { UpdateMode } from "./bindings/UpdateMode"
import type { UpdateTaskInput } from "./bindings/UpdateTaskInput"
import type { WatchEvent } from "./bindings/WatchEvent"
import type { BackupConflictResolution } from "./bindings/BackupConflictResolution"
import type { BackupRunReport } from "./bindings/BackupRunReport"
import type { BackupStatus } from "./bindings/BackupStatus"
import type { RestoreBackupInput } from "./bindings/RestoreBackupInput"
import type { RestoreBackupReport } from "./bindings/RestoreBackupReport"
import type { RestoreInspection } from "./bindings/RestoreInspection"
import type { UpdateBackupSettingsInput } from "./bindings/UpdateBackupSettingsInput"
import type { ApplySmartRelinkItem } from "./bindings/ApplySmartRelinkItem"
import type { ApplySmartRelinkResult } from "./bindings/ApplySmartRelinkResult"
import type { LegacyTasksSummary } from "./bindings/LegacyTasksSummary"
import type { RemoveLegacyTasksResult } from "./bindings/RemoveLegacyTasksResult"
import type { SmartRelinkCandidate } from "./bindings/SmartRelinkCandidate"
import {
  standInAddComment,
  standInCleanupUnusedProjectIcons,
  standInDiscoverProjectIcons,
  standInImportProjectIcon,
  standInProjectFolderIcon,
  standInResolveProjectFileIcon,
  standInAddDeferralNote,
  standInAddTaskFile,
  standInChangelogPreview,
  standInDiscardReleaseDraft,
  standInPublishRelease,
  standInReleaseWorkspace,
  standInSaveReleaseDraft,
  standInUpdatePublishedRelease,
  standInCreateCheck,
  standInUpdateCheck,
  standInGithubPostComment,
  standInGithubPublish,
  standInDeleteCheck,
  standInLinkCheck,
  standInListChecks,
  standInOutstandingChecks,
  standInRecordCheckRun,
  standInDismissDuplicate,
  standInFindDuplicates,
  standInSimilarTasks,
  standInRemoveTaskFile,
  standInRelinkTaskFile,
  standInReadTaskFilePreview,
  standInAddWatchedRoot,
  standInAppChangelog,
  standInAppMeta,
  standInCreateTask,
  standInDeleteSubproject,
  standInDeleteTask,
  standInGetSettings,
  standInGetTask,
  standInGetTaskDetail,
  standInAddTemplateTasks,
  standInCreateTemplateProject,
  standInInitProject,
  standInListTemplateProjects,
  standInSaveAsTemplateProject,
  standInListProjects,
  standInListTasks,
  standInCheckTemplateUsage,
  standInDeleteCheckTemplate,
  standInSaveCheckTemplate,
  standInDeleteSyncedTemplate,
  standInPreviewSyncedLinks,
  standInSaveSyncedTemplate,
  standInUnlinkSyncedTask,
  standInListTemplates,
  standInMoveTask,
  standInPinProject,
  standInPreviewDeleteSubproject,
  standInReadyTasks,
  standInRemoveProject,
  standInSetProjectArchived,
  standInPreviewAgentsMd,
  standInLinkClaudeMd,
  standInPreviewAllAgentsMd,
  standInRestoreAgentsMdBackup,
  standInUpdateAllAgentsMd,
  standInBundledSkillStatus,
  standInInstallBundledSkill,
  standInUpdateOutdatedSkills,
  standInRestoreSkillBackup,
  standInCliHealth,
  standInCliPathStatus,
  standInAddCliToPath,
  standInBuiltinTaxonomy,
  standInInheritanceReview,
  standInApplyInheritanceReview,
  standInWriteAgentsMd,
  standInReorderTask,
  standInGitAction,
  standInGitRepositories,
  standInSaveSettings,
  standInUpdateProjectConfig,
  standInUpdateTask,
  standInGetBackupStatus,
  standInUpdateBackupSettings,
  standInRunBackupNow,
  standInInspectRestorePoints,
  standInRestoreBackup,
  standInResolveBackupConflict,
  standInRelinkProjectPath,
  standInPreviewSmartRelink,
  standInApplySmartRelink,
  standInInspectLegacyTasksFolders,
  standInRemoveLegacyTasksFolders,
} from "./standIns"

export const EVENT_TASKS_CHANGED = "koma://tasks-changed"
export const EVENT_PROJECTS_CHANGED = "koma://projects-changed"
export const EVENT_TRAY_NEW_TASK = "koma://tray-new-task"
export const EVENT_THEME_CHANGED = "koma://theme-changed"
export const EVENT_WORK_CYCLE_NOTIFY = "koma://work-cycle-notify"
export const EVENT_WORK_CYCLE_MISSED = "koma://work-cycle-missed"
export const EVENT_PLAY_COMPLETION_CHIME = "koma://play-completion-chime"
export const EVENT_BACKUP_STATUS_CHANGED = "koma://backup-status-changed"

export interface WorkCycleNotificationEvent {
  signal: NotifySignal
  play_sound: boolean
}

export interface KomaEventHandlers {
  onTasksChanged?: (event: WatchEvent) => void
  onProjectsChanged?: (event: WatchEvent) => void
  onTrayNewTask?: () => void
  onWorkCycleNotify?: (event: WorkCycleNotificationEvent) => void
  onWorkCycleMissed?: (signal: NotifySignal) => void
  onPlayCompletionChime?: () => void
  onBackupStatusChanged?: () => void
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

function buildTaskFilter(partial?: Partial<TaskFilter>): TaskFilter {
  return {
    project_uid: partial?.project_uid ?? null,
    status: partial?.status ?? null,
    group: partial?.group ?? null,
    type: partial?.type ?? null,
    label: partial?.label ?? null,
    quick_win_only: partial?.quick_win_only ?? null,
    min_priority: partial?.min_priority ?? null,
    search: partial?.search ?? null,
    include_archived: partial?.include_archived ?? null,
    limit: partial?.limit ?? null,
  }
}

export function formatApiError(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === "string") {
    return error
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return (error as { message: string }).message
  }
  return "An unexpected workspace error occurred."
}

/** Persists global `update_mode` (`manual`, `notify`, `download`, `auto`). */
export async function saveUpdateMode(mode: UpdateMode): Promise<void> {
  if (!isTauri()) return
  await invoke("save_update_mode", { mode })
}

/** Opens Koma's active data folder in File Explorer. */
export async function openDataFolder(): Promise<void> {
  if (!isTauri()) return
  await invoke("open_data_folder")
}

/** Restarts Koma to move its data folder between local `data\` and Windows AppData. */
export async function moveDataLocation(toLocal: boolean): Promise<void> {
  if (!isTauri()) return
  await invoke("move_data_location", { toLocal })
}

/** GitHub release page URL for a given Koma version. */
export function releasePageOf(version: string): string {
  const clean = version.replace(/^v/i, "").trim()
  return `https://github.com/Fuzen777/Koma/releases/tag/v${clean}`
}

export async function getAppMeta(): Promise<AppMeta> {
  if (!isTauri()) {
    return standInAppMeta()
  }
  return invoke<AppMeta>("get_app_meta")
}

export async function getAppChangelog(): Promise<string> {
  if (!isTauri()) {
    return standInAppChangelog()
  }
  return invoke<string>("get_app_changelog")
}

export async function isDevBuild(): Promise<boolean> {
  return isTauri() ? invoke<boolean>("is_dev_build") : false
}

export async function getSettings(): Promise<AppSettings> {
  if (!isTauri()) {
    return standInGetSettings()
  }
  return invoke<AppSettings>("get_settings")
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  if (!isTauri()) {
    return standInSaveSettings(settings)
  }
  return invoke<AppSettings>("save_settings", { settings })
}

export async function sendTestNotification(): Promise<void> {
  if (!isTauri()) return
  await invoke("send_test_notification")
}

export async function takePendingStartupSignals(): Promise<NotifySignal[]> {
  if (!isTauri()) return []
  return invoke<NotifySignal[]>("take_pending_startup_signals")
}

export async function onThemeChanged(
  handler: (theme: import("./bindings/ThemeMode").ThemeMode) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  const { listen } = await import("@tauri-apps/api/event")
  return listen<import("./bindings/ThemeMode").ThemeMode>(EVENT_THEME_CHANGED, (event) => {
    handler(event.payload)
  })
}

export async function listProjectsSummary(): Promise<ProjectSummary[]> {
  if (!isTauri()) {
    return standInListProjects()
  }
  return invoke<ProjectSummary[]>("list_projects_summary")
}

export async function initProject(
  rootPath: string,
  name: string,
  prefix: string,
  /** Project template the new project starts as a copy of. */
  templateUid: string | null = null,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInInitProject(rootPath, name, prefix, templateUid)
  }
  return invoke<ProjectSummary>("init_project", { rootPath, name, prefix, templateUid })
}

/** Project templates: boards that new projects are copied from, in no other listing. */
export async function listTemplateProjects(): Promise<ProjectSummary[]> {
  if (!isTauri()) {
    return standInListTemplateProjects()
  }
  return invoke<ProjectSummary[]>("list_template_projects")
}

export async function createTemplateProject(name: string): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInCreateTemplateProject(name)
  }
  return invoke<ProjectSummary>("create_template_project", { name })
}

/** Makes a template from a project's settings and the tasks named in `taskIds`. */
export async function saveAsTemplateProject(
  projectUid: string,
  name: string,
  taskIds: string[],
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInSaveAsTemplateProject(projectUid, name, taskIds)
  }
  return invoke<ProjectSummary>("save_as_template_project", { projectUid, name, taskIds })
}

/** Copies tasks of a template into a project. Returns the IDs of the copies. */
export async function addTemplateTasks(
  templateUid: string,
  projectUid: string,
  taskIds: string[],
): Promise<string[]> {
  if (!isTauri()) {
    return standInAddTemplateTasks(templateUid, projectUid, taskIds)
  }
  return invoke<string[]>("add_template_tasks", { templateUid, projectUid, taskIds })
}

/** Deletes a template with its tasks and files. Projects made from it keep everything. */
export async function deleteTemplateProject(templateUid: string): Promise<void> {
  if (!isTauri()) {
    standInRemoveProject(templateUid)
    return
  }
  await invoke<void>("delete_template_project", { templateUid })
}

export async function addWatchedRoot(rootPath: string): Promise<ProjectSummary[]> {
  if (!isTauri()) {
    return standInAddWatchedRoot(rootPath)
  }
  return invoke<ProjectSummary[]>("add_watched_root", { rootPath })
}

export async function pinProject(rootPath: string): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInPinProject(rootPath)
  }
  return invoke<ProjectSummary>("pin_project", { rootPath })
}

export async function removeProject(projectUid: string): Promise<boolean> {
  if (!isTauri()) {
    return standInRemoveProject(projectUid)
  }
  return invoke<boolean>("remove_project", { projectUid })
}

export async function builtinTaxonomy(): Promise<GlobalTaxonomy> {
  if (!isTauri()) {
    return standInBuiltinTaxonomy()
  }
  return invoke<GlobalTaxonomy>("builtin_taxonomy")
}

export async function inheritanceReview(projectUid: string): Promise<InheritanceDifference[]> {
  if (!isTauri()) {
    return standInInheritanceReview(projectUid)
  }
  return invoke<InheritanceDifference[]>("inheritance_review", { projectUid })
}

export async function applyInheritanceReview(
  projectUid: string,
  choices: Record<string, ReviewChoice>,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInApplyInheritanceReview(projectUid, choices)
  }
  return invoke<ProjectSummary>("apply_inheritance_review", { projectUid, choices })
}

export async function previewAgentsMd(projectUid: string): Promise<AgentsMdPreview> {
  if (!isTauri()) {
    return standInPreviewAgentsMd(projectUid)
  }
  return invoke<AgentsMdPreview>("preview_agents_md", { projectUid })
}

/** Checks every project's AGENTS.md, off the UI thread. */
export async function previewAllAgentsMd(): Promise<AgentsMdStatus[]> {
  if (!isTauri()) {
    return standInPreviewAllAgentsMd()
  }
  return invoke<AgentsMdStatus[]>("preview_all_agents_md")
}

/** Refreshes every out-of-date Koma section, backing up each file first. */
export async function updateAllAgentsMd(): Promise<AgentsMdStatus[]> {
  if (!isTauri()) {
    return standInUpdateAllAgentsMd()
  }
  return invoke<AgentsMdStatus[]>("update_all_agents_md")
}

export async function restoreAgentsMdBackup(projectUid: string): Promise<AgentsMdPreview> {
  if (!isTauri()) {
    return standInRestoreAgentsMdBackup(projectUid)
  }
  return invoke<AgentsMdPreview>("restore_agents_md_backup", { projectUid })
}

/** Adds `@AGENTS.md` to the project's CLAUDE.md so Claude Code reads Koma's section. */
export async function linkClaudeMd(projectUid: string): Promise<AgentsMdPreview> {
  if (!isTauri()) {
    return standInLinkClaudeMd(projectUid)
  }
  return invoke<AgentsMdPreview>("link_claude_md", { projectUid })
}

export async function openAgentsMdBackup(projectUid: string): Promise<void> {
  if (!isTauri()) {
    console.info(`Open AGENTS.md backup of ${projectUid}`)
    return
  }
  await invoke<void>("open_agents_md_backup", { projectUid })
}

export async function getBundledSkillStatus(): Promise<BundledSkillOverview> {
  if (!isTauri()) {
    return standInBundledSkillStatus()
  }
  return invoke<BundledSkillOverview>("bundled_skill_status")
}

export async function installBundledSkill(
  target: SkillTargetId,
  skillId?: BundledSkillId | null,
): Promise<SkillTargetStatus> {
  if (!isTauri()) {
    return standInInstallBundledSkill(target, skillId ?? null)
  }
  return invoke<SkillTargetStatus>("install_bundled_skill", {
    target,
    skillId: skillId ?? null,
  })
}

export async function updateOutdatedSkills(
  skillId?: BundledSkillId | null,
): Promise<BundledSkillOverview> {
  if (!isTauri()) {
    return standInUpdateOutdatedSkills(skillId ?? null)
  }
  return invoke<BundledSkillOverview>("update_outdated_skills", {
    skillId: skillId ?? null,
  })
}

export async function restoreSkillBackup(
  target: SkillTargetId,
  skillId: BundledSkillId,
): Promise<SkillTargetStatus> {
  if (!isTauri()) {
    return standInRestoreSkillBackup(target, skillId)
  }
  return invoke<SkillTargetStatus>("restore_skill_backup", { target, skillId })
}

export async function openSkillBackup(
  target: SkillTargetId,
  skillId: BundledSkillId,
): Promise<void> {
  if (!isTauri()) {
    console.info(`Open skill backup for ${skillId} in ${target}`)
    return
  }
  await invoke<void>("open_skill_backup", { target, skillId })
}

/** Writes Koma's section; `agentNotes`, when given, first becomes the project's agent notes. */
export async function writeAgentsMd(
  projectUid: string,
  agentNotes?: string,
): Promise<AgentsMdPreview> {
  if (!isTauri()) {
    return standInWriteAgentsMd(projectUid, agentNotes)
  }
  return invoke<AgentsMdPreview>("write_agents_md", { projectUid, agentNotes: agentNotes ?? null })
}

/** What `koma` runs in a new terminal. */
export async function cliPathStatus(): Promise<CliPathStatus> {
  if (!isTauri()) {
    return standInCliPathStatus()
  }
  return invoke<CliPathStatus>("cli_path_status")
}

/** Whether the installed command line and agents' open sessions are on the app's version. */
export async function getCliHealth(): Promise<CliHealth> {
  if (!isTauri()) {
    return standInCliHealth()
  }
  return invoke<CliHealth>("cli_health")
}

/** Puts Koma's command-line tool first in the user PATH; returns the new status. */
export async function addCliToPath(): Promise<CliPathStatus> {
  if (!isTauri()) {
    return standInAddCliToPath()
  }
  return invoke<CliPathStatus>("add_cli_to_path")
}

export async function setProjectArchived(
  projectUid: string,
  archived: boolean,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInSetProjectArchived(projectUid, archived)
  }
  return invoke<ProjectSummary>("set_project_archived", { projectUid, archived })
}

export async function scanWatchedRoots(): Promise<ProjectSummary[]> {
  if (!isTauri()) {
    return standInListProjects()
  }
  return invoke<ProjectSummary[]>("scan_watched_roots")
}

export async function updateProjectConfig(
  projectUid: string,
  config: ProjectConfig,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInUpdateProjectConfig(projectUid, config)
  }
  return invoke<ProjectSummary>("update_project_config", { projectUid, config })
}

export async function previewDeleteSubproject(
  projectUid: string,
  subprojectId: string,
): Promise<SubprojectDeletePreview> {
  if (!isTauri()) {
    return standInPreviewDeleteSubproject(projectUid, subprojectId)
  }
  return invoke<SubprojectDeletePreview>("preview_delete_subproject", {
    projectUid,
    subprojectId,
  })
}

export async function deleteSubproject(
  projectUid: string,
  input: DeleteSubprojectInput,
): Promise<DeleteSubprojectResult> {
  if (!isTauri()) {
    return standInDeleteSubproject(projectUid, input)
  }
  return invoke<DeleteSubprojectResult>("delete_subproject", { projectUid, input })
}

export async function listTasks(filter?: Partial<TaskFilter>): Promise<TaskRecord[]> {
  const normalized = buildTaskFilter(filter)
  if (!isTauri()) {
    return standInListTasks(normalized)
  }
  return invoke<TaskRecord[]>("list_tasks", { filter: normalized })
}

export async function readyTasks(
  projectUid: string | null = null,
  limit: number | null = null,
): Promise<TaskRecord[]> {
  if (!isTauri()) {
    return standInReadyTasks(projectUid, limit)
  }
  return invoke<TaskRecord[]>("ready_tasks", { projectUid, limit })
}

export async function getTask(
  idOrAlias: string,
  projectUid: string | null = null,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInGetTask(idOrAlias, projectUid)
  }
  return invoke<TaskRecord>("get_task", { idOrAlias, projectUid })
}

export async function getTaskDetail(
  idOrAlias: string,
  projectUid: string | null = null,
): Promise<TaskDetail> {
  if (!isTauri()) {
    return standInGetTaskDetail(idOrAlias, projectUid)
  }
  return invoke<TaskDetail>("get_task_detail", { idOrAlias, projectUid })
}

export async function createTask(
  input: Pick<CreateTaskInput, "project_uid" | "title"> & Partial<CreateTaskInput>,
): Promise<TaskRecord> {
  const payload: CreateTaskInput = {
    project_uid: input.project_uid,
    title: input.title,
    description: input.description ?? null,
    type: input.type ?? null,
    status: input.status ?? null,
    priority: input.priority ?? null,
    labels: input.labels ?? null,
    template_id: input.template_id ?? null,
    parent: input.parent ?? null,
    blocked_by: input.blocked_by ?? null,
    related: input.related,
    effort: input.effort,
    subproject: input.subproject,
    changelog_entry: input.changelog_entry,
    changelog_icon: input.changelog_icon,
    include_in_changelog: input.include_in_changelog,
  }
  if (!isTauri()) {
    return standInCreateTask(payload)
  }
  return invoke<TaskRecord>("create_task", { input: payload })
}

export async function updateTask(
  idOrAlias: string,
  projectUid: string | null,
  partial: Partial<UpdateTaskInput>,
): Promise<TaskRecord> {
  const payload: UpdateTaskInput = {
    title: partial.title ?? null,
    description: partial.description ?? null,
    type: partial.type ?? null,
    status: partial.status ?? null,
    priority: partial.priority ?? null,
    labels: partial.labels ?? null,
    parent: partial.parent,
    blocked_by: partial.blocked_by ?? null,
    related: partial.related,
    add_labels: partial.add_labels,
    remove_labels: partial.remove_labels,
    effort: partial.effort,
    subproject: partial.subproject,
    changelog_entry: partial.changelog_entry,
    changelog_icon: partial.changelog_icon,
    include_in_changelog: partial.include_in_changelog,
    notes: partial.notes,
  }
  if (!isTauri()) {
    return standInUpdateTask(idOrAlias, projectUid, payload)
  }
  return invoke<TaskRecord>("update_task", { idOrAlias, projectUid, input: payload })
}

export async function reorderTask(input: ReorderTaskInput): Promise<TaskRecord[]> {
  if (!isTauri()) {
    return standInReorderTask(input)
  }
  return invoke<TaskRecord[]>("reorder_task", { input })
}

export async function addComment(
  idOrAlias: string,
  projectUid: string | null,
  input: AddCommentInput,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInAddComment(idOrAlias, projectUid, input)
  }
  return invoke<TaskRecord>("add_comment", { idOrAlias, projectUid, input })
}

export async function addDeferralNote(
  idOrAlias: string,
  projectUid: string | null,
  input: DeferralNoteInput,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInAddDeferralNote(idOrAlias, projectUid, input)
  }
  return invoke<TaskRecord>("add_deferral_note", { idOrAlias, projectUid, input })
}

export async function deleteTask(
  idOrAlias: string,
  projectUid: string | null = null,
  deleteFiles = false,
): Promise<void> {
  if (!isTauri()) {
    standInDeleteTask(idOrAlias, projectUid)
    return
  }
  await invoke<void>("delete_task", { idOrAlias, projectUid, deleteFiles })
}

export async function ghStatus(): Promise<GhStatus> {
  if (!isTauri()) {
    return { available: true, message: null }
  }
  return invoke<GhStatus>("gh_status")
}

/** The projects' Git repositories as of their last fetch; contacts no remote. */
export async function getGitRepositories(): Promise<GitRepository[]> {
  if (!isTauri()) {
    return standInGitRepositories()
  }
  return invoke<GitRepository[]>("git_repositories")
}

/** Fetches, pulls, pushes or syncs the repository a project is in. */
export async function gitAction(projectUid: string, action: GitAction): Promise<GitStatus> {
  if (!isTauri()) {
    return standInGitAction(projectUid, action)
  }
  return invoke<GitStatus>("git_action", { projectUid, action })
}

export async function detectGithubRepo(projectUid: string): Promise<string | null> {
  if (!isTauri()) {
    return "Fuzen777/kotodama"
  }
  return invoke<string | null>("detect_github_repo", { projectUid })
}

/** Pulls open issues into Triage and syncs linked tasks both ways. */
export async function githubSync(projectUid: string): Promise<GithubSyncReport> {
  if (!isTauri()) {
    return { imported: [], updated_tasks: [], updated_issues: [], conflicts: [] }
  }
  return invoke<GithubSyncReport>("github_sync", { projectUid })
}

/** Publishes one task as a GitHub issue. Only ever called from the user's explicit action. */
export async function githubPublish(
  idOrAlias: string,
  projectUid: string | null,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInGithubPublish(idOrAlias, projectUid)
  }
  return invoke<TaskRecord>("github_publish", { idOrAlias, projectUid })
}

/** Posts one Koma comment to the linked issue. Only ever called from the user's explicit action. */
export async function githubPostComment(
  idOrAlias: string,
  projectUid: string | null,
  commentId: string,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInGithubPostComment(idOrAlias, projectUid, commentId)
  }
  return invoke<TaskRecord>("github_post_comment", { idOrAlias, projectUid, commentId })
}

export async function listChecks(projectUid: string): Promise<CheckSummary[]> {
  if (!isTauri()) {
    return standInListChecks(projectUid)
  }
  return invoke<CheckSummary[]>("list_checks", { projectUid })
}

export async function outstandingChecks(): Promise<OutstandingCheck[]> {
  if (!isTauri()) {
    return standInOutstandingChecks()
  }
  return invoke<OutstandingCheck[]>("outstanding_checks")
}

export async function createCheck(projectUid: string, input: CreateCheckInput): Promise<Check> {
  if (!isTauri()) {
    return standInCreateCheck(projectUid, input)
  }
  return invoke<Check>("create_check", { projectUid, input })
}

export async function updateCheck(
  projectUid: string,
  checkId: string,
  input: UpdateCheckInput,
): Promise<Check> {
  if (!isTauri()) {
    return standInUpdateCheck(projectUid, checkId, input)
  }
  return invoke<Check>("update_check", { projectUid, checkId, input })
}

export async function deleteCheck(projectUid: string, checkId: string): Promise<void> {
  if (!isTauri()) {
    standInDeleteCheck(projectUid, checkId)
    return
  }
  await invoke<void>("delete_check", { projectUid, checkId })
}

export async function linkCheck(
  projectUid: string,
  checkId: string,
  taskId: string,
  linked: boolean,
): Promise<Check> {
  if (!isTauri()) {
    return standInLinkCheck(projectUid, checkId, taskId, linked)
  }
  return invoke<Check>("link_check", { projectUid, checkId, taskId, linked })
}

export async function recordCheckRun(
  projectUid: string,
  checkId: string,
  input: RecordRunInput,
): Promise<Check> {
  if (!isTauri()) {
    return standInRecordCheckRun(projectUid, checkId, input)
  }
  return invoke<Check>("record_check_run", { projectUid, checkId, input })
}

export async function importTestingMd(projectUid: string): Promise<ImportChecksResult> {
  if (!isTauri()) {
    return { created: [], skipped: [] }
  }
  return invoke<ImportChecksResult>("import_testing_md", { projectUid })
}

export async function projectVersion(projectUid: string): Promise<string | null> {
  if (!isTauri()) {
    return "0.4.2"
  }
  return invoke<string | null>("project_version", { projectUid })
}

export async function detectVersionSource(projectUid: string): Promise<DetectedVersion | null> {
  if (!isTauri()) {
    return { source: { path: "package.json" }, version: "0.4.2" }
  }
  return invoke<DetectedVersion | null>("detect_version_source", { projectUid })
}

export async function changelogPreview(
  projectUid: string,
  range: ChangelogRange,
): Promise<ChangelogPreview> {
  if (!isTauri()) {
    return standInChangelogPreview(projectUid, range)
  }
  return invoke<ChangelogPreview>("changelog_preview", { projectUid, range })
}

/** Writes the section into the project's configured changelog file and records the publish. */
export async function publishChangelog(
  projectUid: string,
  range: ChangelogRange,
): Promise<ChangelogPreview> {
  if (!isTauri()) {
    return standInChangelogPreview(projectUid, range)
  }
  return invoke<ChangelogPreview>("publish_changelog", { projectUid, range })
}

export async function releaseWorkspace(
  projectUid: string,
  targetVersion: string | null = null,
  kind: ReleaseKind | null = null,
): Promise<ReleaseWorkspace> {
  if (!isTauri()) {
    return standInReleaseWorkspace(projectUid, targetVersion, kind)
  }
  return invoke<ReleaseWorkspace>("release_workspace", { projectUid, targetVersion, kind })
}

export async function saveReleaseDraft(
  projectUid: string,
  input: SaveReleaseDraftInput,
): Promise<ReleaseRecord> {
  if (!isTauri()) {
    return standInSaveReleaseDraft(projectUid, input)
  }
  return invoke<ReleaseRecord>("save_release_draft", { projectUid, input })
}

export async function discardReleaseDraft(projectUid: string): Promise<void> {
  if (!isTauri()) {
    standInDiscardReleaseDraft(projectUid)
    return
  }
  return invoke<void>("discard_release_draft", { projectUid })
}

export async function publishRelease(
  projectUid: string,
  input: PublishReleaseInput,
): Promise<PublishReleaseResult> {
  if (!isTauri()) {
    return standInPublishRelease(projectUid, input)
  }
  return invoke<PublishReleaseResult>("publish_release", { projectUid, input })
}

export async function updatePublishedRelease(
  projectUid: string,
  input: UpdatePublishedReleaseInput,
): Promise<PublishReleaseResult> {
  if (!isTauri()) {
    return standInUpdatePublishedRelease(projectUid, input)
  }
  return invoke<PublishReleaseResult>("update_published_release", { projectUid, input })
}

export async function similarTasks(query: SimilarTasksQuery): Promise<SimilarTask[]> {
  if (!isTauri()) {
    return standInSimilarTasks(query)
  }
  return invoke<SimilarTask[]>("similar_tasks", { query })
}

export async function findDuplicates(projectUid: string): Promise<DuplicatePair[]> {
  if (!isTauri()) {
    return standInFindDuplicates(projectUid)
  }
  return invoke<DuplicatePair[]>("find_duplicates", { projectUid })
}

export async function dismissDuplicate(
  idOrAlias: string,
  otherId: string,
  projectUid: string | null,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInDismissDuplicate(idOrAlias, otherId, projectUid)
  }
  return invoke<TaskRecord>("dismiss_duplicate", { idOrAlias, otherId, projectUid })
}

export async function addTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  input: AddTaskFileInput,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInAddTaskFile(idOrAlias, projectUid, input)
  }
  return invoke<TaskRecord>("add_task_file", { idOrAlias, projectUid, input })
}

export async function removeTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
  commentId: string | null = null,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInRemoveTaskFile(idOrAlias, projectUid, path, commentId)
  }
  return invoke<TaskRecord>("remove_task_file", { idOrAlias, projectUid, path, commentId })
}

export async function relinkTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  oldPath: string,
  newPath: string,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInRelinkTaskFile(idOrAlias, projectUid, oldPath, newPath)
  }
  return invoke<TaskRecord>("relink_task_file", { idOrAlias, projectUid, oldPath, newPath })
}

/** Opens a task's linked file with its default app (the browser preview only logs it). */
export async function openTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
): Promise<void> {
  if (!isTauri()) {
    console.info(`Open ${path}`)
    return
  }
  await invoke<void>("open_task_file", { idOrAlias, projectUid, path })
}

/** Shows a task's linked file selected in File Explorer (the browser preview only logs it). */
export async function revealTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
): Promise<void> {
  if (!isTauri()) {
    console.info(`Reveal ${path}`)
    return
  }
  await invoke<void>("reveal_task_file", { idOrAlias, projectUid, path })
}

/** Reads a bounded, read-only preview payload for a file linked to a task. */
export async function readTaskFilePreview(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
): Promise<TaskFilePreview> {
  if (!isTauri()) {
    return standInReadTaskFilePreview(idOrAlias, projectUid, path)
  }
  return invoke<TaskFilePreview>("read_task_file_preview", { idOrAlias, projectUid, path })
}

/** Opens a project's root folder in File Explorer (the browser preview only logs it). */
export async function openProjectFolder(projectUid: string): Promise<void> {
  if (!isTauri()) {
    console.info(`Open project folder ${projectUid}`)
    return
  }
  await invoke<void>("open_project_folder", { projectUid })
}

/** Asks for one file, starting in `defaultPath`; the browser preview asks for a typed path. */
export async function pickFile(title: string, defaultPath?: string): Promise<string | null> {
  if (!isTauri()) {
    return window.prompt(title)?.trim() || null
  }
  const selected = await openDialog({ directory: false, multiple: false, title, defaultPath })
  return typeof selected === "string" ? selected : null
}

/** Asks for one icon file (`.ico`, `.exe`, `.png`, `.svg`), starting in `defaultPath`. */
export async function pickIconFile(
  title: string,
  filterName: string,
  defaultPath?: string,
): Promise<string | null> {
  if (!isTauri()) {
    return window.prompt(title)?.trim() || null
  }
  const selected = await openDialog({
    directory: false,
    multiple: false,
    title,
    defaultPath,
    filters: [{ name: filterName, extensions: ["ico", "exe", "png", "svg"] }],
  })
  return typeof selected === "string" ? selected : null
}

/** The icon Windows shows for a project's folder, as a data URL, or null without one. */
export async function getProjectFolderIcon(projectUid: string): Promise<string | null> {
  if (!isTauri()) {
    return standInProjectFolderIcon(projectUid)
  }
  return invoke<string | null>("project_folder_icon", { projectUid })
}

export async function resolveProjectFileIcon(
  projectUid: string,
  icon: string,
): Promise<ResolvedFileIcon> {
  if (!isTauri()) {
    return standInResolveProjectFileIcon(projectUid, icon)
  }
  return invoke<ResolvedFileIcon>("resolve_project_file_icon", { projectUid, icon })
}

export async function discoverProjectIcons(
  projectUid: string,
  subprojectFolder: string | null = null,
): Promise<DiscoveredIconCandidate[]> {
  if (!isTauri()) {
    return standInDiscoverProjectIcons(projectUid, subprojectFolder)
  }
  return invoke<DiscoveredIconCandidate[]>("discover_project_icons", {
    projectUid,
    subprojectFolder,
  })
}

export async function importProjectIcon(
  projectUid: string,
  subprojectId: string | null,
  sourcePath: string,
): Promise<ImportProjectIconResult> {
  if (!isTauri()) {
    return standInImportProjectIcon(projectUid, subprojectId, sourcePath)
  }
  return invoke<ImportProjectIconResult>("import_project_icon", {
    projectUid,
    subprojectId,
    sourcePath,
  })
}

export async function cleanupUnusedProjectIcons(projectUid: string): Promise<void> {
  if (!isTauri()) {
    return standInCleanupUnusedProjectIcons(projectUid)
  }
  await invoke<void>("cleanup_unused_project_icons", { projectUid })
}

export async function moveTask(input: MoveTaskInput): Promise<MoveTaskResult> {
  if (!isTauri()) {
    return standInMoveTask(input)
  }
  return invoke<MoveTaskResult>("move_task", { input })
}

export async function listTemplates(projectUid: string | null = null): Promise<Template[]> {
  if (!isTauri()) {
    return standInListTemplates(projectUid)
  }
  return invoke<Template[]>("list_templates", { projectUid })
}

/** How many checks follow each check template, by template ID; unused ones are left out. */
export async function checkTemplateUsage(): Promise<Record<string, number>> {
  if (!isTauri()) {
    return standInCheckTemplateUsage()
  }
  return invoke<Record<string, number>>("check_template_usage")
}

/** Creates (empty ID) or saves a check template; `projectUid` null is for every project. */
export async function saveCheckTemplate(
  projectUid: string | null,
  template: CheckTemplate,
): Promise<CheckTemplate> {
  if (!isTauri()) {
    return standInSaveCheckTemplate(projectUid, template)
  }
  return invoke<CheckTemplate>("save_check_template", { projectUid, template })
}

export async function deleteCheckTemplate(
  projectUid: string | null,
  templateId: string,
): Promise<void> {
  if (!isTauri()) {
    standInDeleteCheckTemplate(projectUid, templateId)
    return
  }
  await invoke<void>("delete_check_template", { projectUid, templateId })
}

/** What linking would change in the existing tasks named in `links`. Saves nothing. */
export async function previewSyncedLinks(
  template: SyncedTemplate,
  links: SyncedTaskLink[],
): Promise<SyncedLinkPreview[]> {
  if (!isTauri()) {
    return standInPreviewSyncedLinks(template, links)
  }
  return invoke<SyncedLinkPreview[]>("preview_synced_links", { template, links })
}

/**
 * Creates (empty ID) or saves a synced template and every task that follows it, then creates or
 * links the tasks of `links`. Tasks of the projects in `unlink` become normal ones.
 */
export async function saveSyncedTemplate(
  template: SyncedTemplate,
  links: SyncedTaskLink[] = [],
  unlink: string[] = [],
): Promise<SyncedTemplate> {
  if (!isTauri()) {
    return standInSaveSyncedTemplate(template, links, unlink)
  }
  return invoke<SyncedTemplate>("save_synced_template", { template, links, unlink })
}

/** Deletes a synced template; its tasks stay, as normal ones. */
export async function deleteSyncedTemplate(templateId: string): Promise<void> {
  if (!isTauri()) {
    standInDeleteSyncedTemplate(templateId)
    return
  }
  await invoke<void>("delete_synced_template", { templateId })
}

export async function unlinkSyncedTask(
  idOrAlias: string,
  projectUid: string | null,
): Promise<TaskRecord> {
  if (!isTauri()) {
    return standInUnlinkSyncedTask(idOrAlias, projectUid)
  }
  return invoke<TaskRecord>("unlink_synced_task", { idOrAlias, projectUid })
}

export async function upsertGlobalTemplate(template: Template): Promise<Template[]> {
  if (!isTauri()) {
    const current = standInGetSettings()
    const next = {
      ...current,
      global_templates: [
        ...current.global_templates.filter((t) => t.id !== template.id),
        template,
      ],
    }
    standInSaveSettings(next)
    return next.global_templates
  }
  return invoke<Template[]>("upsert_global_template", { template })
}

export async function deleteGlobalTemplate(templateId: string): Promise<boolean> {
  if (!isTauri()) {
    const current = standInGetSettings()
    const nextTemplates = current.global_templates.filter((t) => t.id !== templateId)
    standInSaveSettings({ ...current, global_templates: nextTemplates })
    return nextTemplates.length !== current.global_templates.length
  }
  return invoke<boolean>("delete_global_template", { templateId })
}

export async function upsertProjectTemplate(
  projectUid: string,
  template: Template,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    const projects = standInListProjects()
    const proj = projects.find((p) => p.uid === projectUid)
    if (!proj) {
      throw new Error(`Project '${projectUid}' not found`)
    }
    const config: ProjectConfig = {
      ...proj.config,
      templates: [...proj.config.templates.filter((t) => t.id !== template.id), template],
    }
    return standInUpdateProjectConfig(projectUid, config)
  }
  return invoke<ProjectSummary>("upsert_project_template", { projectUid, template })
}

export async function deleteProjectTemplate(
  projectUid: string,
  templateId: string,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    const projects = standInListProjects()
    const proj = projects.find((p) => p.uid === projectUid)
    if (!proj) {
      throw new Error(`Project '${projectUid}' not found`)
    }
    const config: ProjectConfig = {
      ...proj.config,
      templates: proj.config.templates.filter((t) => t.id !== templateId),
      default_template:
        proj.config.default_template === templateId ? null : proj.config.default_template,
    }
    return standInUpdateProjectConfig(projectUid, config)
  }
  return invoke<ProjectSummary>("delete_project_template", { projectUid, templateId })
}

export async function relinkProjectPath(
  projectUid: string,
  newPath: string,
): Promise<ProjectSummary> {
  if (!isTauri()) {
    return standInRelinkProjectPath(projectUid, newPath)
  }
  return invoke<ProjectSummary>("relink_project_path", { projectUid, newPath })
}

export async function previewSmartRelink(
  scanRoot: string | null = null,
  onlyMissing = true,
): Promise<SmartRelinkCandidate[]> {
  if (!isTauri()) {
    return standInPreviewSmartRelink(scanRoot, onlyMissing)
  }
  return invoke<SmartRelinkCandidate[]>("preview_smart_relink", {
    scanRoot: scanRoot ?? null,
    onlyMissing,
  })
}

export async function applySmartRelink(
  items: ApplySmartRelinkItem[],
): Promise<ApplySmartRelinkResult> {
  if (!isTauri()) {
    return standInApplySmartRelink(items)
  }
  return invoke<ApplySmartRelinkResult>("apply_smart_relink", { items })
}

export async function inspectLegacyTasksFolders(): Promise<LegacyTasksSummary> {
  if (!isTauri()) {
    return standInInspectLegacyTasksFolders()
  }
  return invoke<LegacyTasksSummary>("inspect_legacy_tasks_folders")
}

export async function removeLegacyTasksFolders(): Promise<RemoveLegacyTasksResult> {
  if (!isTauri()) {
    return standInRemoveLegacyTasksFolders()
  }
  return invoke<RemoveLegacyTasksResult>("remove_legacy_tasks_folders")
}

export async function getBackupStatus(): Promise<BackupStatus> {
  if (!isTauri()) {
    return standInGetBackupStatus()
  }
  return invoke<BackupStatus>("get_backup_status")
}

export async function updateBackupSettings(
  input: UpdateBackupSettingsInput,
): Promise<BackupStatus> {
  if (!isTauri()) {
    return standInUpdateBackupSettings(input)
  }
  return invoke<BackupStatus>("update_backup_settings", { input })
}

export async function runBackupNow(): Promise<BackupRunReport> {
  if (!isTauri()) {
    return standInRunBackupNow()
  }
  return invoke<BackupRunReport>("run_backup_now")
}

export async function inspectRestorePoints(
  sourceFolder?: string | null,
): Promise<RestoreInspection> {
  if (!isTauri()) {
    return standInInspectRestorePoints(sourceFolder ?? null)
  }
  return invoke<RestoreInspection>("inspect_restore_points", {
    sourceFolder: sourceFolder ?? null,
  })
}

export async function restoreBackup(
  input: RestoreBackupInput,
): Promise<RestoreBackupReport> {
  if (!isTauri()) {
    return standInRestoreBackup(input)
  }
  return invoke<RestoreBackupReport>("restore_backup", { input })
}

export async function resolveBackupConflict(
  resolution: BackupConflictResolution,
): Promise<BackupStatus> {
  if (!isTauri()) {
    return standInResolveBackupConflict(resolution)
  }
  return invoke<BackupStatus>("resolve_backup_conflict", { resolution })
}

export async function subscribeKomaEvents(
  handlers: KomaEventHandlers,
): Promise<() => void> {
  if (!isTauri()) {
    return () => {}
  }
  const unlisteners: UnlistenFn[] = []
  if (handlers.onTasksChanged) {
    const cb = handlers.onTasksChanged
    unlisteners.push(await listen<WatchEvent>(EVENT_TASKS_CHANGED, (evt) => cb(evt.payload)))
  }
  if (handlers.onProjectsChanged) {
    const cb = handlers.onProjectsChanged
    unlisteners.push(await listen<WatchEvent>(EVENT_PROJECTS_CHANGED, (evt) => cb(evt.payload)))
  }
  if (handlers.onTrayNewTask) {
    const cb = handlers.onTrayNewTask
    unlisteners.push(await listen<void>(EVENT_TRAY_NEW_TASK, () => cb()))
  }
  if (handlers.onWorkCycleNotify) {
    const cb = handlers.onWorkCycleNotify
    unlisteners.push(
      await listen<WorkCycleNotificationEvent>(EVENT_WORK_CYCLE_NOTIFY, (evt) => cb(evt.payload)),
    )
  }
  if (handlers.onWorkCycleMissed) {
    const cb = handlers.onWorkCycleMissed
    unlisteners.push(
      await listen<NotifySignal>(EVENT_WORK_CYCLE_MISSED, (evt) => cb(evt.payload)),
    )
  }
  if (handlers.onPlayCompletionChime) {
    const cb = handlers.onPlayCompletionChime
    unlisteners.push(await listen<void>(EVENT_PLAY_COMPLETION_CHIME, () => cb()))
  }
  if (handlers.onBackupStatusChanged) {
    const cb = handlers.onBackupStatusChanged
    unlisteners.push(await listen<void>(EVENT_BACKUP_STATUS_CHANGED, () => cb()))
  }
  return () => {
    for (const unlisten of unlisteners) {
      unlisten()
    }
  }
}

export async function pickDirectory(title?: string): Promise<string | null> {
  if (!isTauri()) {
    return null
  }
  const selected = await openDialog({
    directory: true,
    multiple: false,
    title,
  })
  return typeof selected === "string" ? selected : null
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, "_blank", "noopener,noreferrer")
    return
  }
  await openUrl(url)
}

export async function showMainWindow(): Promise<void> {
  if (!isTauri()) {
    return
  }
  await invoke<void>("reveal_startup_window")
}
