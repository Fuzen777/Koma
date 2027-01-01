import { SENT_BACK_LABEL } from "./ephemeralLabels"
import { isOngoing, lastPassAt } from "./ongoing"
import type { GitAction } from "./bindings/GitAction"
import type { GitRepository } from "./bindings/GitRepository"
import type { GitStatus } from "./bindings/GitStatus"
import type { Check } from "./bindings/Check"
import type { CheckReturnComment } from "./bindings/CheckReturnComment"
import type { CheckRunItemResult } from "./bindings/CheckRunItemResult"
import type { DiscoveredIconCandidate } from "./bindings/DiscoveredIconCandidate"
import type { ImportProjectIconResult } from "./bindings/ImportProjectIconResult"
import type { ResolvedFileIcon } from "./bindings/ResolvedFileIcon"
import type { BackupConflictResolution } from "./bindings/BackupConflictResolution"
import type { BackupRunReport } from "./bindings/BackupRunReport"
import type { BackupStatus } from "./bindings/BackupStatus"
import type { RestoreBackupInput } from "./bindings/RestoreBackupInput"
import type { RestoreBackupReport } from "./bindings/RestoreBackupReport"
import type { RestoreInspection } from "./bindings/RestoreInspection"
import type { UpdateBackupSettingsInput } from "./bindings/UpdateBackupSettingsInput"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { CreateCheckInput } from "./bindings/CreateCheckInput"
import type { UpdateCheckInput } from "./bindings/UpdateCheckInput"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { RecordRunInput } from "./bindings/RecordRunInput"
import {
  flattenSectionItems,
  normalizeCheckSections,
  parseLegacyStepLines,
} from "./checkStructure"
import type { ChangelogPreview } from "./bindings/ChangelogPreview"
import type { ChangelogRange } from "./bindings/ChangelogRange"
import type { PublishReleaseInput } from "./bindings/PublishReleaseInput"
import type { PublishReleaseResult } from "./bindings/PublishReleaseResult"
import type { ReleaseCluster } from "./bindings/ReleaseCluster"
import type { ReleaseKind } from "./bindings/ReleaseKind"
import type { ReleaseRecord } from "./bindings/ReleaseRecord"
import type { ReleaseWorkspace } from "./bindings/ReleaseWorkspace"
import type { SaveReleaseDraftInput } from "./bindings/SaveReleaseDraftInput"
import type { UpdatePublishedReleaseInput } from "./bindings/UpdatePublishedReleaseInput"
import type { DuplicatePair } from "./bindings/DuplicatePair"
import type { SimilarTask } from "./bindings/SimilarTask"
import type { SimilarTasksQuery } from "./bindings/SimilarTasksQuery"
import { MIN_SIMILARITY, meaningfulWords, titleOverlap } from "./similarity"
import type { TypeDef } from "./bindings/TypeDef"
import type { TaxonomyKind } from "./bindings/TaxonomyKind"
import type { ReviewChoice } from "./bindings/ReviewChoice"
import type { ProjectOverrides } from "./bindings/ProjectOverrides"
import type { LabelDef } from "./bindings/LabelDef"
import type { InheritanceDifference } from "./bindings/InheritanceDifference"
import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { AddTaskFileInput } from "./bindings/AddTaskFileInput"
import type { TaskFile } from "./bindings/TaskFile"
import type { TaskFilePreview } from "./bindings/TaskFilePreview"
import type { AgentsMdPreview } from "./bindings/AgentsMdPreview"
import type { AgentsMdStatus } from "./bindings/AgentsMdStatus"
import type { BundledSkillId } from "./bindings/BundledSkillId"
import type { BundledSkillInfo } from "./bindings/BundledSkillInfo"
import type { BundledSkillOverview } from "./bindings/BundledSkillOverview"
import type { SkillInstallEntry } from "./bindings/SkillInstallEntry"
import type { SkillTargetId } from "./bindings/SkillTargetId"
import type { SkillTargetStatus } from "./bindings/SkillTargetStatus"
import type { CliHealth } from "./bindings/CliHealth"
import type { CliPathStatus } from "./bindings/CliPathStatus"
import type { AppMeta } from "./bindings/AppMeta"
import type { AppSettings } from "./bindings/AppSettings"
import type { AddCommentInput } from "./bindings/AddCommentInput"
import type { DeferralNoteInput } from "./bindings/DeferralNoteInput"
import { buildDeferralComment } from "./deferral"
import { classifyReleaseKind, pickLatestSemver, suggestTargetVersion } from "./changelogView"
import { isConcern } from "./concerns"
import { sentBackComment } from "./checkRunActions"
import type { CreateTaskInput } from "./bindings/CreateTaskInput"
import type { DeleteSubprojectInput } from "./bindings/DeleteSubprojectInput"
import type { DeleteSubprojectResult } from "./bindings/DeleteSubprojectResult"
import type { MoveTaskInput } from "./bindings/MoveTaskInput"
import type { MoveTaskResult } from "./bindings/MoveTaskResult"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SubprojectDeletePreview } from "./bindings/SubprojectDeletePreview"
import {
  dropEmptySections,
  findTemplate,
  findTemplateForTaskType,
  resolveTaskTemplate,
} from "./templateStructure"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { StatusDef } from "./bindings/StatusDef"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskDetail } from "./bindings/TaskDetail"
import type { TaskFilter } from "./bindings/TaskFilter"
import type { TaskPreview } from "./bindings/TaskPreview"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { CheckTemplate } from "./bindings/CheckTemplate"
import type { SharedField } from "./bindings/SharedField"
import type { SyncedLinkPreview } from "./bindings/SyncedLinkPreview"
import type { SyncedTaskLink } from "./bindings/SyncedTaskLink"
import type { SyncedTemplate } from "./bindings/SyncedTemplate"
import type { Template } from "./bindings/Template"
import type { UpdateTaskInput } from "./bindings/UpdateTaskInput"
import type { ApplySmartRelinkItem } from "./bindings/ApplySmartRelinkItem"
import type { ApplySmartRelinkResult } from "./bindings/ApplySmartRelinkResult"
import type { LegacyTasksSummary } from "./bindings/LegacyTasksSummary"
import type { RemoveLegacyTasksResult } from "./bindings/RemoveLegacyTasksResult"
import type { SmartRelinkCandidate } from "./bindings/SmartRelinkCandidate"
import { newTaskDefaults } from "./newTaskDefaults"
import { fillProject, isOwnLabel, sharesField, tasksFollowing } from "./syncedTasks"

function defaultStatuses(): StatusDef[] {
  return [
    { id: "triage", label: "Triage", group: "triage", visible_on_board: true, order: 0 },
    { id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 1 },
    { id: "current", label: "In Progress", group: "active", visible_on_board: true, order: 2 },
    { id: "review", label: "Review", group: "review", visible_on_board: true, order: 3 },
    { id: "done", label: "Done", group: "done", visible_on_board: true, order: 4 },
    { id: "parked", label: "Parked", group: "parked", visible_on_board: false, order: 5 },
  ]
}

function makeProjectConfig(
  name: string,
  prefix: string,
  nextId: number,
  templates: Template[] = [],
): ProjectConfig {
  return {
    schema_version: 1,
    name,
    prefix,
    next_id: nextId,
    default_template: templates[0]?.id ?? null,
    types: defaultTypes(),
    statuses: defaultStatuses(),
    labels: defaultLabels(),
    templates,
  }
}

function defaultTypes(): TypeDef[] {
  return [
    { id: "bug", label: "Bug" },
    { id: "feature", label: "Feature" },
    { id: "improvement", label: "Improvement" },
    { id: "task", label: "Task" },
    { id: "chore", label: "Chore" },
    { id: "docs", label: "Docs" },
    { id: "idea", label: "Idea" },
    { id: "concern", label: "Concern" },
  ]
}

function defaultLabels(): LabelDef[] {
  return [
    { id: "quick-win", label: "Quick Win" },
    { id: "conditional", label: "Conditional" },
    { id: "maybe", label: "Maybe" },
    { id: "later", label: "Later" },
    { id: "design", label: "Design" },
    { id: "agent-ready", label: "Agent Ready" },
    { id: "breaking-change", label: "Breaking Change" },
    { id: "epic", label: "Epic" },
    { id: "milestone", label: "Milestone" },
    { id: "ongoing", label: "Ongoing" },
    { id: SENT_BACK_LABEL, label: "Sent Back" },
  ]
}

export function standInBuiltinTaxonomy(): GlobalTaxonomy {
  return {
    statuses: defaultStatuses(),
    types: defaultTypes(),
    labels: defaultLabels(),
    hidden_builtins: [],
  }
}

function initialSettings(): AppSettings {
  return {
    backdrop: "off",
    watched_roots: ["C:\\Users\\Fuzen\\Coding\\Apps"],
    pinned_projects: ["C:\\Users\\Fuzen\\Coding\\Games\\Enshrouded Mods"],
    builtin_defaults_version: 5,
    global_templates: [
      {
        id: "bug-repro",
        name: "Bug Report",
        title_prefix: "[Bug] ",
        default_type: "bug",
        default_status: "triage",
        default_priority: 7,
        default_labels: [],
        body: "## Context\n\n## Steps to Reproduce\n\n## Expected\n\n## Actual\n",
      },
      {
        id: "quick-chore",
        name: "Quick Win",
        title_prefix: null,
        default_type: "improvement",
        default_status: "pending",
        default_priority: 6,
        default_labels: ["quick-win"],
        body: "## Goal\n- Small, self-contained cleanup.\n",
      },
      {
        id: "concern",
        name: "Concern",
        title_prefix: null,
        default_type: "concern",
        default_status: null,
        default_priority: null,
        default_labels: [],
        body: "## Observation\n\n## Why It Matters\n\n## Trigger to Act\n",
        discard_untouched_body: true,
        enforce_structure: true,
        allow_empty_headers: true,
      },
    ],
    done_board_days: 14,
    done_board_limit: 15,
    card_title_lines: 4,
    comment_author_name: "",
    project_order: [],
    top_pinned_projects: [],
    subproject_order: {},
    pinned_subprojects: {},
    auto_refresh_agents_md: false,
    auto_refresh_skills: false,
    last_run_version: "",
    whats_new_seen_version: "",
    command_center_seen_at: "2026-11-01T00:00:00Z",
    whats_new_auto_open: true,
    update_mode: "notify",
    hide_empty_triage_column: true,
    subproject_icons_from_names: true,
    project_sort: "manual",
    project_sort_exclude_pinned: true,
    sidebar_activity_scope: "all",
    sidebar_hide_empty_projects: true,
    board_type_view_projects: [],
    board_column_widths: {},
    board_views: {},
    archived_projects: [],
    board_custom_layout: [],
    sidebar_badge_groups: ["review"],
    sidebar_show_agent_ready_badge: true,
    sidebar_round_file_icons: true,
    sidebar_collapsed: false,
    sidebar_collapsed_projects: [],
    tray_enabled: false,
    minimize_to_tray_on_close: true,
    start_with_windows: false,
    start_minimized_to_tray: true,
    desktop_notification_mode: "custom",
    notification_corner: "br",
    notification_show_countdown: true,
    notification_sound: false,
    notification_keep_history: true,
    notify_review_ready: true,
    notify_work_complete: true,
    notify_work_complete_sound: true,
    notify_work_complete_projects: {},
    checks_group_by: "none",
    checks_collapsed_groups: [],
    global_taxonomy: standInBuiltinTaxonomy(),
    global_fingerprint_history: [],
    new_task_shortcut: "ctrl+shift+n",
  }
}

const TSUN_UID = "proj-tsundoku"
const KOTO_UID = "proj-kotodama"
const EMOD_UID = "proj-enshrouded-mods"

function initialProjects(): ProjectSummary[] {
  const tsunConfig = makeProjectConfig("Tsundoku", "TSUN", 4)
  const kotoConfig = makeProjectConfig("Kotodama", "KOTO", 8, [
    {
      id: "audio-dsp",
      name: "Audio Pipeline Change",
      title_prefix: null,
      default_type: "feature",
      default_status: "pending",
      default_priority: 8,
      default_labels: [],
      body: "## Signal Chain Impact\n- Check WASAPI exclusive mode.\n",
    },
  ])
  kotoConfig.types.push({ id: "concern", label: "Concern" })
  kotoConfig.subprojects = [
    { id: "desktop", name: "Desktop App", folder: "app", description: "Tauri player." },
    { id: "android", name: "Android App", folder: "android" },
  ]
  const emodConfig = makeProjectConfig("Enshrouded Mods", "EMOD", 3)

  return [
    {
      uid: TSUN_UID,
      path: "C:\\Users\\Fuzen\\Coding\\Apps\\Tsundoku",
      name: "Tsundoku",
      prefix: "TSUN",
      next_id: 4,
      is_pinned: false,
      is_archived: false,
      path_exists: true,
    inheritance: "legacy",
      last_branch: "main",
      config: tsunConfig,
      open_count: 2,
      review_count: 1,
      triage_count: 1,
      pending_count: 0,
      active_count: 0,
      agent_ready_count: 0,
      agent_unready_count: 0,
    subproject_counts: [],
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
    },
    {
      uid: KOTO_UID,
      path: "C:\\Users\\Fuzen\\Coding\\Apps\\Kotodama",
      name: "Kotodama",
      prefix: "KOTO",
      next_id: 8,
      is_pinned: false,
      is_archived: false,
      path_exists: true,
    inheritance: "legacy",
      last_branch: "feat/gapless-eq",
      config: kotoConfig,
      open_count: 3,
      review_count: 1,
      triage_count: 1,
      pending_count: 0,
      active_count: 1,
      agent_ready_count: 0,
      agent_unready_count: 0,
    subproject_counts: [],
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
    },
    {
      uid: EMOD_UID,
      path: "C:\\Users\\Fuzen\\Coding\\Games\\Enshrouded Mods",
      name: "Enshrouded Mods",
      prefix: "EMOD",
      next_id: 3,
      is_pinned: true,
      is_archived: false,
      path_exists: false,
    inheritance: "legacy",
      last_branch: "main",
      config: emodConfig,
      open_count: 2,
      review_count: 0,
      triage_count: 1,
      pending_count: 0,
      active_count: 1,
      agent_ready_count: 0,
      agent_unready_count: 0,
      subproject_counts: [],
      last_activity: null,
      open_last_activity: null,
      triage_last_activity: null,
      pending_last_activity: null,
      active_last_activity: null,
      review_last_activity: null,
    },
  ]
}

function initialTasks(): TaskRecord[] {
  return [
    {
      internal_uid: "task-koto-1",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "review",
      task: {
        schema_version: 1,
        id: "KOTO-001",
        aliases: [],
        title: "Verify WASAPI exclusive buffer handoff across track changes",
        subproject: "desktop",
        files: [
          { path: "docs/wasapi-notes.md", title: "WASAPI Notes" },
          { path: ".tasks/files/KOTO-001/missing-capture.md" },
        ],
        description:
          "Switching from FLAC 96kHz to 44.1kHz still needs final listening check. Coordinate UI indicator with @TSUN-002 status badge pattern.",
        type: "bug",
        status: "review",
        priority: 9,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [
          {
            id: "c-koto-1",
            author: "Claude Opus 5.6",
            author_type: "agent",
            reasoning_effort: "xhigh",
            body: "Reset audio client cleanly on sample-rate mismatch and added unit test coverage. Ready for listening review.",
            created_at: "2026-11-27T18:15:00Z",
            updated_at: "2026-11-27T18:15:00Z",
          },
        ],
        created_at: "2026-11-26T14:10:00Z",
        updated_at: "2026-11-27T18:15:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-koto-2",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "active",
      task: {
        schema_version: 1,
        id: "KOTO-002",
        aliases: [],
        title: "Persist per-album replay gain offset in library SQLite",
        description: "Store preamp trim alongside loudness metadata.",
        type: "feature",
        status: "current",
        priority: 7,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-26T16:00:00Z",
        updated_at: "2026-11-27T11:30:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-koto-3",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "triage",
      task: {
        schema_version: 1,
        id: "KOTO-003",
        aliases: [],
        title: "Trim extra vertical padding in compact playlist header",
        description: "Quick spacing adjustment around filter bar.",
        type: "improvement",
        status: "triage",
        priority: 5,
        labels: ["quick-win"],
        effort: "xs",
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-27T09:00:00Z",
        updated_at: "2026-11-27T09:00:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-koto-4",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "pending",
      task: {
        schema_version: 1,
        id: "KOTO-004",
        aliases: [],
        title: "Add album-level preamp calibration slider to DSP panel",
        description: "Depends on @KOTO-002 schema persistence before exposing UI controls.",
        type: "feature",
        status: "pending",
        priority: 6,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: ["KOTO-002"],
        comments: [],
        created_at: "2026-11-27T12:00:00Z",
        updated_at: "2026-11-27T12:00:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-koto-5",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "parked",
      task: {
        schema_version: 1,
        id: "KOTO-005",
        aliases: [],
        title: "Explore spectrogram overlay mode for audiophile inspection",
        description: "Deferred until core playback stability and equalizer polish ship.",
        type: "feature",
        status: "parked",
        priority: 3,
        labels: ["conditional", "later"],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-20T10:00:00Z",
        updated_at: "2026-11-20T10:00:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-koto-6",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "done",
      task: {
        schema_version: 1,
        id: "KOTO-006",
        aliases: [],
        title: "Cache decoded album art thumbnails in local data directory",
        changelog_entry: "Album art loads instantly after the first view.",
        created_version: "0.4.0",
        done_version: "0.4.1",
        description: "Eliminates repeated FLAC cover extraction on scroll.",
        type: "improvement",
        status: "done",
        priority: 8,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-24T09:00:00Z",
        updated_at: "2026-11-26T16:00:00Z",
        closed_at: "2026-11-26T16:00:00Z",
      },
    },
    {
      internal_uid: "task-koto-7",
      project_uid: KOTO_UID,
      project_name: "Kotodama",
      project_prefix: "KOTO",
      status_group: "done",
      task: {
        schema_version: 1,
        id: "KOTO-007",
        aliases: [],
        title: "Migrate SQLite connection helper to WAL mode on startup",
        description: "Older baseline improvement kept in Archive history.",
        type: "task",
        status: "done",
        priority: 7,
        labels: [],
        order: 2000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-09-28T11:00:00Z",
        updated_at: "2026-10-01T12:00:00Z",
        closed_at: "2026-10-01T12:00:00Z",
      },
    },
    {
      internal_uid: "task-tsun-1",
      project_uid: TSUN_UID,
      project_name: "Tsundoku",
      project_prefix: "TSUN",
      status_group: "review",
      task: {
        schema_version: 1,
        id: "TSUN-001",
        aliases: [],
        title: "Verify yt-dlp chapter metadata extraction on multi-part uploads",
        description: "Confirm archive index records chapter duration totals accurately.",
        type: "task",
        status: "review",
        priority: 8,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [
          {
            id: "c-tsun-1",
            author: "GPT",
            author_type: "agent",
            body: "Updated parser fallback when uploader omits chapter end timestamps.",
            created_at: "2026-11-27T17:40:00Z",
            updated_at: "2026-11-27T17:40:00Z",
          },
        ],
        created_at: "2026-11-25T19:00:00Z",
        updated_at: "2026-11-27T17:40:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-tsun-2",
      project_uid: TSUN_UID,
      project_name: "Tsundoku",
      project_prefix: "TSUN",
      status_group: "triage",
      task: {
        schema_version: 1,
        id: "TSUN-002",
        aliases: [],
        title: "Document shared StatusPill styling tokens",
        description: "Alignment note referenced by @KOTO-001.",
        type: "improvement",
        status: "triage",
        priority: 4,
        labels: ["quick-win"],
        effort: "m",
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-27T08:15:00Z",
        updated_at: "2026-11-27T08:15:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-tsun-3",
      project_uid: TSUN_UID,
      project_name: "Tsundoku",
      project_prefix: "TSUN",
      status_group: "done",
      task: {
        schema_version: 1,
        id: "TSUN-003",
        aliases: [],
        title: "Ship Mica backdrop fallback detection for Windows 10",
        description: "Set `data-backdrop` cleanly before React first paint.",
        type: "feature",
        status: "done",
        priority: 8,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-22T12:00:00Z",
        updated_at: "2026-11-24T15:20:00Z",
        closed_at: "2026-11-24T15:20:00Z",
      },
    },
    {
      internal_uid: "task-emod-1",
      project_uid: EMOD_UID,
      project_name: "Enshrouded Mods",
      project_prefix: "EMOD",
      status_group: "active",
      task: {
        schema_version: 1,
        id: "EMOD-001",
        aliases: [],
        title: "Update loot-table override offsets for Hollow Halls patch",
        description: "Repo JSON updated on external branch; review before pulling.",
        type: "bug",
        status: "current",
        priority: 10,
        labels: [],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-26T20:00:00Z",
        updated_at: "2026-11-27T19:10:00Z",
        closed_at: null,
      },
    },
    {
      internal_uid: "task-emod-2",
      project_uid: EMOD_UID,
      project_name: "Enshrouded Mods",
      project_prefix: "EMOD",
      status_group: "parked",
      task: {
        schema_version: 1,
        id: "EMOD-002",
        aliases: [],
        title: "Evaluate slider presets for stamina regeneration rebalance",
        description: "Keep under consideration until multiplayer playtest feedback.",
        type: "task",
        status: "parked",
        priority: 3,
        labels: ["conditional", "maybe"],
        order: 1000,
        parent: null,
        blocked_by: [],
        comments: [],
        created_at: "2026-11-25T10:00:00Z",
        updated_at: "2026-11-25T10:00:00Z",
        closed_at: null,
      },
    },
  ]
}

interface StandInStore {
  settings: AppSettings
  projects: ProjectSummary[]
  tasks: TaskRecord[]
}

const store: StandInStore = {
  settings: initialSettings(),
  projects: initialProjects(),
  tasks: initialTasks(),
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
}

function isStandInUnblocked(record: TaskRecord): boolean {
  return !record.task.blocked_by.some((blockerId) => {
    const blocker = store.tasks.find(
      (candidate) => candidate.task.id.toLowerCase() === blockerId.toLowerCase(),
    )
    return blocker ? blocker.status_group !== "done" && blocker.status_group !== "parked" : false
  })
}

function isStandInAgentReady(record: TaskRecord): boolean {
  return record.task.labels.some((label) => label.toLowerCase() === "agent-ready")
}

function recalculateProjectCounts(): void {
  for (const proj of store.projects) {
    const owned = store.tasks.filter((t) => t.project_uid === proj.uid)
    const work = owned.filter((t) => !isConcern(t) && !isOngoing(t.task.labels))
    const actionable = work.filter(
      (t) => (t.status_group === "triage" || t.status_group === "pending") && isStandInUnblocked(t),
    )
    proj.open_count = work.filter(
      (t) => t.status_group !== "done" && t.status_group !== "parked",
    ).length
    proj.review_count = work.filter((t) => t.status_group === "review").length
    proj.triage_count = work.filter((t) => t.status_group === "triage").length
    proj.pending_count = work.filter((t) => t.status_group === "pending").length
    proj.active_count = work.filter((t) => t.status_group === "active").length
    proj.agent_ready_count = actionable.filter(isStandInAgentReady).length
    proj.agent_unready_count = actionable.length - proj.agent_ready_count
    const latestUpdated = (items: TaskRecord[]): string | null =>
      items.reduce<string | null>(
        (latest, t) =>
          latest && Date.parse(latest) >= Date.parse(t.task.updated_at) ? latest : t.task.updated_at,
        null,
      )
    proj.subproject_counts = (proj.config.subprojects ?? []).map((sub) => {
      const mine = work.filter((t) => t.task.subproject?.toLowerCase() === sub.id.toLowerCase())
      const mineActionable = mine.filter(
        (t) =>
          (t.status_group === "triage" || t.status_group === "pending") && isStandInUnblocked(t),
      )
      const ready = mineActionable.filter(isStandInAgentReady).length
      const inGroup = (group: string) => mine.filter((t) => t.status_group === group).length
      return {
        subproject: sub.id,
        triage: inGroup("triage"),
        pending: inGroup("pending"),
        active: inGroup("active"),
        review: inGroup("review"),
        agent_ready: ready,
        agent_unready: mineActionable.length - ready,
        last_activity: latestUpdated(
          owned.filter((t) => t.task.subproject?.toLowerCase() === sub.id.toLowerCase()),
        ),
      }
    })
    proj.last_activity = latestUpdated(owned)
    proj.open_last_activity = latestUpdated(
      work.filter((t) => t.status_group !== "done" && t.status_group !== "parked"),
    )
    proj.triage_last_activity = latestUpdated(work.filter((t) => t.status_group === "triage"))
    proj.pending_last_activity = latestUpdated(work.filter((t) => t.status_group === "pending"))
    proj.active_last_activity = latestUpdated(work.filter((t) => t.status_group === "active"))
    proj.review_last_activity = latestUpdated(work.filter((t) => t.status_group === "review"))
  }
}

recalculateProjectCounts()

function toPreview(record: TaskRecord): TaskPreview {
  const isBlocked = record.task.blocked_by.some((blockerId) => {
    const blocker = store.tasks.find(
      (candidate) => candidate.task.id.toLowerCase() === blockerId.toLowerCase(),
    )
    return blocker ? blocker.status_group !== "done" && blocker.status_group !== "parked" : false
  })
  return {
    id: record.task.id,
    project_uid: record.project_uid,
    project_name: record.project_name,
    title: record.task.title,
    type: record.task.type,
    status: record.task.status,
    status_group: record.status_group,
    priority: record.task.priority,
    labels: [...record.task.labels],
    is_blocked: isBlocked,
    description_excerpt: record.task.description.slice(0, 140),
  }
}

export function standInAppMeta(): AppMeta {
  return {
    name: "Koma",
    version: "0.1.4",
    dataFolder: "",
    installStatus: "installed",
    dataLocation: "appdata",
    otherDataFolder: "",
    canUseLocalData: false,
    readOnlyReason: null,
  }
}

export function standInAppChangelog(): string {
  return `# Changelog

## 0.1.117 - 2026-12-20

### Features

- **What's New Dialog** - Shows what changed when you open Koma after an update, with multi-version accordions and a searchable full changelog browser.
- **Settings About & Controls** - Added an About card in Settings with a What's New button, an unread indicator dot, a clickable version chip, and a toggle to switch post-update popups to a quiet notification toast.

## 0.1.116 - 2026-12-20

### Features

- Added comment-linked file attachments with inline file rows and clickable comment badges in Files.
`
}

export function standInGetSettings(): AppSettings {
  return structuredClone(store.settings)
}

export function standInSaveSettings(next: AppSettings): AppSettings {
  store.settings = structuredClone(next)
  return structuredClone(store.settings)
}

export function standInListProjects(): ProjectSummary[] {
  recalculateProjectCounts()
  return structuredClone(store.projects.filter((project) => !project.config.is_template))
}

export function standInListTemplateProjects(): ProjectSummary[] {
  return structuredClone(store.projects.filter((project) => project.config.is_template))
}

/** Gives `target` the settings of `source`, and copies of the tasks in `taskIds` with their checks. */
function standInCopyProject(
  source: ProjectSummary,
  target: ProjectSummary,
  taskIds: ReadonlyArray<string>,
): void {
  target.config = {
    ...structuredClone(source.config),
    name: target.name,
    prefix: target.prefix,
    next_id: 1,
    is_template: target.config.is_template,
    github: undefined,
    version_source: undefined,
    changelog_path: undefined,
    changelog_publishes: undefined,
  }
  target.inheritance = source.inheritance
  standInCopyTasks(source, target, taskIds)
}

function standInCopyTasks(
  source: ProjectSummary,
  target: ProjectSummary,
  taskIds: ReadonlyArray<string>,
): string[] {
  const rows = store.tasks.filter(
    (row) => row.project_uid === source.uid && taskIds.includes(row.task.id),
  )
  const newIds = new Map(
    rows.map((row, index) => [
      row.task.id,
      `${target.prefix}-${String(target.next_id + index).padStart(3, "0")}`,
    ]),
  )
  const linked = (ids: ReadonlyArray<string>) => ids.flatMap((id) => newIds.get(id) ?? [])
  const now = nowIso()
  for (const row of rows) {
    const status =
      target.config.statuses.find((item) => item.id === row.task.status) ??
      target.config.statuses.find((item) => item.group === row.status_group) ??
      target.config.statuses[0]
    let description = row.task.description
    for (const [oldId, newId] of newIds) {
      description = description.replaceAll(`@${oldId}`, `@${newId}`)
    }
    store.tasks.push({
      internal_uid: `task-${crypto.randomUUID()}`,
      project_uid: target.uid,
      project_name: target.name,
      project_prefix: target.prefix,
      status_group: status.group,
      task: {
        ...structuredClone(row.task),
        id: newIds.get(row.task.id) ?? row.task.id,
        aliases: [],
        description,
        status: status.id,
        labels: row.task.labels.filter((id) =>
          target.config.labels.some((label) => label.id === id),
        ),
        parent: linked(row.task.parent ? [row.task.parent] : [])[0] ?? null,
        blocked_by: linked(row.task.blocked_by),
        related: linked(row.task.related ?? []),
        subproject: target.config.subprojects?.find((sub) => sub.id === row.task.subproject)?.id,
        comments: [],
        github: undefined,
        from_template: source.config.is_template
          ? { template: source.uid, task: row.internal_uid }
          : undefined,
        created_at: now,
        updated_at: now,
        closed_at: status.group === "done" ? now : null,
      },
    })
  }
  target.next_id += rows.length
  target.config.next_id = target.next_id
  for (const check of standInCheckList(source.uid)) {
    const tasks = linked(check.tasks)
    if (tasks.length > 0) {
      standInCheckList(target.uid).push({ ...structuredClone(check), tasks, runs: [] })
    }
  }
  recalculateProjectCounts()
  return [...newIds.values()]
}

function requireStandInProject(uid: string): ProjectSummary {
  const project = store.projects.find((candidate) => candidate.uid === uid)
  if (!project) {
    throw new Error(`Project '${uid}' not found`)
  }
  return project
}

export function standInCreateTemplateProject(name: string): ProjectSummary {
  const taken = store.projects.map((project) => project.prefix)
  let number = 1
  while (taken.includes(`TPL${number}`)) {
    number += 1
  }
  const created = requireStandInProject(standInInitProject("", name, `TPL${number}`).uid)
  created.config.is_template = true
  created.last_branch = null
  return structuredClone(created)
}

export function standInSaveAsTemplateProject(
  projectUid: string,
  name: string,
  taskIds: ReadonlyArray<string>,
): ProjectSummary {
  const template = requireStandInProject(standInCreateTemplateProject(name).uid)
  standInCopyProject(requireStandInProject(projectUid), template, taskIds)
  return structuredClone(template)
}

export function standInAddTemplateTasks(
  templateUid: string,
  projectUid: string,
  taskIds: ReadonlyArray<string>,
): string[] {
  return standInCopyTasks(
    requireStandInProject(templateUid),
    requireStandInProject(projectUid),
    taskIds,
  )
}

export function standInInitProject(
  rootPath: string,
  name: string,
  prefix: string,
  templateUid: string | null = null,
): ProjectSummary {
  const cleanPrefix = prefix.trim().toUpperCase() || "TASK"
  const proj: ProjectSummary = {
    uid: `proj-${crypto.randomUUID()}`,
    path: rootPath,
    name: name.trim() || "Project",
    prefix: cleanPrefix,
    next_id: 1,
    is_pinned: false,
    is_archived: false,
    path_exists: true,
    inheritance: "legacy",
    last_branch: "main",
    config: makeProjectConfig(name, cleanPrefix, 1),
    open_count: 0,
    review_count: 0,
    triage_count: 0,
    pending_count: 0,
    active_count: 0,
    agent_ready_count: 0,
    agent_unready_count: 0,
    subproject_counts: [],
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
  }
  store.projects.push(proj)
  if (templateUid) {
    standInCopyProject(
      requireStandInProject(templateUid),
      proj,
      store.tasks
        .filter((row) => row.project_uid === templateUid)
        .map((row) => row.task.id),
    )
  }
  return structuredClone(proj)
}

export function standInAddWatchedRoot(rootPath: string): ProjectSummary[] {
  if (!store.settings.watched_roots.includes(rootPath)) {
    store.settings.watched_roots.push(rootPath)
  }
  return standInListProjects()
}

export function standInPinProject(rootPath: string): ProjectSummary {
  const existing = store.projects.find((p) => p.path.toLowerCase() === rootPath.toLowerCase())
  if (existing) {
    existing.is_pinned = true
    return structuredClone(existing)
  }
  const folderName = rootPath.split(/[\\/]/).filter(Boolean).pop() ?? "Project"
  const prefix = folderName.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "TASK"
  const created = standInInitProject(rootPath, folderName, prefix)
  const target = store.projects.find((p) => p.uid === created.uid)
  if (target) {
    target.is_pinned = true
  }
  if (!store.settings.pinned_projects.includes(rootPath)) {
    store.settings.pinned_projects.push(rootPath)
  }
  return structuredClone(target ?? created)
}

export function standInSetProjectArchived(projectUid: string, archived: boolean): ProjectSummary {
  const project = store.projects.find((p) => p.uid === projectUid)
  if (!project) {
    throw new Error(`Project ${projectUid} not found`)
  }
  store.settings.archived_projects = store.settings.archived_projects.filter(
    (uid) => uid !== projectUid,
  )
  if (archived) {
    store.settings.archived_projects.push(projectUid)
  }
  project.is_archived = archived
  return structuredClone(project)
}

const standInAgentsMdWritten = new Map<string, string>()

const STAND_IN_AGENTS_MD_BODY = [
  "## Issue Tracking (Koma)",
  "",
  "- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.",
  "- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: \"agent\"`) instead of overwriting descriptions.",
  "- Structure agent comments for quick scanning: lead with a plain-English `> [!abstract] TL;DR` callout (1–2 sentences, no file paths or code symbols), follow with short plain-English bullets, tuck file paths, symbols and commands inside a collapsed `> [!note]- Technical Details` callout, and end with a single-line status strip (`> [!tip] **Now:** ...` for ready/done, `> [!info] **Now:** ...` for review, `> [!warning] **Now:** ...` for blocked/partial). Preserve `**Pass**` and `**Deferred**` first-line headings when applicable.",
  "- Sign comments and check runs with your model name, not your harness name (`Gemini`, not `Antigravity`). Include the version only if your system prompt or environment states it (`Claude Opus 5.6`); otherwise use the family name alone (`Claude`). Never guess a version.",
  "- Record your reasoning effort with each comment (`comment_reasoning_effort` on `koma_update_task`, `reasoning_effort` on `koma_add_comment`) only when your environment or system prompt states it. In Claude Code, run `echo $CLAUDE_EFFORT` in the Bash tool (the `koma` CLI reads it by itself there). Leave it out when unknown; never guess.",
  "- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.",
  "- Manage tasks, comments, checks, and release drafts only through Koma (MCP or CLI). Koma stores workspace data in its local SQLite database with automatic rolling backups.",
].join("\n")

function appendStandInNotes(body: string, raw?: string): string {
  const notes = raw?.trim()
  if (!notes) {
    return body
  }
  const lastLine =
    body
      .split("\n")
      .reverse()
      .find((line) => line.trim().length > 0) ?? ""
  const isBullet = (s: string) => s.trimStart().startsWith("- ") || s.trimStart().startsWith("* ")
  return `${body}${isBullet(notes) && isBullet(lastLine) ? "\n" : "\n\n"}${notes}`
}

function buildStandInAgentsMdSection(projectUid: string): string {
  const project = store.projects.find((p) => p.uid === projectUid)
  const globalNotes = project?.config.skip_global_agent_notes
    ? undefined
    : store.settings.global_agent_notes
  let body = appendStandInNotes(STAND_IN_AGENTS_MD_BODY, globalNotes)
  body = appendStandInNotes(body, project?.config.agent_notes)
  return `<!-- koma:start -->\n${body}\n<!-- koma:end -->`
}

/** Tsundoku starts with a hand-written Koma section holding one line of its own. */
function standInHasHandWrittenSection(projectUid: string): boolean {
  return projectUid === TSUN_UID && !standInAgentsMdWritten.has(projectUid)
}

export function standInPreviewAgentsMd(projectUid: string): AgentsMdPreview {
  const project = store.projects.find((p) => p.uid === projectUid)
  const section = buildStandInAgentsMdSection(projectUid)
  const writtenSection = standInAgentsMdWritten.get(projectUid)
  const handWritten = standInHasHandWrittenSection(projectUid)
  const action = handWritten
    ? "replace"
    : writtenSection === undefined
      ? "append"
      : writtenSection === section
        ? "unchanged"
        : "update"
  return {
    path: `${project?.path ?? ""}\\AGENTS.md`,
    action,
    section,
    custom_lines: handWritten ? ["- Tsundoku tasks use the TSUN prefix, even for the Android app."] : [],
    current_section: handWritten
      ? "## Issue Tracking (Koma)\n\n- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.\n- Tsundoku tasks use the TSUN prefix, even for the Android app."
      : writtenSection,
    claude_md:
      projectUid === TSUN_UID
        ? standInClaudeMdLinked.has(projectUid)
          ? "imported"
          : "not_imported"
        : undefined,
    backup_path: standInAgentsMdBackedUp.has(projectUid)
      ? `D:\\Dev\\koma\\data\\agents-md-backups\\${projectUid}.md`
      : undefined,
  }
}

const STAND_IN_CLI_FOLDER = "D:\\Apps\\Koma\\cli"
let standInCliOnPath = false

/** The preview starts in the case Koma had to fix: `koma` opens the app. */
export function standInCliPathStatus(): CliPathStatus {
  return standInCliOnPath
    ? { state: "cli", resolved: `${STAND_IN_CLI_FOLDER}\\koma.exe`, cli_folder: STAND_IN_CLI_FOLDER }
    : { state: "app", resolved: "D:\\Apps\\Koma\\Koma.exe", cli_folder: STAND_IN_CLI_FOLDER }
}

/** Add `?cli=outdated` to the preview's address to see the version warnings. */
export function standInCliHealth(): CliHealth {
  const outdated = new URLSearchParams(window.location.search).get("cli") === "outdated"
  return {
    app_version: "0.4.0",
    cli_version: outdated ? "0.3.0" : "0.4.0",
    outdated_sessions: outdated ? 2 : 0,
  }
}

export function standInAddCliToPath(): CliPathStatus {
  standInCliOnPath = true
  return standInCliPathStatus()
}

export function standInWriteAgentsMd(projectUid: string, agentNotes?: string): AgentsMdPreview {
  const project = store.projects.find((p) => p.uid === projectUid)
  if (project && agentNotes !== undefined) {
    project.config.agent_notes = agentNotes.trim() || undefined
  }
  standInAgentsMdWritten.set(projectUid, buildStandInAgentsMdSection(projectUid))
  standInAgentsMdBackedUp.add(projectUid)
  return standInPreviewAgentsMd(projectUid)
}

const standInAgentsMdBackedUp = new Set<string>()

export function standInPreviewAllAgentsMd(): AgentsMdStatus[] {
  return store.projects
    .filter((project) => !project.is_archived)
    .map((project) => ({
      project_uid: project.uid,
      project_name: project.name,
      preview: standInPreviewAgentsMd(project.uid),
    }))
}

export function standInUpdateAllAgentsMd(): AgentsMdStatus[] {
  for (const status of standInPreviewAllAgentsMd()) {
    const preview = status.preview
    if (preview && (preview.action === "update" || preview.action === "replace")) {
      const notes = [
        store.projects.find((p) => p.uid === status.project_uid)?.config.agent_notes?.trim(),
        ...preview.custom_lines,
      ]
      standInWriteAgentsMd(status.project_uid, notes.filter(Boolean).join("\n"))
    }
  }
  return standInPreviewAllAgentsMd()
}

const standInClaudeMdLinked = new Set<string>()

export function standInLinkClaudeMd(projectUid: string): AgentsMdPreview {
  standInClaudeMdLinked.add(projectUid)
  return standInPreviewAgentsMd(projectUid)
}

export function standInRestoreAgentsMdBackup(projectUid: string): AgentsMdPreview {
  standInAgentsMdWritten.delete(projectUid)
  return standInPreviewAgentsMd(projectUid)
}

const STAND_IN_SKILLS: ReadonlyArray<BundledSkillInfo> = [
  {
    id: "koma-grill",
    label: "/koma-grill",
    summary: "Refine unready backlog tasks until they are agent-ready.",
    bundled_content:
      "---\nname: koma-grill\ndescription: Refine Koma backlog tasks until agent-ready.\n---\n\n# Koma Grill\n",
  },
  {
    id: "koma-work",
    label: "/koma-work",
    summary: "Implement agent-ready tasks autonomously with checks and commits.",
    bundled_content:
      "---\nname: koma-work\ndescription: Autonomously implement agent-ready Koma tasks.\n---\n\n# Koma Work\n",
  },
  {
    id: "koma-cycle",
    label: "/koma-cycle",
    summary: "Chain /koma-grill into /koma-work with one confirmation gate.",
    bundled_content:
      "---\nname: koma-cycle\ndescription: Chain koma-grill and koma-work in one session.\n---\n\n# Koma Cycle\n",
  },
]

/** The bundled skills with the addenda from settings, as the core builds them. */
function standInSkills(): BundledSkillInfo[] {
  return STAND_IN_SKILLS.map((skill) => {
    const addendum = store.settings.skill_addenda?.[skill.id]?.trim()
    return addendum
      ? {
          ...skill,
          bundled_content: `${skill.bundled_content.trimEnd()}\n\n## Personal Addendum\n\n${addendum}\n`,
        }
      : skill
  })
}

const standInSkillKey = (target: SkillTargetId, skillId: BundledSkillId) =>
  `${target}::${skillId}`

const standInSkillContent = new Map<string, string>([
  [standInSkillKey("claude", "koma-grill"), "# Old Koma Grill\nCustom user note.\n"],
])
const standInSkillBackups = new Map<string, string>()

const STAND_IN_SKILL_TARGETS: ReadonlyArray<{
  target: SkillTargetId
  label: string
  skills_dir: string
  detected: boolean
}> = [
  {
    target: "agents",
    label: "Shared Agents",
    skills_dir: "C:\\Users\\Preview\\.agents\\skills",
    detected: true,
  },
  {
    target: "claude",
    label: "Claude Code",
    skills_dir: "C:\\Users\\Preview\\.claude\\skills",
    detected: true,
  },
  {
    target: "cursor",
    label: "Cursor",
    skills_dir: "C:\\Users\\Preview\\.cursor\\skills",
    detected: false,
  },
]

function buildStandInSkillEntry(
  target: SkillTargetId,
  skill: BundledSkillInfo,
): SkillInstallEntry {
  const key = standInSkillKey(target, skill.id)
  const meta = STAND_IN_SKILL_TARGETS.find((entry) => entry.target === target)!
  const existing = standInSkillContent.get(key)
  const backupPath = standInSkillBackups.has(key)
    ? `D:\\Dev\\koma\\data\\backups\\skills\\${skill.id}-${target}.md`
    : undefined
  const path = `${meta.skills_dir}\\${skill.id}\\SKILL.md`
  if (existing === undefined) {
    return {
      skill_id: skill.id,
      path,
      state: "not_installed",
      backup_path: backupPath,
    }
  }
  if (existing.replace(/\r\n/g, "\n") === skill.bundled_content) {
    return {
      skill_id: skill.id,
      path,
      state: "up_to_date",
      backup_path: backupPath,
    }
  }
  return {
    skill_id: skill.id,
    path,
    state: "outdated",
    current_content: existing,
    backup_path: backupPath,
  }
}

function buildStandInSkillTargetStatus(
  target: SkillTargetId,
  skills: ReadonlyArray<BundledSkillInfo> = standInSkills(),
): SkillTargetStatus {
  const meta = STAND_IN_SKILL_TARGETS.find((entry) => entry.target === target)!
  const entries = skills.map((skill) => buildStandInSkillEntry(target, skill))
  const up_to_date_count = entries.filter((entry) => entry.state === "up_to_date").length
  const outdated_count = entries.filter((entry) => entry.state === "outdated").length
  return {
    ...meta,
    installed_count: up_to_date_count + outdated_count,
    up_to_date_count,
    outdated_count,
    total_count: entries.length,
    skills: entries,
  }
}

export function standInBundledSkillStatus(
  skillFilter: BundledSkillId | null = null,
): BundledSkillOverview {
  const skills = skillFilter
    ? standInSkills().filter((skill) => skill.id === skillFilter)
    : standInSkills()
  return {
    skills,
    targets: STAND_IN_SKILL_TARGETS.map((entry) =>
      buildStandInSkillTargetStatus(entry.target, skills),
    ),
  }
}

export function standInInstallBundledSkill(
  target: SkillTargetId,
  skillId: BundledSkillId | null = null,
): SkillTargetStatus {
  const toInstall = skillId
    ? standInSkills().filter((skill) => skill.id === skillId)
    : standInSkills()
  for (const skill of toInstall) {
    const key = standInSkillKey(target, skill.id)
    const existing = standInSkillContent.get(key)
    if (existing !== undefined && existing.replace(/\r\n/g, "\n") !== skill.bundled_content) {
      standInSkillBackups.set(key, existing)
    }
    standInSkillContent.set(key, skill.bundled_content)
  }
  return buildStandInSkillTargetStatus(target)
}

export function standInUpdateOutdatedSkills(
  skillFilter: BundledSkillId | null = null,
): BundledSkillOverview {
  const skills = skillFilter
    ? standInSkills().filter((skill) => skill.id === skillFilter)
    : standInSkills()
  for (const entry of STAND_IN_SKILL_TARGETS) {
    for (const skill of skills) {
      if (buildStandInSkillEntry(entry.target, skill).state === "outdated") {
        standInInstallBundledSkill(entry.target, skill.id)
      }
    }
  }
  return standInBundledSkillStatus(skillFilter)
}

export function standInRestoreSkillBackup(
  target: SkillTargetId,
  skillId: BundledSkillId,
): SkillTargetStatus {
  const key = standInSkillKey(target, skillId)
  const backup = standInSkillBackups.get(key)
  if (backup === undefined) {
    throw new Error(`No backup for ${skillId} in ${target} skill target yet`)
  }
  standInSkillContent.set(key, backup)
  return buildStandInSkillTargetStatus(target)
}

export function standInRemoveProject(projectUid: string): boolean {
  const before = store.projects.length
  store.projects = store.projects.filter((p) => p.uid !== projectUid)
  store.tasks = store.tasks.filter((t) => t.project_uid !== projectUid)
  return store.projects.length !== before
}

export function standInUpdateProjectConfig(
  projectUid: string,
  config: ProjectConfig,
): ProjectSummary {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  proj.config = structuredClone(config)
  if (proj.config.overrides) {
    resolveStandInTaxonomy(proj.config)
    proj.inheritance = "in_sync"
  }
  proj.name = config.name
  proj.prefix = config.prefix
  recalculateProjectCounts()
  return structuredClone(proj)
}

export function standInPreviewDeleteSubproject(
  projectUid: string,
  subprojectId: string,
): SubprojectDeletePreview {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  const needle = subprojectId.trim().toLowerCase()
  const sub = (proj.config.subprojects ?? []).find(
    (s) => s.id.toLowerCase() === needle || s.name.toLowerCase() === needle,
  )
  if (!sub) {
    throw new Error(`Subproject '${subprojectId}' not found`)
  }
  const subId = sub.id.toLowerCase()
  let total_tasks = 0
  let open_tasks = 0
  let parked_tasks = 0
  let done_tasks = 0
  let non_done_files_count = 0
  let done_files_count = 0

  for (const row of store.tasks) {
    if (row.project_uid !== projectUid || row.task.subproject?.toLowerCase() !== subId) {
      continue
    }
    total_tasks += 1
    const lowerId = row.task.id.toLowerCase()
    const hasOwnFiles = (row.task.files ?? []).some((f) => {
      const normalized = f.path.replaceAll("\\", "/").toLowerCase()
      return (
        normalized.startsWith(`.koma-data/files/${lowerId}/`) ||
        normalized.startsWith(`.tasks/files/${lowerId}/`)
      )
    })
    if (row.status_group === "done") {
      done_tasks += 1
      if (hasOwnFiles) {
        done_files_count += 1
      }
    } else if (row.status_group === "parked") {
      parked_tasks += 1
      if (hasOwnFiles) {
        non_done_files_count += 1
      }
    } else {
      open_tasks += 1
      if (hasOwnFiles) {
        non_done_files_count += 1
      }
    }
  }

  return {
    subproject_id: sub.id,
    total_tasks,
    open_tasks,
    parked_tasks,
    done_tasks,
    non_done_files_count,
    done_files_count,
  }
}

export function standInDeleteSubproject(
  projectUid: string,
  input: DeleteSubprojectInput,
): DeleteSubprojectResult {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  const subs = proj.config.subprojects ?? []
  const needle = input.subproject_id.trim().toLowerCase()
  const targetIdx = subs.findIndex(
    (s) => s.id.toLowerCase() === needle || s.name.toLowerCase() === needle,
  )
  if (targetIdx < 0) {
    throw new Error(`Subproject '${input.subproject_id}' not found`)
  }
  const removedId = subs[targetIdx].id
  const removedLower = removedId.toLowerCase()
  const remaining = subs.filter((_, idx) => idx !== targetIdx)

  let templateReplacement: string | undefined
  if (input.tasks.kind === "move") {
    const destNeedle = input.tasks.target.trim().toLowerCase()
    const dest = remaining.find(
      (s) => s.id.toLowerCase() === destNeedle || s.name.toLowerCase() === destNeedle,
    )
    if (!dest) {
      throw new Error(`Destination subproject '${input.tasks.target}' not found`)
    }
    templateReplacement = dest.id
  }

  proj.config.subprojects = remaining
  let templates_updated = 0
  proj.config.templates = proj.config.templates.map((tpl) => {
    if (tpl.default_subproject?.toLowerCase() === removedLower) {
      templates_updated += 1
      return { ...tpl, default_subproject: templateReplacement }
    }
    return tpl
  })

  let tasks_reassigned = 0
  let tasks_deleted = 0
  let task_files_deleted = 0
  const nextTasks: TaskRecord[] = []
  const now = new Date().toISOString()

  for (const row of store.tasks) {
    if (row.project_uid !== projectUid || row.task.subproject?.toLowerCase() !== removedLower) {
      nextTasks.push(row)
      continue
    }
    if (input.tasks.kind === "clear") {
      nextTasks.push({
        ...row,
        task: { ...row.task, subproject: undefined, updated_at: now },
      })
      tasks_reassigned += 1
    } else if (input.tasks.kind === "move") {
      nextTasks.push({
        ...row,
        task: { ...row.task, subproject: templateReplacement, updated_at: now },
      })
      tasks_reassigned += 1
    } else if (row.status_group === "done" && !input.tasks.include_done) {
      nextTasks.push({
        ...row,
        task: { ...row.task, subproject: undefined, updated_at: now },
      })
      tasks_reassigned += 1
    } else {
      tasks_deleted += 1
      const lowerId = row.task.id.toLowerCase()
      const hasOwnFiles = (row.task.files ?? []).some((f) => {
        const normalized = f.path.replaceAll("\\", "/").toLowerCase()
        return (
          normalized.startsWith(`.koma-data/files/${lowerId}/`) ||
          normalized.startsWith(`.tasks/files/${lowerId}/`)
        )
      })
      if (input.tasks.delete_files && hasOwnFiles) {
        task_files_deleted += 1
      }
    }
  }

  store.tasks = nextTasks
  recalculateProjectCounts()
  return {
    project: structuredClone(proj),
    removed_subproject_id: removedId,
    tasks_reassigned,
    tasks_deleted,
    task_files_deleted,
    templates_updated,
  }
}

/** Browser-preview stand-in for the core's resolution (koma-core `inheritance.rs`). */
function resolveStandInTaxonomy(config: ProjectConfig): void {
  const global = store.settings.global_taxonomy
  const o = config.overrides
  if (!o) {
    return
  }
  const hiddenBuiltin = (kind: string, id: string) =>
    global.hidden_builtins.includes(`${kind}:${id.toLowerCase()}`)
  const merge = <T extends { id: string }>(
    kind: string,
    inherited: T[],
    hidden: string[] = [],
    added: T[] = [],
  ): T[] => {
    const result = inherited
      .filter((item) => !hiddenBuiltin(kind, item.id) && !hidden.includes(item.id))
      .map((item) => added.find((a) => a.id === item.id) ?? item)
    for (const item of added) {
      if (result.some((r) => r.id === item.id)) {
        continue
      }
      const anchor = o.after?.[`${kind}:${item.id}`]
      const index = anchor === undefined ? result.length : anchor === "" ? 0 : result.findIndex((r) => r.id === anchor) + 1
      result.splice(index <= 0 && anchor !== "" ? result.length : index, 0, item)
    }
    return result
  }
  config.statuses = merge("status", structuredClone(global.statuses), o.hidden_statuses, o.added_statuses).map(
    (s, order) => ({
      ...s,
      order,
      visible_on_board:
        o.board?.[s.id] !== undefined && !o.added_statuses?.some((a) => a.id === s.id)
          ? Boolean(o.board[s.id])
          : s.visible_on_board,
    }),
  )
  config.types = merge("type", structuredClone(global.types), o.hidden_types, o.added_types)
  config.labels = merge("label", structuredClone(global.labels), o.hidden_labels, o.added_labels)
}

export function standInInheritanceReview(projectUid: string): InheritanceDifference[] {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    return []
  }
  const global = store.settings.global_taxonomy
  const out: InheritanceDifference[] = []
  const diff = <T extends { id: string; label: string }>(kind: TaxonomyKind, mine: T[], theirs: T[]) => {
    for (const item of mine) {
      const match = theirs.find((g) => g.id === item.id)
      if (!match || match.label !== item.label) {
        out.push({
          kind,
          id: item.id,
          difference: match ? "changed" : "only_in_project",
          project_label: item.label,
          global_label: match?.label ?? null,
          key: `${kind}:${item.id}`,
        })
      }
    }
    for (const g of theirs) {
      if (!mine.some((item) => item.id === g.id)) {
        out.push({
          kind,
          id: g.id,
          difference: "missing_in_project",
          project_label: null,
          global_label: g.label,
          key: `${kind}:${g.id}`,
        })
      }
    }
  }
  diff("status", proj.config.statuses, global.statuses)
  diff("type", proj.config.types, global.types)
  diff("label", proj.config.labels, global.labels)
  return out
}

export function standInApplyInheritanceReview(
  projectUid: string,
  choices: Record<string, ReviewChoice>,
): ProjectSummary {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  const overrides: ProjectOverrides = { generated: "", global_fingerprint: "stand-in" }
  for (const d of standInInheritanceReview(projectUid)) {
    if ((choices[d.key] ?? "keep_in_project") !== "keep_in_project") {
      continue
    }
    if (d.difference === "missing_in_project") {
      const key = d.kind === "status" ? "hidden_statuses" : d.kind === "type" ? "hidden_types" : "hidden_labels"
      overrides[key] = [...(overrides[key] ?? []), d.id]
    } else if (d.kind === "status") {
      const def = proj.config.statuses.find((s) => s.id === d.id)
      if (def) {
        overrides.added_statuses = [...(overrides.added_statuses ?? []), def]
      }
    } else if (d.kind === "type") {
      const def = proj.config.types.find((t) => t.id === d.id)
      if (def) {
        overrides.added_types = [...(overrides.added_types ?? []), def]
      }
    } else {
      const def = proj.config.labels.find((l) => l.id === d.id)
      if (def) {
        overrides.added_labels = [...(overrides.added_labels ?? []), def]
      }
    }
  }
  return standInUpdateProjectConfig(projectUid, { ...proj.config, overrides })
}

function isStandInProjectArchived(projectUid: string): boolean {
  return store.settings.archived_projects.includes(projectUid)
}

export function standInListTasks(filter: TaskFilter): TaskRecord[] {
  let rows = [...store.tasks]
  if (filter.project_uid) {
    rows = rows.filter((t) => t.project_uid === filter.project_uid)
  } else {
    rows = rows.filter(
      (t) =>
        !isStandInProjectArchived(t.project_uid) &&
        !requireStandInProject(t.project_uid).config.is_template,
    )
  }
  if (filter.status) {
    rows = rows.filter((t) => t.task.status.toLowerCase() === filter.status?.toLowerCase())
  }
  if (filter.group) {
    rows = rows.filter((t) => t.status_group === filter.group)
  } else if (!filter.include_archived) {
    rows = rows.filter((t) => t.status_group !== "done")
  }
  if (filter.type) {
    rows = rows.filter((t) => t.task.type.toLowerCase() === filter.type?.toLowerCase())
  }
  if (filter.quick_win_only) {
    rows = rows.filter((t) => t.task.labels.some((l) => l.toLowerCase() === "quick-win"))
  }
  if (filter.label) {
    rows = rows.filter((t) =>
      t.task.labels.some((l) => l.toLowerCase() === filter.label?.toLowerCase()),
    )
  }
  if (filter.min_priority !== null) {
    const minPrio = filter.min_priority
    rows = rows.filter((t) => t.task.priority >= minPrio)
  }
  if (filter.search?.trim()) {
    const q = filter.search.trim().toLowerCase()
    rows = rows.filter(
      (t) =>
        t.task.id.toLowerCase().includes(q) ||
        t.task.aliases.some((alias) => alias.toLowerCase().includes(q)) ||
        t.task.title.toLowerCase().includes(q) ||
        t.task.description.toLowerCase().includes(q) ||
        t.task.labels.some((label) => label.toLowerCase().includes(q)) ||
        t.task.comments.some((comment) => comment.body.toLowerCase().includes(q)),
    )
  }
  rows.sort((a, b) => b.task.priority - a.task.priority || a.task.order - b.task.order)
  if (filter.limit !== null) {
    rows = rows.slice(0, filter.limit)
  }
  return structuredClone(rows)
}

export function standInReadyTasks(projectUid: string | null, limit: number | null): TaskRecord[] {
  const candidates = store.tasks.filter((row) => {
    if (projectUid ? row.project_uid !== projectUid : isStandInProjectArchived(row.project_uid)) {
      return false
    }
    if (row.status_group !== "triage" && row.status_group !== "pending") {
      return false
    }
    return !toPreview(row).is_blocked
  })
  candidates.sort((a, b) => b.task.priority - a.task.priority || a.task.order - b.task.order)
  return structuredClone(limit !== null ? candidates.slice(0, limit) : candidates)
}

function findStandInTask(idOrAlias: string, projectUid: string | null): TaskRecord {
  const needle = idOrAlias.trim().toLowerCase()
  const found = store.tasks.find((row) => {
    if (projectUid && row.project_uid !== projectUid) {
      return false
    }
    return (
      row.task.id.toLowerCase() === needle ||
      row.task.aliases.some((alias) => alias.toLowerCase() === needle)
    )
  })
  if (!found) {
    throw new Error(`Task '${idOrAlias}' not found`)
  }
  return found
}

export function standInGetTask(idOrAlias: string, projectUid: string | null): TaskRecord {
  return structuredClone(findStandInTask(idOrAlias, projectUid))
}

export function standInGetTaskDetail(idOrAlias: string, projectUid: string | null): TaskDetail {
  const record = findStandInTask(idOrAlias, projectUid)
  const mentionIds: string[] = []
  const addMentionsFrom = (text: string) => {
    for (const match of text.matchAll(/@([A-Za-z0-9]+-\d+)/g)) {
      const id = match[1]
      if (!mentionIds.some((existing) => existing.toLowerCase() === id.toLowerCase())) {
        mentionIds.push(id)
      }
    }
  }
  addMentionsFrom(record.task.description)
  for (const comment of record.task.comments) {
    addMentionsFrom(comment.body)
  }

  const mentions: TaskPreview[] = []
  for (const id of mentionIds) {
    const needle = id.toLowerCase()
    const target = store.tasks.find(
      (r) =>
        r.task.id.toLowerCase() === needle ||
        r.task.aliases.some((alias) => alias.toLowerCase() === needle),
    )
    if (target) {
      mentions.push(toPreview(target))
    }
  }
  const blockers: TaskPreview[] = []
  for (const blockerId of record.task.blocked_by) {
    const needle = blockerId.toLowerCase()
    const target = store.tasks.find(
      (r) =>
        r.task.id.toLowerCase() === needle ||
        r.task.aliases.some((alias) => alias.toLowerCase() === needle),
    )
    if (target) {
      blockers.push(toPreview(target))
    }
  }
  const project = store.projects.find((p) => p.uid === record.project_uid)
  const checks = standInCheckList(record.project_uid)
    .filter((check) => check.tasks.some((id) => id.toLowerCase() === record.task.id.toLowerCase()))
    .map((check) => ({
      check_id: check.id,
      title: check.title,
      last_run: check.runs[check.runs.length - 1] ?? null,
      outstanding: isOngoing(record.task.labels)
        ? asksForCheck(check, record)
        : record.status_group !== "done" && !humanPassedSince(check, record.task.review_since),
    }))
  return {
    record: structuredClone(record),
    mentions,
    blockers,
    checks,
    files: (record.task.files ?? []).map((file) => ({
      path: file.path,
      title: file.title ?? null,
      comment_id: file.comment_id,
      absolute_path: `${project?.path ?? ""}\\${file.path.replaceAll("/", "\\")}`,
      // The preview has no disk; a file named "missing" stands in for a moved one.
      exists: !file.path.toLowerCase().includes("missing"),
    })),
  }
}

/** Mirrors the core: a description left exactly as a Discard Untouched Description template wrote it is dropped. */
function standInTemplateDescription(
  proj: ProjectSummary,
  input: CreateTaskInput,
): {
  description: string
  templateId: string | undefined
  defaultSubproject: string | undefined
  checks: string[]
} {
  const allTemplates = [...proj.config.templates, ...store.settings.global_templates]
  const byId = (id: string | null | undefined) =>
    id ? allTemplates.find((candidate) => candidate.id.toLowerCase() === id.toLowerCase()) : undefined
  const fallbackId = proj.config.default_template ?? store.settings.default_template ?? null
  const explicitTemplate = input.template_id?.trim()
  let template: Template | undefined
  if (explicitTemplate) {
    template = byId(explicitTemplate)
  } else if (input.type?.trim()) {
    const matched = findTemplateForTaskType(
      input.type.trim(),
      store.settings.global_templates,
      proj.config.templates,
    )
    if (matched) {
      template = matched
    } else {
      const candidate = byId(fallbackId)
      if (
        candidate &&
        (!candidate.default_type ||
          candidate.default_type.toLowerCase() === input.type.trim().toLowerCase())
      ) {
        template = candidate
      }
    }
  } else {
    template = byId(fallbackId)
  }
  const description = input.description ?? template?.body ?? ""
  const defaultSubproject = template?.default_subproject ?? undefined
  if (template?.discard_untouched_body && description.trim() === template.body.trim()) {
    return { description: "", templateId: template.id, defaultSubproject, checks: template.checks ?? [] }
  }
  return {
    description: template ? dropEmptySections(template, description) : description,
    templateId: template?.id,
    checks: template?.checks ?? [],
    defaultSubproject,
  }
}


export function standInCreateTask(input: CreateTaskInput): TaskRecord {
  const proj = store.projects.find((p) => p.uid === input.project_uid)
  if (!proj) {
    throw new Error(`Project '${input.project_uid}' not found`)
  }
  const fromTemplate = standInTemplateDescription(proj, input)
  const rawSubproject = input.subproject?.trim() || fromTemplate.defaultSubproject?.trim()
  const nextNum = proj.next_id
  proj.next_id += 1
  proj.config.next_id = proj.next_id

  const statusId =
    input.status ?? newTaskDefaults(proj.config, proj.config, store.settings).status?.id ?? "pending"
  const group: StatusGroup =
    proj.config.statuses.find((s) => s.id === statusId)?.group ?? "triage"
  const now = nowIso()
  const record: TaskRecord = {
    internal_uid: `task-${crypto.randomUUID()}`,
    project_uid: proj.uid,
    project_name: proj.name,
    project_prefix: proj.prefix,
    status_group: group,
    task: {
      schema_version: 1,
      id: `${proj.prefix}-${String(nextNum).padStart(3, "0")}`,
      aliases: [],
      title: input.title,
      description: fromTemplate.description,
      type: input.type ?? newTaskDefaults(proj.config, proj.config, store.settings).type?.id ?? "feature",
      status: statusId,
      priority: input.priority ?? 5,
      labels: input.labels ?? [],
      order: 1000 * (store.tasks.filter((t) => t.project_uid === proj.uid).length + 1),
      parent: input.parent,
      blocked_by: input.blocked_by ?? [],
      related: input.related ?? [],
      effort: input.effort ?? undefined,
      subproject:
        rawSubproject
          ? proj.config.subprojects?.find(
              (sub) =>
                sub.id.toLowerCase() === rawSubproject.toLowerCase() ||
                sub.name.toLowerCase() === rawSubproject.toLowerCase(),
            )?.id ?? undefined
          : undefined,
      comments: [],
      template: fromTemplate.templateId,
      changelog_entry: input.changelog_entry?.trim() || undefined,
      changelog_icon: input.changelog_icon?.trim().toLowerCase() || undefined,
      include_in_changelog: input.include_in_changelog ?? true,
      created_at: now,
      updated_at: now,
      closed_at: group === "done" ? now : null,
    },
  }
  store.tasks.push(record)
  for (const id of fromTemplate.checks) {
    if (standInCheckTemplates(proj.uid).some((template) => template.id === id)) {
      standInCreateCheck(proj.uid, { title: "", template: id, tasks: [record.task.id] })
    }
  }
  recalculateProjectCounts()
  return structuredClone(record)
}

export function standInUpdateTask(
  idOrAlias: string,
  projectUid: string | null,
  input: UpdateTaskInput,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const proj = store.projects.find((p) => p.uid === row.project_uid)
  const now = nowIso()

  if (input.title !== null) {
    row.task.title = input.title
  }
  let typeChanged = false
  if (input.type !== null) {
    typeChanged = input.type.toLowerCase() !== row.task.type.toLowerCase()
    row.task.type = input.type
  }
  if (typeChanged) {
    row.task.template = findTemplateForTaskType(
      row.task.type,
      store.settings.global_templates,
      proj?.config.templates ?? [],
    )?.id
  } else {
    const storedTemplate = findTemplate(
      row.task.template,
      store.settings.global_templates,
      proj?.config.templates ?? [],
    )
    if (
      storedTemplate?.default_type &&
      storedTemplate.default_type.toLowerCase() !== row.task.type.toLowerCase()
    ) {
      row.task.template = findTemplateForTaskType(
        row.task.type,
        store.settings.global_templates,
        proj?.config.templates ?? [],
      )?.id
    }
  }
  if (input.description !== null) {
    const template = resolveTaskTemplate(
      row.task.type,
      row.task.template,
      store.settings.global_templates,
      proj?.config.templates ?? [],
    )
    row.task.description = template
      ? dropEmptySections(template, input.description)
      : input.description
  }
  if (input.status !== null) {
    row.task.status = input.status
    const nextGroup = proj?.config.statuses.find((s) => s.id === input.status)?.group ?? "pending"
    if (nextGroup === "review" && row.status_group !== "review") {
      row.task.review_since = now
    }
    if (nextGroup === "review" || nextGroup === "done") {
      row.task.labels = row.task.labels.filter((label) => label.toLowerCase() !== SENT_BACK_LABEL)
    }
    row.status_group = nextGroup
    row.task.closed_at = nextGroup === "done" ? now : null
  }
  if (input.priority !== null) {
    row.task.priority = input.priority
  }
  if (input.labels !== null) {
    row.task.labels = [...input.labels]
  }
  if (input.parent !== undefined) {
    row.task.parent = input.parent
  }
  if (input.blocked_by !== null) {
    row.task.blocked_by = [...input.blocked_by]
  }
  if (input.related) {
    row.task.related = [...input.related]
  }
  if (input.add_labels || input.remove_labels) {
    const removals = (input.remove_labels ?? []).map((label) => label.toLowerCase())
    const kept = row.task.labels.filter((label) => !removals.includes(label.toLowerCase()))
    for (const label of input.add_labels ?? []) {
      if (!kept.some((existing) => existing.toLowerCase() === label.toLowerCase())) {
        kept.push(label.toLowerCase())
      }
    }
    row.task.labels = kept
  }
  if (input.notes !== undefined) {
    row.task.notes = input.notes?.trim() ? input.notes : undefined
  }
  if (input.effort !== undefined) {
    row.task.effort = input.effort ?? undefined
  }
  if (input.subproject !== undefined) {
    row.task.subproject = input.subproject ?? undefined
  }
  if (input.changelog_entry !== undefined) {
    row.task.changelog_entry = input.changelog_entry?.trim() || undefined
  }
  if (input.changelog_icon !== undefined) {
    row.task.changelog_icon = input.changelog_icon?.trim().toLowerCase() || undefined
  }
  if (input.include_in_changelog !== undefined) {
    row.task.include_in_changelog = input.include_in_changelog
  }
  row.task.updated_at = now
  recalculateProjectCounts()
  return structuredClone(row)
}

export function standInReorderTask(input: ReorderTaskInput): TaskRecord[] {
  const row = findStandInTask(input.task_id, input.project_uid)
  const proj = store.projects.find((p) => p.uid === input.project_uid)
  const group = proj?.config.statuses.find((s) => s.id === input.target_status)?.group ?? "pending"
  const now = nowIso()

  row.task.status = input.target_status
  row.status_group = group
  row.task.closed_at = group === "done" ? now : null
  if (input.prev_order !== null && input.next_order !== null) {
    row.task.order = (input.prev_order + input.next_order) / 2
  } else if (input.next_order !== null) {
    row.task.order = input.next_order / 2
  } else if (input.prev_order !== null) {
    row.task.order = input.prev_order + 1000
  }
  row.task.updated_at = now
  recalculateProjectCounts()

  return structuredClone(
    store.tasks
      .filter((t) => t.project_uid === input.project_uid && t.task.status === input.target_status)
      .sort((a, b) => a.task.order - b.task.order),
  )
}

export function standInAddComment(
  idOrAlias: string,
  projectUid: string | null,
  input: AddCommentInput,
): TaskRecord {
  const body = input.body.trim()
  if (!body) {
    throw new Error("Comment body cannot be empty")
  }
  const row = findStandInTask(idOrAlias, projectUid)
  const now = nowIso()
  const commentId = `c-${crypto.randomUUID()}`
  const files = [...(row.task.files ?? [])]
  for (const fileInput of input.files ?? []) {
    let path = fileInput.path?.trim().replaceAll("\\", "/") ?? ""
    if (fileInput.new_file) {
      const name = fileInput.new_file.trim()
      path = `.koma-data/files/${row.task.id}/${name.includes(".") ? name : `${name}.md`}`
    }
    if (!path) {
      throw new Error("Pass exactly one of path or new_file")
    }
    const existing = files.find(
      (file) => file.path.toLowerCase() === path.toLowerCase() && file.comment_id === commentId,
    )
    if (existing) {
      if (fileInput.title) {
        existing.title = fileInput.title
      }
    } else {
      files.push({ path, title: fileInput.title ?? undefined, comment_id: commentId })
    }
  }
  row.task.comments.push({
    id: commentId,
    author: input.author,
    author_type: input.author_type,
    ...(input.author_type === "agent" && input.reasoning_effort
      ? { reasoning_effort: input.reasoning_effort }
      : {}),
    body,
    created_at: now,
    updated_at: now,
  })
  row.task.files = files
  row.task.updated_at = now
  return structuredClone(row)
}

export function standInAddDeferralNote(
  idOrAlias: string,
  projectUid: string | null,
  input: DeferralNoteInput,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const body = buildDeferralComment(input.why_deferred, input.trigger)
  if (!body) {
    throw new Error("Give why_deferred, trigger, or both")
  }
  if (row.status_group !== "parked") {
    throw new Error(`Task '${row.task.id}' is not parked`)
  }
  return standInAddComment(row.task.id, row.project_uid, {
    author: input.author,
    author_type: input.author_type,
    body,
    reasoning_effort: input.reasoning_effort,
  })
}

const standInReleaseDrafts = new Map<string, ReleaseRecord>()
const standInPublishedReleases = new Map<string, ReleaseRecord[]>()

function standInCategoryHeading(key: string): string {
  const lower = key.toLowerCase()
  if (lower === "feature") return "Features"
  if (lower === "improvement") return "Improved"
  if (lower === "bug") return "Fixed"
  if (lower === "breaking-change") return "Breaking"
  return key
}

function standInCategoryKey(taskType: string, labels: readonly string[]): string {
  return labels.some((l) => l.toLowerCase() === "breaking-change") ? "breaking-change" : taskType
}

function standInCategoryRank(key: string): number {
  const lower = key.toLowerCase()
  if (lower === "feature") return 0
  if (lower === "improvement") return 1
  if (lower === "bug") return 2
  if (lower === "breaking-change") return 3
  return 4
}

function standInSectionBody(
  items: ReadonlyArray<{
    task_type: string
    entry: string
    icon?: string | null
    labels?: readonly string[]
  }>,
): string {
  if (items.length === 0) return ""
  const grouped = new Map<string, string[]>()
  for (const item of items) {
    const key = standInCategoryKey(item.task_type, item.labels ?? [])
    const list = grouped.get(key) ?? []
    const entry = item.entry.trim().replace(/\n/g, " ")
    const icon = item.icon?.trim().toLowerCase()
    list.push(icon && !entry.includes("<!-- icon:") ? `${entry} <!-- icon: ${icon} -->` : entry)
    grouped.set(key, list)
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => standInCategoryRank(a) - standInCategoryRank(b))
    .map(([key, lines]) => `### ${standInCategoryHeading(key)}\n\n${lines.map((l) => `- ${l}`).join("\n")}`)
    .join("\n\n")
}

function standInStripHeading(markdown: string): string {
  const trimmed = markdown.replace(/\r\n/g, "\n").trim()
  const lines = trimmed.split("\n")
  if (lines[0] && /^##\s+v?\d+\.\d+/.test(lines[0].trim())) {
    return lines.slice(1).join("\n").trim()
  }
  return trimmed
}

function standInInferKind(version: string): ReleaseKind {
  const parts = version.replace(/^v/i, "").split(".").map((p) => Number.parseInt(p, 10))
  if (Number.isFinite(parts[2]) && parts[2] > 0) return "patch"
  if (Number.isFinite(parts[1]) && parts[1] > 0) return "minor"
  return "major"
}

/** Preview-only changelog or dev ledger mirroring `koma-core`. */
export function standInChangelogPreview(projectUid: string, range: ChangelogRange): ChangelogPreview {
  const view = range.view ?? "changelog"
  const subFilter = range.subproject?.trim() || null
  const matchingRows = store.tasks
    .filter((row) => row.project_uid === projectUid)
    .filter((row) =>
      view === "ledger"
        ? row.status_group === "done"
        : row.status_group === "done" || (Boolean(range.include_review) && row.status_group === "review"),
    )
    .filter((row) => {
      if (!subFilter) return true
      if (subFilter.toLowerCase() === "none") return !row.task.subproject
      return row.task.subproject?.toLowerCase() === subFilter.toLowerCase()
    })
    .filter((row) => view === "ledger" || row.task.include_in_changelog !== false)
    .filter((row) => {
      if (row.status_group === "review") return true
      if (!range.since_date) return true
      return (row.task.closed_at ?? "").slice(0, 10) >= range.since_date.slice(0, 10)
    })

  const items = matchingRows
    .filter((row) => view === "ledger" || (row.task.changelog_entry ?? "").trim().length > 0)
    .map((row) => ({
      id: row.task.id,
      task_type: row.task.type,
      entry: (row.task.changelog_entry ?? "").trim() || row.task.title,
      icon: row.task.changelog_icon,
      title: row.task.title,
      status_group: row.status_group,
      include_in_changelog: row.task.include_in_changelog !== false,
      subproject: row.task.subproject,
      labels: row.task.labels,
      done_version: row.task.done_version ?? null,
      closed_at: row.task.closed_at,
    }))

  const markdown =
    view === "ledger"
      ? [
          "# Dev Ledger",
          "",
          "<!-- Auto-generated by Koma from .tasks/ — do not edit by hand. -->",
          "",
          ...items.map((item) => {
            const internal = !item.include_in_changelog || item.entry === item.title ? " *(internal)*" : ""
            return `- **${item.id}** - ${item.entry}${internal}`
          }),
        ].join("\n") + "\n"
      : items.length === 0
        ? ""
        : `## 0.4.2 - ${nowIso().slice(0, 10)}\n\n${standInSectionBody(items)}\n`

  return {
    current_version: "0.4.2",
    since: range.since_version ?? range.since_date ?? null,
    items,
    markdown,
  }
}

export function standInReleaseWorkspace(
  projectUid: string,
  targetVersion: string | null = null,
  kind: ReleaseKind | null = null,
): ReleaseWorkspace {
  const proj = store.projects.find((p) => p.uid === projectUid)
  const draft = standInReleaseDrafts.get(projectUid) ?? null
  const published = [...(standInPublishedReleases.get(projectUid) ?? [])]
  const currentVersion = "0.4.2"
  const latestPublished = pickLatestSemver([
    ...published.map((r) => r.version),
    ...(proj?.config.changelog_publishes ?? []).map((p) => p.version),
  ])
  const explicitVersion = targetVersion?.trim() || null
  const resolvedKind: ReleaseKind =
    kind ??
    (explicitVersion ? classifyReleaseKind(explicitVersion) : null) ??
    draft?.kind ??
    "patch"
  const draftVersion = draft && (!kind || draft.kind === kind) ? draft.version : null
  const resolvedVersion =
    explicitVersion ??
    draftVersion ??
    suggestTargetVersion(currentVersion, latestPublished, resolvedKind) ??
    currentVersion
  const unreleased = store.tasks
    .filter(
      (row) =>
        row.project_uid === projectUid &&
        row.status_group === "done" &&
        row.task.include_in_changelog !== false &&
        (row.task.changelog_entry ?? "").trim().length > 0,
    )
    .map((row) => ({
      id: row.task.id,
      task_type: row.task.type,
      entry: (row.task.changelog_entry ?? "").trim(),
      icon: row.task.changelog_icon,
      title: row.task.title,
      status_group: row.status_group,
      include_in_changelog: true,
      subproject: row.task.subproject,
      labels: row.task.labels,
      done_version: row.task.done_version ?? null,
      closed_at: row.task.closed_at,
    }))

  const clusters: ReleaseCluster[] = []
  const bySub = new Map<string, string[]>()
  for (const item of unreleased) {
    if (item.subproject) {
      const list = bySub.get(item.subproject) ?? []
      list.push(item.id)
      bySub.set(item.subproject, list)
    }
  }
  for (const [sub, ids] of bySub) {
    if (ids.length >= 2) {
      clusters.push({ id: `sub-${sub}`, label: sub, reason: "Shared Subproject", task_ids: ids })
    }
  }

  return {
    current_version: "0.4.2",
    target_version: resolvedVersion,
    kind: resolvedKind,
    changelog_path: proj?.config.changelog_path?.trim() || "CHANGELOG.md",
    draft: draft ? structuredClone(draft) : null,
    seeded_markdown: standInSectionBody(unreleased),
    unreleased_tasks: unreleased,
    clusters,
    collapsible_patch_sections:
      resolvedKind === "patch"
        ? []
        : published.filter((r) => r.kind === "patch" && !r.superseded_by).map((r) => r.version),
    superseding_release_versions:
      resolvedKind === "patch"
        ? []
        : published.filter((r) => r.kind === "patch" && !r.superseded_by).map((r) => r.version),
    published: structuredClone(published),
  }
}

export function standInSaveReleaseDraft(
  projectUid: string,
  input: SaveReleaseDraftInput,
): ReleaseRecord {
  const existing = standInReleaseDrafts.get(projectUid)
  const now = nowIso()
  const record: ReleaseRecord = {
    schema_version: 1,
    version: input.version.trim(),
    kind: input.kind ?? standInInferKind(input.version),
    status: "draft",
    source_task_ids: input.source_task_ids ?? existing?.source_task_ids ?? [],
    markdown: standInStripHeading(input.markdown),
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
  standInReleaseDrafts.set(projectUid, record)
  return structuredClone(record)
}

export function standInDiscardReleaseDraft(projectUid: string): void {
  standInReleaseDrafts.delete(projectUid)
}

export function standInPublishRelease(
  projectUid: string,
  input: PublishReleaseInput,
): PublishReleaseResult {
  const ws = standInReleaseWorkspace(projectUid, input.version ?? null, input.kind ?? null)
  const version = input.version?.trim() || ws.target_version
  const kind = input.kind ?? ws.kind
  const markdown = standInStripHeading(input.markdown ?? ws.draft?.markdown ?? ws.seeded_markdown)
  const now = nowIso()
  const record: ReleaseRecord = {
    schema_version: 1,
    version,
    kind,
    status: "published",
    published_at: now,
    source_task_ids:
      input.source_task_ids ?? ws.draft?.source_task_ids ?? ws.unreleased_tasks.map((t) => t.id),
    markdown,
    created_at: now,
    updated_at: now,
  }
  const existing = (standInPublishedReleases.get(projectUid) ?? []).filter(
    (r) => r.version !== version,
  )
  const superseded: string[] = []
  const nextList = existing.map((r) => {
    if (kind !== "patch" && r.kind === "patch" && !r.superseded_by) {
      superseded.push(r.version)
      return { ...r, superseded_by: version, updated_at: now }
    }
    return r
  })
  nextList.unshift(record)
  standInPublishedReleases.set(projectUid, nextList)
  standInReleaseDrafts.delete(projectUid)
  return {
    release: structuredClone(record),
    wrote_changelog: markdown.trim().length > 0 || superseded.length > 0,
    changelog_path: ws.changelog_path,
    collapsed_sections: superseded,
    superseded_releases: superseded,
  }
}

export function standInUpdatePublishedRelease(
  projectUid: string,
  input: UpdatePublishedReleaseInput,
): PublishReleaseResult {
  const list = standInPublishedReleases.get(projectUid) ?? []
  const target = list.find((r) => r.version === input.version)
  if (!target) {
    throw new Error(`Release '${input.version}' not found`)
  }
  target.markdown = standInStripHeading(input.markdown)
  target.updated_at = nowIso()
  const proj = store.projects.find((p) => p.uid === projectUid)
  return {
    release: structuredClone(target),
    wrote_changelog: input.update_changelog_file,
    changelog_path: proj?.config.changelog_path?.trim() || "CHANGELOG.md",
    collapsed_sections: [],
    superseded_releases: [],
  }
}

function standInPairSettled(a: TaskRecord, b: TaskRecord): boolean {
  const lists = (from: TaskRecord, to: TaskRecord) =>
    [...(from.task.related ?? []), ...(from.task.not_duplicates ?? [])].some(
      (id) => id.toLowerCase() === to.task.id.toLowerCase(),
    )
  return lists(a, b) || lists(b, a)
}

export function standInSimilarTasks(query: SimilarTasksQuery): SimilarTask[] {
  const words = meaningfulWords(query.title)
  if (words.length === 0) {
    return []
  }
  const excluded = query.exclude_id ? findStandInTask(query.exclude_id, null) : null
  return store.tasks
    .filter((row) => !query.same_project_only || row.project_uid === query.project_uid)
    .filter((row) => !excluded || (row !== excluded && !standInPairSettled(excluded, row)))
    .map((row) => ({ row, score: titleOverlap(words, row.task.title) }))
    .filter(({ score }) => score >= MIN_SIMILARITY)
    .sort((a, b) => {
      const rank = (row: TaskRecord) =>
        (row.project_uid === query.project_uid ? 0 : 2) + (row.status_group === "done" ? 1 : 0)
      return rank(a.row) - rank(b.row) || b.score - a.score
    })
    .slice(0, query.limit ?? 5)
    .map(({ row, score }) => ({ task: toPreview(row), score: Math.round(score * 100) / 100 }))
}

export function standInFindDuplicates(projectUid: string): DuplicatePair[] {
  const pairs: DuplicatePair[] = []
  const seen = new Set<string>()
  for (const row of store.tasks) {
    if (row.project_uid !== projectUid || row.status_group === "done") {
      continue
    }
    for (const found of standInSimilarTasks({
      title: row.task.title,
      project_uid: projectUid,
      exclude_id: row.task.id,
      same_project_only: true,
    })) {
      const key = [row.task.id, found.task.id].sort().join("|")
      if (found.task.status_group !== "done" && !seen.has(key)) {
        seen.add(key)
        pairs.push({ first: toPreview(row), second: found.task, score: found.score })
      }
    }
  }
  return pairs.sort((a, b) => b.score - a.score)
}

export function standInDismissDuplicate(
  idOrAlias: string,
  otherId: string,
  projectUid: string | null,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const other = findStandInTask(otherId, null)
  if (!standInPairSettled(row, other)) {
    row.task.not_duplicates = [...(row.task.not_duplicates ?? []), other.task.id]
    row.task.updated_at = nowIso()
  }
  return structuredClone(row)
}

function standInSaveFiles(row: TaskRecord, files: TaskFile[]): TaskRecord {
  row.task.files = files
  row.task.updated_at = nowIso()
  return structuredClone(row)
}

export function standInAddTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  input: AddTaskFileInput,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const commentId = input.comment_id?.trim() || undefined
  if (commentId && !row.task.comments.some((comment) => comment.id === commentId)) {
    throw new Error(`Comment '${commentId}' not found on ${row.task.id}`)
  }
  const files = [...(row.task.files ?? [])]
  let path = input.path?.trim().replaceAll("\\", "/") ?? ""
  if (input.new_file) {
    const name = input.new_file.trim()
    path = `.koma-data/files/${row.task.id}/${name.includes(".") ? name : `${name}.md`}`
  }
  if (!path) {
    throw new Error("Pass exactly one of path or new_file")
  }
  const existing = files.find(
    (file) =>
      file.path.toLowerCase() === path.toLowerCase() && (file.comment_id ?? undefined) === commentId,
  )
  if (existing) {
    if (input.title) {
      existing.title = input.title
    }
  } else {
    files.push({ path, title: input.title ?? undefined, comment_id: commentId })
  }
  return standInSaveFiles(row, files)
}

export function standInRemoveTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
  commentId: string | null = null,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const targetComment = commentId?.trim() || undefined
  return standInSaveFiles(
    row,
    (row.task.files ?? []).filter(
      (file) =>
        !(
          file.path.toLowerCase() === path.toLowerCase() &&
          (file.comment_id ?? undefined) === targetComment
        ),
    ),
  )
}

export function standInReadTaskFilePreview(
  idOrAlias: string,
  projectUid: string | null,
  path: string,
): TaskFilePreview {
  const row = findStandInTask(idOrAlias, projectUid)
  const normalized = path.replaceAll("\\", "/")
  const linked = (row.task.files ?? []).some(
    (file) => file.path.replaceAll("\\", "/").toLowerCase() === normalized.toLowerCase(),
  )
  if (!linked) {
    throw new Error(`File '${path}' is not linked to ${row.task.id}`)
  }
  const fileName = normalized.split("/").pop() ?? normalized
  const lower = fileName.toLowerCase()
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : ""

  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "ico", "svg"].includes(ext)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" rx="16" fill="#1e293b"/><rect x="40" y="40" width="560" height="280" rx="12" fill="#0f172a" stroke="#38bdf8" stroke-width="2"/><text x="320" y="176" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#e2e8f0">${fileName}</text><text x="320" y="210" text-anchor="middle" font-family="monospace" font-size="13" fill="#94a3b8">Browser Preview Mock Image</text></svg>`
    return {
      path: normalized,
      file_name: fileName,
      kind: "image",
      mime_type: "image/svg+xml",
      size_bytes: svg.length,
      truncated: false,
      data_base64: btoa(svg),
    }
  }
  if (ext === "md" || ext === "markdown") {
    const markdown = `# ${fileName}\n\n> [!note]\n> Read-only preview mock rendered via \`MarkdownBody\`.\n\n| Feature | Status |\n| --- | --- |\n| Tables | Ready |\n| Mentions | @KOTO-001 |\n`
    return {
      path: normalized,
      file_name: fileName,
      kind: "markdown",
      mime_type: "text/markdown",
      size_bytes: markdown.length,
      truncated: false,
      text: markdown,
    }
  }
  if (ext === "html" || ext === "htm") {
    const html = `<!doctype html><html><body style="font-family:system-ui;padding:24px;background:#f8fafc;color:#0f172a"><h2>${fileName}</h2><p>Interactive sandboxed mockup.</p><button onclick="document.getElementById('c').textContent=Number(document.getElementById('c').textContent)+1">Clicks: <span id="c">0</span></button></body></html>`
    return {
      path: normalized,
      file_name: fileName,
      kind: "html",
      mime_type: "text/html",
      size_bytes: html.length,
      truncated: false,
      text: html,
    }
  }
  if (ext === "pdf") {
    const pdf = `%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`
    return {
      path: normalized,
      file_name: fileName,
      kind: "pdf",
      mime_type: "application/pdf",
      size_bytes: pdf.length,
      truncated: false,
      data_base64: btoa(pdf),
    }
  }
  if (["exe", "dll", "zip", "7z", "bin", "mp4", "mp3", "docx", "xlsx"].includes(ext)) {
    return {
      path: normalized,
      file_name: fileName,
      kind: "unsupported",
      mime_type: "application/octet-stream",
      size_bytes: 2048,
      truncated: false,
    }
  }
  const text = `// Preview mock for ${normalized}\nexport function hello(): string {\n  return "Read-only preview ready"\n}\n`
  return {
    path: normalized,
    file_name: fileName,
    kind: "text",
    mime_type: "text/plain",
    size_bytes: text.length,
    truncated: false,
    text,
  }
}

export function standInRelinkTaskFile(
  idOrAlias: string,
  projectUid: string | null,
  oldPath: string,
  newPath: string,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  return standInSaveFiles(
    row,
    (row.task.files ?? []).map((file) =>
      file.path.toLowerCase() === oldPath.toLowerCase()
        ? { ...file, path: newPath.replaceAll("\\", "/") }
        : file,
    ),
  )
}

export function standInDeleteTask(idOrAlias: string, projectUid: string | null): void {
  const row = findStandInTask(idOrAlias, projectUid)
  store.tasks = store.tasks.filter((t) => t.internal_uid !== row.internal_uid)
  recalculateProjectCounts()
}

export function standInMoveTask(input: MoveTaskInput): MoveTaskResult {
  const row = findStandInTask(input.task_id, null)
  const target = store.projects.find((p) => p.uid === input.target_project_uid)
  if (!target) {
    throw new Error(`Target project '${input.target_project_uid}' not found`)
  }
  const oldId = row.task.id
  const nextNum = target.next_id
  target.next_id += 1
  const newId = `${target.prefix}-${String(nextNum).padStart(3, "0")}`
  row.task.aliases.push(oldId)
  row.task.id = newId
  row.project_uid = target.uid
  row.project_name = target.name
  row.project_prefix = target.prefix
  row.task.updated_at = nowIso()
  recalculateProjectCounts()
  return {
    old_id: oldId,
    new_id: newId,
    task: structuredClone(row.task),
    rewritten_task_ids: [],
    warnings: [],
  }
}

export function standInListTemplates(projectUid: string | null): Template[] {
  const proj = projectUid ? store.projects.find((p) => p.uid === projectUid) : undefined
  const merged = [...store.settings.global_templates]
  if (proj) {
    for (const tmpl of proj.config.templates) {
      if (!merged.some((g) => g.id === tmpl.id)) {
        merged.push(tmpl)
      }
    }
  }
  return structuredClone(merged)
}

let standInLegacyFolders: Array<{ project_uid: string; project_name: string; tasks_path: string }> = [
  {
    project_uid: TSUN_UID,
    project_name: "Tsundoku",
    tasks_path: "D:\\Projects\\Tsundoku\\.tasks",
  },
]

export function standInRelinkProjectPath(projectUid: string, newPath: string): ProjectSummary {
  const proj = store.projects.find((p) => p.uid === projectUid)
  if (!proj) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  proj.path = newPath.trim()
  proj.path_exists = true
  return structuredClone(proj)
}

export function standInPreviewSmartRelink(
  scanRoot: string | null,
  onlyMissing: boolean,
): SmartRelinkCandidate[] {
  const root = scanRoot?.trim() || "D:\\Projects"
  return store.projects
    .filter((proj) => !onlyMissing || !proj.path_exists)
    .map((proj) => ({
      project_uid: proj.uid,
      project_name: proj.name,
      project_prefix: proj.prefix,
      previous_path: proj.path,
      path_exists: proj.path_exists,
      matched_path: `${root}\\${proj.name}`,
      match_kind: "tracker_uuid",
      alternatives: [],
    }))
}

export function standInApplySmartRelink(items: ApplySmartRelinkItem[]): ApplySmartRelinkResult {
  let relinked_count = 0
  for (const item of items) {
    if (!item.new_path.trim()) {
      continue
    }
    standInRelinkProjectPath(item.project_uid, item.new_path)
    relinked_count += 1
  }
  return {
    relinked_count,
    projects: standInListProjects(),
  }
}

export function standInInspectLegacyTasksFolders(): LegacyTasksSummary {
  return {
    project_count: standInLegacyFolders.length,
    projects: structuredClone(standInLegacyFolders),
  }
}

export function standInRemoveLegacyTasksFolders(): RemoveLegacyTasksResult {
  const removed_paths = standInLegacyFolders.map((entry) => entry.tasks_path)
  standInLegacyFolders = []
  return {
    removed_count: removed_paths.length,
    removed_paths,
  }
}

// Manual checks (preview only): kept in memory per project, with the same outstanding rule as the core.
const standInChecks: Record<string, Check[]> = {}
let standInChecksSeeded = false

function ensureStandInChecksSeeded(): void {
  if (standInChecksSeeded) {
    return
  }
  standInChecksSeeded = true
  const firstProj = store.projects[0]
  if (!firstProj) {
    return
  }
  const projectTasks = store.tasks.filter((row) => row.project_uid === firstProj.uid)
  const reviewTask = projectTasks.find((row) => row.status_group === "review") ?? projectTasks[0]
  const doneTask = projectTasks.find((row) => row.status_group === "done")
  const now = nowIso()

  standInChecks[firstProj.uid] = [
    {
      schema_version: 1,
      id: "split-inbox-structured-checks",
      title: "Split Inbox Workspace and Tri-State Runner",
      sections: {
        main: [
          {
            header: "Core Runner Flow",
            items: [
              {
                id: "m-1",
                text: "Click a check item to mark it Passed, then right-click another row to mark it Failed.",
                expected: "Inline failure note input appears and auto-focuses without opening a browser menu.",
              },
              {
                id: "m-2",
                text: "Click Pass All Main and confirm the derived run result updates to Passed.",
                expected: "Main progress bar fills green even while Sub stays collapsed.",
              },
            ],
          },
        ],
        sub: [
          {
            header: "Edge Cases",
            items: [
              {
                id: "s-1",
                text: "Toggle Has Untested Items in the left rail and verify filtering.",
                expected: "Only checks whose last human run left items untested remain visible.",
              },
            ],
          },
        ],
      },
      steps: "",
      expected: "",
      tasks: reviewTask ? [reviewTask.task.id] : [],
      runs: [
        {
          id: crypto.randomUUID(),
          result: "passed",
          evidence: "All automated core and frontend tests passed.",
          author: "Gemini",
          author_type: "agent",
          ran_at: now,
        },
      ],
      created_at: now,
      updated_at: now,
    },
    {
      schema_version: 1,
      id: "legacy-auto-grow-preview",
      title: "Auto-Grow Multi-Line Text Boxes",
      steps: "1. Focus a multi-line box.\n2. Paste 30+ lines to exceed 45% viewport height.\n3. Blur and verify resting height.",
      expected: "Expands up to 45vh while focused and collapses cleanly on blur.",
      tasks: reviewTask ? [reviewTask.task.id] : [],
      runs: [
        {
          id: crypto.randomUUID(),
          result: "partial",
          evidence: "Hook unit tests passed; live desktop check pending.",
          author: "Gemini",
          author_type: "agent",
          ran_at: now,
        },
      ],
      created_at: now,
      updated_at: now,
    },
    {
      schema_version: 1,
      id: "changelog-icons-verified-main-only",
      title: "Changelog Entry Icons and Preview",
      sections: {
        main: [
          {
            items: [
              { id: "m-1", text: "Pick a Lucide icon next to Changelog Entry." },
              { id: "m-2", text: "Open Preview What's New and verify inline icon renders." },
            ],
          },
        ],
        sub: [
          {
            header: "Ledger Edge Cases",
            items: [
              { id: "s-1", text: "Confirm .tasks/ledger.md stays free of icon comments." },
            ],
          },
        ],
      },
      steps: "",
      expected: "",
      tasks: doneTask ? [doneTask.task.id] : [],
      runs: [
        {
          id: crypto.randomUUID(),
          result: "passed",
          evidence: "Main flow looks crisp; skipped ledger file check for now.",
          author: "Fuzen",
          author_type: "human",
          ran_at: now,
          item_results: [
            { item_id: "m-1", tier: "main", text: "Pick a Lucide icon next to Changelog Entry.", status: "passed" },
            { item_id: "m-2", tier: "main", text: "Open Preview What's New and verify inline icon renders.", status: "passed" },
            { item_id: "s-1", tier: "sub", header: "Ledger Edge Cases", text: "Confirm .tasks/ledger.md stays free of icon comments.", status: "untested" },
          ],
        },
      ],
      created_at: now,
      updated_at: now,
    },
  ]
}

function standInCheckList(projectUid: string): Check[] {
  ensureStandInChecksSeeded()
  standInChecks[projectUid] ??= []
  return standInChecks[projectUid]
}

function humanPassedSince(check: Check, since: string | undefined): boolean {
  return check.runs.some(
    (run) =>
      run.author_type === "human" && run.result === "passed" && (!since || run.ran_at >= since),
  )
}

/** The latest pass of an ongoing task while it is open, after which its checks are asked again. */
function openPassAt(record: TaskRecord): string | undefined {
  return isOngoing(record.task.labels) &&
    record.status_group !== "done" &&
    record.status_group !== "parked"
    ? (lastPassAt(record.task.comments) ?? undefined)
    : undefined
}

function asksForCheck(check: Check, record: TaskRecord): boolean {
  const since = openPassAt(record)
  return (
    (since !== undefined || record.status_group === "review") &&
    !humanPassedSince(check, since ?? record.task.review_since)
  )
}

function standInLinkedTasks(projectUid: string, check: Check): TaskRecord[] {
  return check.tasks.flatMap(
    (id) =>
      store.tasks.find(
        (row) =>
          row.project_uid === projectUid && row.task.id.toLowerCase() === id.toLowerCase(),
      ) ?? [],
  )
}

export function standInListChecks(projectUid: string): CheckSummary[] {
  return standInCheckList(projectUid).map((check) => ({
    check: structuredClone(check),
    last_run: check.runs[check.runs.length - 1] ?? null,
    outstanding_for: standInLinkedTasks(projectUid, check)
      .filter((record) => asksForCheck(check, record))
      .map((record) => record.task.id),
    pass_at: standInLinkedTasks(projectUid, check)
      .flatMap((record) => openPassAt(record) ?? [])
      .sort()
      .at(-1),
  }))
}

export function standInOutstandingChecks(): OutstandingCheck[] {
  return store.projects.flatMap((project) =>
    standInListChecks(project.uid)
      .filter((summary) => summary.outstanding_for.length > 0)
      .map((summary) => ({
        project_uid: project.uid,
        project_name: project.name,
        check_id: summary.check.id,
        title: summary.check.title,
        task_ids: summary.outstanding_for,
        last_run: summary.last_run,
      })),
  )
}

function standInCheckTemplates(projectUid: string): CheckTemplate[] {
  const project = store.projects.find((candidate) => candidate.uid === projectUid)
  return [...(store.settings.check_templates ?? []), ...(project?.config.check_templates ?? [])]
}

function standInSlug(name: string, isTaken: (id: string) => boolean): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "check"
  let id = base
  for (let n = 2; isTaken(id); n += 1) {
    id = `${base}-${n}`
  }
  return id
}

/** Where a scope's check templates are kept: the settings, or a project's own configuration. */
function standInCheckTemplateHolder(projectUid: string | null) {
  if (projectUid === null) {
    return store.settings
  }
  const project = store.projects.find((candidate) => candidate.uid === projectUid)
  if (!project) {
    throw new Error(`Project '${projectUid}' not found`)
  }
  return project.config
}

function standInChecksFollowing(templateId: string): Check[] {
  return store.projects
    .flatMap((project) => standInCheckList(project.uid))
    .filter((check) => check.template === templateId)
}

export function standInCheckTemplateUsage(): Record<string, number> {
  const usage: Record<string, number> = {}
  for (const check of store.projects.flatMap((project) => standInCheckList(project.uid))) {
    if (check.template) {
      usage[check.template] = (usage[check.template] ?? 0) + 1
    }
  }
  return usage
}

export function standInSaveCheckTemplate(
  projectUid: string | null,
  template: CheckTemplate,
): CheckTemplate {
  const holder = standInCheckTemplateHolder(projectUid)
  const taken = new Set(
    [store.settings, ...store.projects.map((project) => project.config)].flatMap((owner) =>
      (owner.check_templates ?? []).map((existing) => existing.id),
    ),
  )
  const saved: CheckTemplate = {
    id: template.id || standInSlug(template.name, (id) => taken.has(id)),
    name: template.name.trim(),
    sections: normalizeCheckSections(template.sections),
  }
  const templates = holder.check_templates ?? []
  holder.check_templates = templates.some((existing) => existing.id === saved.id)
    ? templates.map((existing) => (existing.id === saved.id ? saved : existing))
    : [...templates, saved]
  for (const check of standInChecksFollowing(saved.id)) {
    check.title = saved.name
    check.sections = structuredClone(saved.sections)
  }
  return structuredClone(saved)
}

export function standInDeleteCheckTemplate(projectUid: string | null, templateId: string): void {
  const holder = standInCheckTemplateHolder(projectUid)
  holder.check_templates = holder.check_templates?.filter((template) => template.id !== templateId)
  for (const check of standInChecksFollowing(templateId)) {
    check.template = undefined
  }
  const taskTemplates = [
    ...store.settings.global_templates,
    ...store.projects.flatMap((project) => project.config.templates),
  ]
  for (const template of taskTemplates) {
    template.checks = template.checks?.filter((id) => id !== templateId)
  }
}

export function standInCreateCheck(projectUid: string, input: CreateCheckInput): Check {
  const list = standInCheckList(projectUid)
  const template = input.template
    ? standInCheckTemplates(projectUid).find((candidate) => candidate.id === input.template)
    : undefined
  if (input.template && !template) {
    throw new Error(`Check template '${input.template}' not found`)
  }
  const title = template?.name ?? input.title.trim()
  const id = standInSlug(title, (candidate) => list.some((check) => check.id === candidate))
  const now = nowIso()
  const check: Check = {
    schema_version: 1,
    id,
    title,
    sections: template
      ? structuredClone(template.sections)
      : input.sections
        ? normalizeCheckSections(input.sections)
        : undefined,
    template: template?.id,
    steps: input.steps ?? "",
    expected: input.expected ?? "",
    tasks: input.tasks ?? [],
    runs: [],
    created_at: now,
    updated_at: now,
  }
  list.push(check)
  return structuredClone(check)
}

export function standInUpdateCheck(
  projectUid: string,
  checkId: string,
  input: UpdateCheckInput,
): Check {
  const check = standInFindCheck(projectUid, checkId)
  if (input.unlink_template) {
    check.template = undefined
  }
  if (input.title !== undefined && input.title.trim().length > 0) {
    check.title = input.title.trim()
  }
  if (input.sections !== undefined) {
    check.sections = normalizeCheckSections(input.sections)
  }
  if (input.steps !== undefined) {
    check.steps = input.steps
  }
  if (input.expected !== undefined) {
    check.expected = input.expected
  }
  check.updated_at = nowIso()
  return structuredClone(check)
}

function standInFindCheck(projectUid: string, checkId: string): Check {
  const check = standInCheckList(projectUid).find((c) => c.id === checkId)
  if (!check) {
    throw new Error(`Check '${checkId}' not found`)
  }
  return check
}

export function standInDeleteCheck(projectUid: string, checkId: string): void {
  standInChecks[projectUid] = standInCheckList(projectUid).filter((c) => c.id !== checkId)
}

export function standInLinkCheck(
  projectUid: string,
  checkId: string,
  taskId: string,
  linked: boolean,
): Check {
  const check = standInFindCheck(projectUid, checkId)
  check.tasks = check.tasks.filter((id) => id.toLowerCase() !== taskId.toLowerCase())
  if (linked) {
    check.tasks.push(taskId)
  }
  return structuredClone(check)
}

export function standInRecordCheckRun(
  projectUid: string,
  checkId: string,
  input: RecordRunInput,
): Check {
  const check = standInFindCheck(projectUid, checkId)
  const author = input.author || (input.author_type === "human" ? "Human" : "Agent")
  const now = nowIso()
  const quickValidated = Boolean(input.quick_validated)
  const providedById = new Map(
    (input.item_results ?? []).map((item) => [item.item_id.trim().toLowerCase(), item]),
  )

  let itemResults: CheckRunItemResult[] = []
  if (check.sections && (input.item_results || input.author_type === "human" || quickValidated)) {
    itemResults = flattenSectionItems(check.sections).map(({ item, tier, header }) => {
      const provided = providedById.get(item.id.toLowerCase())
      const status = quickValidated ? "untested" : (provided?.status ?? "untested")
      const note = quickValidated ? undefined : provided?.note?.trim() || undefined
      return {
        item_id: item.id,
        tier,
        header,
        text: item.text,
        expected: item.expected,
        status,
        note,
      }
    })
  } else if (input.item_results && input.item_results.length > 0) {
    itemResults = input.item_results
      .filter((entry) => entry.item_id.trim() && entry.text?.trim())
      .map((entry) => ({
        item_id: entry.item_id.trim(),
        tier: entry.tier ?? "main",
        header: entry.header?.trim() || undefined,
        text: entry.text!.trim(),
        expected: entry.expected?.trim() || undefined,
        status: quickValidated ? "untested" : entry.status,
        note: quickValidated ? undefined : entry.note?.trim() || undefined,
      }))
  } else if (quickValidated) {
    itemResults = parseLegacyStepLines(check.steps).map((text, idx) => ({
      item_id: `legacy-${idx + 1}`,
      tier: "main",
      text,
      status: "untested",
    }))
  }

  const runId = crypto.randomUUID()
  check.runs.push({
    id: runId,
    result: input.result,
    evidence: input.evidence,
    author,
    author_type: input.author_type,
    ran_at: now,
    item_results: itemResults.length > 0 ? itemResults : undefined,
    quick_validated: quickValidated || undefined,
  })
  check.updated_at = now

  if (input.send_back_tasks && input.send_back_tasks.length > 0) {
    const proj = store.projects.find((p) => p.uid === projectUid)
    const targetStatus =
      (proj ? newTaskDefaults(proj.config, proj.config, store.settings).status?.id : null) ??
      "pending"
    const nextGroup: StatusGroup =
      proj?.config.statuses.find((s) => s.id === targetStatus)?.group ?? "pending"
    const resultLabel =
      input.result === "passed" ? "Passed" : input.result === "failed" ? "Failed" : "Partial"
    const trimmedEvidence = input.evidence.trim()
    const baseBody = sentBackComment("Sent Back by Check", check.title, resultLabel, input.evidence)
    const failedItems = itemResults.filter((item) => item.status === "failed")
    const failedLines = failedItems.map((item) => {
      const tierLabel = item.tier === "main" ? "Main" : "Sub"
      const header = item.header?.trim()
      const note = item.note?.trim()
      const prefix = header ? `- [${tierLabel}] [${header}] ${item.text}` : `- [${tierLabel}] ${item.text}`
      return note ? `${prefix}\n  > ${note.replace(/\n/g, "\n  > ")}` : prefix
    })
    const body =
      failedLines.length > 0 ? `${baseBody}\n\n**Failed items:**\n${failedLines.join("\n")}` : baseBody
    const checkReturn: CheckReturnComment = {
      check_id: check.id,
      check_title: check.title,
      run_id: runId,
      result: input.result,
      evidence: trimmedEvidence || undefined,
      failed_items:
        failedItems.length > 0
          ? failedItems.map((item) => ({
              tier: item.tier,
              header: item.header?.trim() || undefined,
              text: item.text,
              note: item.note?.trim() || undefined,
            }))
          : undefined,
    }
    for (const taskId of input.send_back_tasks) {
      const row = findStandInTask(taskId, projectUid)
      row.task.status = targetStatus
      row.status_group = nextGroup
      row.task.closed_at = nextGroup === "done" ? now : null
      row.task.labels = [
        ...row.task.labels.filter(
          (label) => !["agent-ready", SENT_BACK_LABEL].includes(label.toLowerCase()),
        ),
        SENT_BACK_LABEL,
      ]
      row.task.comments.push({
        id: `c-${crypto.randomUUID()}`,
        author,
        author_type: input.author_type,
        body,
        created_at: now,
        updated_at: now,
        check_return: structuredClone(checkReturn),
      })
      row.task.updated_at = now
    }
    recalculateProjectCounts()
  }

  return structuredClone(check)
}

// GitHub (preview only): publishing links a fake issue; posting marks the comment as posted.
export function standInGithubPublish(idOrAlias: string, projectUid: string | null): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const number = 40 + store.tasks.filter((t) => t.task.github).length
  row.task.github = {
    number,
    url: `https://github.com/Fuzen777/kotodama/issues/${number}`,
    synced_at: nowIso(),
    synced_title: row.task.title,
    synced_body: row.task.description,
    synced_closed: row.status_group === "done",
  }
  return structuredClone(row)
}

export function standInGithubPostComment(
  idOrAlias: string,
  projectUid: string | null,
  commentId: string,
): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  const comment = row.task.comments.find((c) => c.id === commentId)
  if (comment) {
    comment.github_comment_id = 9000 + row.task.comments.indexOf(comment)
  }
  return structuredClone(row)
}

const STAND_IN_SAMPLE_ICON_SVG =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#155dfc"/><path d="M9 21L16 9l7 12H9z" fill="#fff"/></svg>',
  )

/** The first sample project's folder has an icon; the others show the default one. */
export function standInProjectFolderIcon(projectUid: string): string | null {
  if (projectUid !== store.projects[0]?.uid) {
    return null
  }
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#236e98" d="M2 5h7l2 3h11v12H2z"/><path fill="#79b4da" d="M7 11h10v6H7z"/></svg>'
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function standInResolveProjectFileIcon(
  _projectUid: string,
  icon: string,
): ResolvedFileIcon {
  const relativePath = icon.startsWith("file:") ? icon.slice(5) : icon
  if (relativePath.includes("missing")) {
    return {
      icon,
      relative_path: relativePath,
      exists: false,
      error: "Icon file not found",
    }
  }
  return {
    icon,
    relative_path: relativePath,
    exists: true,
    data_url: STAND_IN_SAMPLE_ICON_SVG,
  }
}

export function standInDiscoverProjectIcons(
  _projectUid: string,
  subprojectFolder: string | null,
): DiscoveredIconCandidate[] {
  const prefix = subprojectFolder?.trim() ? `${subprojectFolder.trim().replace(/[\\/]+$/, "")}/` : ""
  return [
    {
      icon: `file:${prefix}icons/logo.svg`,
      relative_path: `${prefix}icons/logo.svg`,
      file_name: "logo.svg",
      data_url: STAND_IN_SAMPLE_ICON_SVG,
    },
    {
      icon: `file:${prefix}assets/app.ico`,
      relative_path: `${prefix}assets/app.ico`,
      file_name: "app.ico",
      data_url: STAND_IN_SAMPLE_ICON_SVG,
      width: 256,
      height: 256,
    },
    {
      icon: `file:${prefix}assets/icon-128.png`,
      relative_path: `${prefix}assets/icon-128.png`,
      file_name: "icon-128.png",
      data_url: STAND_IN_SAMPLE_ICON_SVG,
      width: 128,
      height: 128,
    },
    {
      icon: `file:${prefix}assets/icon-32.png`,
      relative_path: `${prefix}assets/icon-32.png`,
      file_name: "icon-32.png",
      data_url: STAND_IN_SAMPLE_ICON_SVG,
      width: 32,
      height: 32,
    },
  ]
}

export function standInImportProjectIcon(
  _projectUid: string,
  _subprojectId: string | null,
  sourcePath: string,
): ImportProjectIconResult {
  const normalized = sourcePath.replace(/\\/g, "/").replace(/^\/+/, "")
  const relativePath = normalized || "assets/icon.ico"
  return {
    icon: `file:${relativePath}`,
    relative_path: relativePath,
    imported: false,
    data_url: STAND_IN_SAMPLE_ICON_SVG,
  }
}

export function standInCleanupUnusedProjectIcons(_projectUid: string): void {
  // Browser preview stores no files on disk.
}

let standInBackupState: BackupStatus = {
  backup_dir: "",
  interval_minutes: 10,
  backup_on_close: true,
  load_backup_on_open: true,
  include_files: true,
  backed_up_file_count: 0,
  backed_up_file_bytes: 0,
  is_dirty: false,
  cloud_sync_warning: false,
  snapshot_count: 0,
  auto_loaded_on_open: false,
}

function standInCopyAttachedFiles(): void {
  if (standInBackupState.include_files) {
    standInBackupState.backed_up_file_count = 50
    standInBackupState.backed_up_file_bytes = 8_388_608
  }
}

export function standInGetBackupStatus(): BackupStatus {
  return structuredClone(standInBackupState)
}

export function standInUpdateBackupSettings(
  input: UpdateBackupSettingsInput,
): BackupStatus {
  if (input.backup_dir !== undefined) {
    const dir = input.backup_dir.trim()
    standInBackupState.backup_dir = dir
    const lower = dir.toLowerCase()
    const provider = lower.includes("google drive")
      ? "Google Drive"
      : lower.includes("onedrive")
        ? "OneDrive"
        : lower.includes("dropbox")
          ? "Dropbox"
          : undefined
    standInBackupState.cloud_sync_provider = dir ? provider : undefined
    standInBackupState.cloud_sync_warning = Boolean(dir && !provider)
    if (dir) {
      standInBackupState.last_at = new Date().toISOString()
      standInBackupState.last_result = "success"
      standInBackupState.snapshot_count = Math.max(1, standInBackupState.snapshot_count)
      standInCopyAttachedFiles()
    }
  }
  if (input.backup_interval_minutes !== undefined) {
    standInBackupState.interval_minutes = Math.min(
      1440,
      Math.max(1, Math.round(input.backup_interval_minutes)),
    )
  }
  if (input.backup_on_close !== undefined) {
    standInBackupState.backup_on_close = input.backup_on_close
  }
  if (input.load_backup_on_open !== undefined) {
    standInBackupState.load_backup_on_open = input.load_backup_on_open
  }
  if (input.include_files !== undefined) {
    standInBackupState.is_dirty = input.include_files && !standInBackupState.include_files
    standInBackupState.include_files = input.include_files
    if (!input.include_files) {
      standInBackupState.backed_up_file_count = 0
      standInBackupState.backed_up_file_bytes = 0
    }
  }
  return structuredClone(standInBackupState)
}

export function standInRunBackupNow(): BackupRunReport {
  const now = new Date().toISOString()
  standInBackupState = {
    ...standInBackupState,
    is_dirty: false,
    last_at: now,
    last_result: "success",
    last_error: undefined,
    snapshot_count: standInBackupState.snapshot_count + 1,
  }
  standInCopyAttachedFiles()
  return {
    backup_id: "standin-backup",
    created_at: now,
    trigger: "manual",
    copied: ["koma.db"],
    skipped: [],
    snapshot_saved: true,
    status: structuredClone(standInBackupState),
  }
}

export function standInInspectRestorePoints(
  sourceFolder: string | null,
): RestoreInspection {
  const folder = sourceFolder?.trim() || standInBackupState.backup_dir
  if (!folder) {
    return { folder_path: "", has_latest: false, snapshots: [] }
  }
  const created = standInBackupState.last_at ?? new Date().toISOString()
  return {
    folder_path: folder,
    has_latest: true,
    latest_meta: {
      id: "latest",
      kind: "latest",
      created_at: created,
      source_machine: "Preview PC",
      size_bytes: 524_288,
      reason: standInBackupState.include_files ? "Latest mirror" : "Without attached files",
      includes_files: standInBackupState.include_files,
    },
    snapshots: [
      {
        id: "rolling:sample",
        kind: "rolling",
        created_at: created,
        source_machine: "Preview PC",
        size_bytes: 524_288,
        reason: "Rolling snapshot",
      },
    ],
  }
}

export function standInRestoreBackup(
  input: RestoreBackupInput,
): RestoreBackupReport {
  const now = new Date().toISOString()
  return {
    restored_from: input.snapshot_id ?? "latest",
    source_machine: "Preview PC",
    backup_created_at: standInBackupState.last_at ?? now,
    safety_snapshot_id: "safety:preview",
    copied: ["koma.db"],
    status: structuredClone(standInBackupState),
  }
}

export function standInResolveBackupConflict(
  _resolution: BackupConflictResolution,
): BackupStatus {
  standInBackupState = {
    ...standInBackupState,
    pending_conflict: undefined,
    is_dirty: false,
  }
  return structuredClone(standInBackupState)
}

const standInGit: GitRepository[] = store.projects.slice(0, 3).map((project, index) => ({
  root: project.path.replace(/\\/g, "/"),
  project_uids: [project.uid],
  status: [
    { branch: "main", upstream: "origin/main", has_remote: true, uncommitted: 3, ahead: 2, behind: 0 },
    { branch: "main", upstream: "origin/main", has_remote: true, uncommitted: 0, ahead: 1, behind: 4 },
    { branch: "main", upstream: null, has_remote: false, uncommitted: 0, ahead: 0, behind: 0 },
  ][index],
}))

export function standInGitRepositories(): GitRepository[] {
  return structuredClone(standInGit)
}

export async function standInGitAction(projectUid: string, action: GitAction): Promise<GitStatus> {
  await new Promise((resolve) => setTimeout(resolve, 400))
  const repository = standInGit.find((entry) => entry.project_uids.includes(projectUid))
  if (!repository) {
    throw new Error("This project isn't in a Git repository.")
  }
  if (action !== "fetch") {
    if (repository.status.ahead > 0 && repository.status.behind > 0) {
      throw new Error(
        "This PC and the remote both have new commits (1 to push, 4 to pull). Merge or rebase them in a terminal.",
      )
    }
    repository.status = { ...repository.status, ahead: 0, behind: 0 }
  }
  return { ...repository.status }
}

/** Writes the template's shared fields into a task, as the core does; all of them for a new one. */
function standInApplySynced(row: TaskRecord, template: SyncedTemplate, isNew = false): void {
  const takes = (field: SharedField) => isNew || sharesField(template, field)
  const config = store.projects.find((project) => project.uid === row.project_uid)?.config
  const { task } = row
  if (takes("title")) {
    task.title = fillProject(template.title, row.project_name)
  }
  if (takes("description")) {
    task.description = fillProject(template.description, row.project_name)
  }
  if (takes("type") && config?.types.some((type) => type.id === template.type)) {
    task.type = template.type
  }
  if (takes("priority")) {
    task.priority = template.priority
  }
  if (takes("labels")) {
    task.labels = [
      ...template.labels.filter((id) => config?.labels.some((label) => label.id === id)),
      ...task.labels.filter(isOwnLabel),
    ]
  }
  task.updated_at = nowIso()
}

function standInDetach(row: TaskRecord): void {
  const { task } = row
  task.description = [task.description.trimEnd(), task.notes].filter(Boolean).join("\n\n")
  task.synced = undefined
  task.notes = undefined
}

function linesMissingFrom(text: string, other: string): string {
  const known = new Set(other.split("\n"))
  return text
    .split("\n")
    .filter((line) => line.trim() !== "" && !known.has(line))
    .join("\n")
}

export function standInPreviewSyncedLinks(
  template: SyncedTemplate,
  links: ReadonlyArray<SyncedTaskLink>,
): SyncedLinkPreview[] {
  return links.flatMap((link) => {
    if (!link.task_id) {
      return []
    }
    const before = findStandInTask(link.task_id, link.project_uid)
    const after = structuredClone(before)
    standInApplySynced(after, template)
    const shown = (row: TaskRecord) => ({
      title: row.task.title,
      type: row.task.type,
      priority: String(row.task.priority),
      labels: [...row.task.labels].sort().join(", "),
    })
    const [old, next] = [shown(before), shown(after)]
    return [
      {
        project_uid: before.project_uid,
        project_name: before.project_name,
        task_id: before.task.id,
        changes: (["title", "type", "priority", "labels"] as const)
          .filter((field) => old[field] !== next[field])
          .map((field) => ({ field, before: old[field], after: next[field] })),
        removed_text: linesMissingFrom(before.task.description, after.task.description),
        added_text: linesMissingFrom(after.task.description, before.task.description),
      },
    ]
  })
}

export function standInSaveSyncedTemplate(
  template: SyncedTemplate,
  links: ReadonlyArray<SyncedTaskLink>,
  unlink: ReadonlyArray<string>,
): SyncedTemplate {
  const templates = store.settings.synced_templates ?? []
  const saved: SyncedTemplate = {
    ...structuredClone(template),
    id:
      template.id || standInSlug(template.name, (id) => templates.some((item) => item.id === id)),
  }
  store.settings.synced_templates = templates.some((item) => item.id === saved.id)
    ? templates.map((item) => (item.id === saved.id ? saved : item))
    : [...templates, saved]
  for (const row of tasksFollowing(store.tasks, saved.id)) {
    if (unlink.includes(row.project_uid)) {
      standInDetach(row)
    } else {
      standInApplySynced(row, saved)
    }
  }
  for (const link of links) {
    const taskId =
      link.task_id ??
      standInCreateTask({
        project_uid: link.project_uid,
        title: saved.title,
        description: "",
        type: null,
        status: null,
        priority: null,
        labels: null,
        template_id: null,
        parent: null,
        blocked_by: null,
      }).task.id
    const row = findStandInTask(taskId, link.project_uid)
    row.task.synced = saved.id
    row.task.notes = link.notes
    standInApplySynced(row, saved, !link.task_id)
  }
  recalculateProjectCounts()
  return structuredClone(saved)
}

export function standInDeleteSyncedTemplate(templateId: string): void {
  tasksFollowing(store.tasks, templateId).forEach(standInDetach)
  store.settings.synced_templates = store.settings.synced_templates?.filter(
    (template) => template.id !== templateId,
  )
}

export function standInUnlinkSyncedTask(idOrAlias: string, projectUid: string | null): TaskRecord {
  const row = findStandInTask(idOrAlias, projectUid)
  standInDetach(row)
  return structuredClone(row)
}
