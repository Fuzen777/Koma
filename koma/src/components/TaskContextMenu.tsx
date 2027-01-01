import { CheckCircle2, Copy, CornerDownRight, Link2, MoveRight, Share2, Tag } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useNewTaskLauncher } from "../newTaskLauncher"
import { useSettings, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { useSyncedActions } from "../syncedActions"
import { sharesField, syncedTemplateOf } from "../syncedTasks"
import {
  canCopySkillTaskCommand,
  findStatusIdByGroup,
  formatSkillTaskCommand,
  formatTaskIdAndTitle,
} from "../taskUtils"
import { useToast } from "../toast"
import { ContextMenu, type ContextMenuGroup } from "./ContextMenu"

export interface TaskMenuTarget {
  record: TaskRecord
  x: number
  y: number
}

interface TaskContextMenuProps {
  target: TaskMenuTarget
  projectConfig: ProjectConfig
  onClose: () => void
}

/**
 * Right-click menu for a task card: Create Follow-Up…, Create Related…, Mark as Done,
 * Move to a status, Assign a type, and Copy its ID or ID & Title.
 */
export function TaskContextMenu({ target, projectConfig, onClose }: TaskContextMenuProps) {
  const { record } = target
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()
  const launcher = useNewTaskLauncher()
  const syncedActions = useSyncedActions()
  const { data: settings } = useSettings()
  const syncedTemplate = syncedTemplateOf(settings, record.task)

  const update = (input: { status?: string; type?: string }) => {
    updateTask
      .mutateAsync({ idOrAlias: record.task.id, projectUid: record.project_uid, input })
      .catch((error: unknown) => {
        pushToast({
          tone: "error",
          title: strings.taskMenu.updateFailedTitle,
          message: formatApiError(error),
        })
      })
  }

  const copyText = (text: string, copiedTitle: string, failedTitle: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() =>
        pushToast({
          tone: "success",
          title: copiedTitle,
          message: text,
        }),
      )
      .catch((error: unknown) => {
        pushToast({
          tone: "error",
          title: failedTitle,
          message: formatApiError(error),
        })
      })
  }

  const doneStatusId = findStatusIdByGroup(projectConfig, "done")
  const sortedStatuses = [...projectConfig.statuses].sort((a, b) => a.order - b.order)
  const currentStatus = record.task.status.toLowerCase()
  const currentType = record.task.type.toLowerCase()
  const isTypeShared = sharesField(syncedTemplate, "type")

  const launcherGroup: ContextMenuGroup[] = launcher
    ? [
        {
          id: "create-linked",
          items: [
            {
              id: "create-follow-up",
              label: strings.taskMenu.createFollowUp,
              icon: <CornerDownRight className="size-3.5" aria-hidden="true" />,
              onSelect: () => launcher.openFollowUp(record),
            },
            {
              id: "create-related",
              label: strings.taskMenu.createRelated,
              icon: <Link2 className="size-3.5" aria-hidden="true" />,
              onSelect: () => launcher.openRelated(record),
            },
            ...(syncedActions
              ? [
                  {
                    id: "share",
                    label: strings.synced.shareTask,
                    icon: <Share2 className="size-3.5" aria-hidden="true" />,
                    disabled: syncedTemplate !== null,
                    onSelect: () => syncedActions.shareTask(record),
                  },
                ]
              : []),
          ],
        },
      ]
    : []

  const groups: ContextMenuGroup[] = [
    ...launcherGroup,
    {
      id: "status",
      items: [
        {
          id: "mark-done",
          label: strings.taskMenu.markDone,
          icon: <CheckCircle2 className="size-3.5" aria-hidden="true" />,
          disabled: !doneStatusId || record.status_group === "done",
          onSelect: () => {
            if (doneStatusId) {
              update({ status: doneStatusId })
            }
          },
        },
        {
          id: "move-to",
          label: strings.taskMenu.moveTo,
          icon: <MoveRight className="size-3.5" aria-hidden="true" />,
          submenu: sortedStatuses.map((status) => ({
            id: `status-${status.id}`,
            label: status.label,
            isCurrent: status.id.toLowerCase() === currentStatus,
            disabled: status.id.toLowerCase() === currentStatus,
            onSelect: () => update({ status: status.id }),
          })),
        },
        {
          id: "assign-type",
          label: isTypeShared ? strings.synced.assignTypeShared : strings.taskMenu.assignType,
          icon: <Tag className="size-3.5" aria-hidden="true" />,
          disabled: isTypeShared,
          submenu: isTypeShared ? undefined : projectConfig.types.map((taskType) => ({
            id: `type-${taskType.id}`,
            label: taskType.label,
            isCurrent: taskType.id.toLowerCase() === currentType,
            disabled: taskType.id.toLowerCase() === currentType,
            onSelect: () => update({ type: taskType.id }),
          })),
        },
      ],
    },
    {
      id: "clipboard",
      items: [
        {
          id: "copy-id",
          label: strings.taskMenu.copyId,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () =>
            copyText(
              record.task.id,
              strings.taskMenu.copiedIdTitle,
              strings.taskMenu.copyFailedTitle,
            ),
        },
        {
          id: "copy-id-and-title",
          label: strings.taskMenu.copyIdAndTitle,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () =>
            copyText(
              formatTaskIdAndTitle(record.task.id, record.task.title),
              strings.taskMenu.copiedIdAndTitleTitle,
              strings.taskMenu.copyIdAndTitleFailedTitle,
            ),
        },
      ],
    },
    ...(canCopySkillTaskCommand(record, "koma-grill")
      ? [
          {
            id: "agent-commands",
            items: [
              {
                id: "copy-grill-command",
                label: strings.taskMenu.copyGrillCommand,
                icon: <Copy className="size-3.5" aria-hidden="true" />,
                onSelect: () =>
                  copyText(
                    formatSkillTaskCommand("koma-grill", record.task.id, record.task.title),
                    strings.taskMenu.copiedGrillCommandTitle,
                    strings.taskMenu.copyGrillCommandFailedTitle,
                  ),
              },
              ...(canCopySkillTaskCommand(record, "koma-work")
                ? [
                    {
                      id: "copy-work-command",
                      label: strings.taskMenu.copyWorkCommand,
                      icon: <Copy className="size-3.5" aria-hidden="true" />,
                      onSelect: () =>
                        copyText(
                          formatSkillTaskCommand("koma-work", record.task.id, record.task.title),
                          strings.taskMenu.copiedWorkCommandTitle,
                          strings.taskMenu.copyWorkCommandFailedTitle,
                        ),
                    },
                  ]
                : []),
              {
                id: "copy-cycle-command",
                label: strings.taskMenu.copyCycleCommand,
                icon: <Copy className="size-3.5" aria-hidden="true" />,
                onSelect: () =>
                  copyText(
                    formatSkillTaskCommand("koma-cycle", record.task.id, record.task.title),
                    strings.taskMenu.copiedCycleCommandTitle,
                    strings.taskMenu.copyCycleCommandFailedTitle,
                  ),
              },
            ],
          },
        ]
      : []),
  ]

  return <ContextMenu x={target.x} y={target.y} groups={groups} onClose={onClose} />
}
