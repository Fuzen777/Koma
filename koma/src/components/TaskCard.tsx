import type { CSSProperties, ReactNode } from "react"
import { AlertTriangle, Ban, CircleDot, FlaskConical, MessageSquare } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskRecord } from "../bindings/TaskRecord"
import { acceptsPasses } from "../ongoing"
import { useChecks, useSettings } from "../queries"
import { strings } from "../strings"
import { clampCardTitleLines, formatLabelName, formatStatusLabel } from "../taskUtils"
import { EffortBadge } from "./EffortBadge"
import { LabelChip } from "./LabelChip"
import { OngoingPassRow } from "./OngoingPassRow"
import { SubprojectBadge } from "./SubprojectControls"
import { PriorityBadge } from "./PriorityBadge"
import { StatusPill } from "./StatusPill"
import { TaskId, TaskReference } from "./TaskReference"
import { TypeBadge } from "./TypeBadge"

interface TaskCardProps {
  record: TaskRecord
  projectConfig?: ProjectConfig
  isBlocked?: boolean
  isDragging?: boolean
  isOverlay?: boolean
  onSelect?: (record: TaskRecord) => void
  onOpenMenu?: (record: TaskRecord, point: { x: number; y: number }) => void
  /** Shows the task's status pill beside the ID instead of its type (Type board without sub-groups). */
  showStatusContext?: boolean
  /** Extra details under the title, such as why a parked task was deferred. */
  note?: ReactNode
  /** Buttons in a strip along the card's bottom edge; using them never opens the task. */
  actions?: ReactNode
}

export function TaskCard({
  record,
  projectConfig,
  isBlocked = false,
  isDragging = false,
  isOverlay = false,
  onSelect,
  onOpenMenu,
  showStatusContext = false,
  note,
  actions,
}: TaskCardProps) {
  const { data: settings } = useSettings()
  const { data: checks } = useChecks(record.project_uid)
  const needsTesting = (checks ?? []).some((summary) =>
    summary.outstanding_for.some((id) => id.toLowerCase() === record.task.id.toLowerCase()),
  )
  const titleLines = clampCardTitleLines(settings?.card_title_lines)
  const hasFooter =
    record.task.labels.length > 0 ||
    isBlocked ||
    record.task.comments.length > 0 ||
    Boolean(record.task.subproject)

  return (
    <TaskReference
      as="div"
      taskId={record.task.id}
      projectUid={record.project_uid}
      record={record}
      showPreview={!isOverlay}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={() => onSelect?.(record)}
      onKeyDown={(event) => {
        if (onSelect && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
          onSelect(record)
        }
      }}
      onContextMenu={(event) => {
        if (!onOpenMenu) {
          return
        }
        event.preventDefault()
        onOpenMenu(record, { x: event.clientX, y: event.clientY })
      }}
      className={`group flex flex-col gap-2 rounded-xl border bg-card p-3 text-left transition-[border-color,background-color,box-shadow] duration-[var(--motion-micro)] ease-[var(--ease-out)] ${
        isOverlay
          ? "border-line-strong bg-bg/95 shadow-xl"
          : isDragging
            ? "border-accent-border opacity-35"
            : `border-line hover:border-line-strong ${actions ? "hover:bg-input" : ""}`
      } ${onSelect ? "cursor-pointer" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <TaskId
            id={record.task.id}
            className="font-mono text-[11px] font-medium text-fg-secondary"
          />
          {showStatusContext ? (
            <StatusPill
              label={formatStatusLabel(projectConfig, record.task.status)}
              group={record.status_group}
              statusId={record.task.status}
              projectConfig={projectConfig}
            />
          ) : (
            <TypeBadge typeId={record.task.type} projectConfig={projectConfig} />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {record.sync_state !== "synced" ? (
            <span title={strings.task.divergenceTitle} className="text-warning">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
            </span>
          ) : null}
          {record.task.github ? (
            <span
              title={`${strings.github.cardMarker} #${record.task.github.number}`}
              className="text-fg-muted"
            >
              <CircleDot className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{strings.github.cardMarker}</span>
            </span>
          ) : null}
          {needsTesting ? (
            <span title={strings.checks.cardMarker} className="text-warning">
              <FlaskConical className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{strings.checks.cardMarker}</span>
            </span>
          ) : null}
          <EffortBadge effort={record.task.effort} />
          <PriorityBadge priority={record.task.priority} />
        </div>
      </div>

      <p
        style={{ "--card-title-lines": titleLines } as CSSProperties}
        className="line-clamp-(--card-title-lines) text-[13px] leading-snug font-medium text-fg"
      >
        {record.task.title}
      </p>

      {note}

      {hasFooter ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <SubprojectBadge
              projectUid={record.project_uid}
              config={projectConfig}
              subprojectId={record.task.subproject}
            />
            {isBlocked ? (
              <span
                title={strings.task.blocked}
                className="inline-flex h-5 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] font-medium text-danger"
              >
                <Ban className="size-2.5 shrink-0" aria-hidden="true" />
                <span>{strings.task.blocked}</span>
              </span>
            ) : null}
            {record.task.labels.map((labelId) => (
              <LabelChip
                key={labelId}
                labelId={labelId}
                labelText={formatLabelName(projectConfig, labelId)}
                projectConfig={projectConfig}
              />
            ))}
          </div>

          {record.task.comments.length > 0 ? (
            <span className="tabular-nums inline-flex items-center gap-1 text-[11px] text-fg-muted">
              <MessageSquare className="size-3" aria-hidden="true" />
              <span>{record.task.comments.length}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {acceptsPasses(record) ? <OngoingPassRow record={record} /> : null}

      {actions ? (
        <div
          className="-mx-3 -mb-3 mt-1 flex cursor-default flex-wrap items-center justify-end gap-1.5 border-t border-line px-3 py-2"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {actions}
        </div>
      ) : null}
    </TaskReference>
  )
}
