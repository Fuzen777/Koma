import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { AnchorRect } from "../hoverPreview"
import { clampMenuPosition } from "../menuPosition"
import { POPOVER_MOTION } from "../motion"
import { useUpdateTask } from "../queries"
import { strings } from "../strings"
import { findStatusIdByGroup } from "../taskUtils"
import { useToast } from "../toast"
import { ContextMenu } from "./ContextMenu"

export type CardQuickActionKind = "move" | "type" | "priority"

export interface CardQuickActionPopover {
  kind: CardQuickActionKind
  record: TaskRecord
  anchor: AnchorRect
}

const PRIORITIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
const PRIORITY_POPOVER_WIDTH = 248
const PRIORITY_POPOVER_HEIGHT = 96

function PriorityQuickPopover({
  record,
  anchor,
  onSelectPriority,
  onClose,
}: {
  record: TaskRecord
  anchor: AnchorRect
  onSelectPriority: (priority: number) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const position = clampMenuPosition({
    anchorX: anchor.left + anchor.width / 2 - PRIORITY_POPOVER_WIDTH / 2,
    anchorY: anchor.top + Math.min(anchor.height, 40),
    width: PRIORITY_POPOVER_WIDTH,
    height: PRIORITY_POPOVER_HEIGHT,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  })

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (/^[1-9]$/.test(event.key)) {
        event.preventDefault()
        event.stopPropagation()
        onSelectPriority(Number(event.key))
        onClose()
        return
      }
      if (event.key === "0") {
        event.preventDefault()
        event.stopPropagation()
        onSelectPriority(10)
        onClose()
      }
    }

    document.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [onClose, onSelectPriority])

  return createPortal(
    <motion.div
      {...POPOVER_MOTION}
      ref={ref}
      role="dialog"
      aria-label={strings.shortcuts.priorityPickerHeading}
      style={{ left: position.left, top: position.top, width: PRIORITY_POPOVER_WIDTH }}
      className="fui-floating fixed z-1050 flex flex-col gap-2 rounded-lg border border-line bg-popup p-2.5 shadow-float"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-fg">{strings.shortcuts.priorityPickerHeading}</span>
        <span className="text-fg-muted">{strings.shortcuts.priorityPickerHint}</span>
      </div>
      <div className="grid grid-cols-5 gap-1">
        {PRIORITIES.map((step) => {
          const current = record.task.priority === step
          return (
            <button
              key={step}
              type="button"
              onClick={() => {
                onSelectPriority(step)
                onClose()
              }}
              style={{ color: `var(--color-priority-${step})` }}
              className={`h-7 rounded border text-xs font-semibold tabular-nums transition-colors ${
                current
                  ? "border-accent-border bg-accent-soft"
                  : "border-line bg-input hover:border-line-strong hover:bg-input-hover"
              }`}
            >
              {step}
            </button>
          )
        })}
      </div>
    </motion.div>,
    document.body,
  )
}

export function CardQuickActionHost({
  popover,
  projects,
  onClose,
}: {
  popover: CardQuickActionPopover | null
  projects: ReadonlyArray<ProjectSummary>
  onClose: () => void
}) {
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  const applyUpdate = (
    target: TaskRecord,
    input: { status?: string; type?: string; priority?: number },
  ) => {
    updateTask
      .mutateAsync({ idOrAlias: target.task.id, projectUid: target.project_uid, input })
      .catch((error: unknown) => {
        pushToast({
          tone: "error",
          title: strings.taskMenu.updateFailedTitle,
          message: formatApiError(error),
        })
      })
  }

  const renderContent = () => {
    if (!popover) {
      return null
    }
    const { kind, record, anchor } = popover
    const project = projects.find((proj) => proj.uid === record.project_uid)
    const anchorX = Math.round(anchor.left + Math.min(anchor.width / 2, 120))
    const anchorY = Math.round(anchor.top + Math.min(anchor.height, 36))

    if (kind === "priority") {
      return (
        <PriorityQuickPopover
          key={`priority:${record.internal_uid}`}
          record={record}
          anchor={anchor}
          onSelectPriority={(priority) => applyUpdate(record, { priority })}
          onClose={onClose}
        />
      )
    }

    if (!project) {
      return null
    }

    if (kind === "move") {
      const sortedStatuses = [...project.config.statuses].sort((a, b) => a.order - b.order)
      const currentStatus = record.task.status.toLowerCase()
      const doneStatusId = findStatusIdByGroup(project.config, "done")

      return (
        <ContextMenu
          key={`move:${record.internal_uid}`}
          x={anchorX}
          y={anchorY}
          onClose={onClose}
          groups={[
            ...(doneStatusId && record.status_group !== "done"
              ? [
                  {
                    id: "quick-done",
                    items: [
                      {
                        id: "mark-done",
                        label: strings.taskMenu.markDone,
                        onSelect: () => applyUpdate(record, { status: doneStatusId }),
                      },
                    ],
                  },
                ]
              : []),
            {
              id: "statuses",
              items: sortedStatuses.map((status) => ({
                id: `status-${status.id}`,
                label: status.label,
                isCurrent: status.id.toLowerCase() === currentStatus,
                disabled: status.id.toLowerCase() === currentStatus,
                onSelect: () => applyUpdate(record, { status: status.id }),
              })),
            },
          ]}
        />
      )
    }

    const currentType = record.task.type.toLowerCase()
    return (
      <ContextMenu
        key={`type:${record.internal_uid}`}
        x={anchorX}
        y={anchorY}
        onClose={onClose}
        groups={[
          {
            id: "types",
            items: project.config.types.map((taskType) => ({
              id: `type-${taskType.id}`,
              label: taskType.label,
              isCurrent: taskType.id.toLowerCase() === currentType,
              disabled: taskType.id.toLowerCase() === currentType,
              onSelect: () => applyUpdate(record, { type: taskType.id }),
            })),
          },
        ]}
      />
    )
  }

  return <AnimatePresence>{renderContent()}</AnimatePresence>
}
