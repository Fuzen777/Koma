import { useRef, type CSSProperties, type ReactNode } from "react"
import { Ban, CircleDot, FlaskConical, MessageSquare } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskRecord } from "../bindings/TaskRecord"
import { splitCardLabels } from "../cardLabels"
import { acceptsPasses } from "../ongoing"
import { useChecks, useSettings } from "../queries"
import { strings } from "../strings"
import { clampCardTitleLines, formatLabelName, formatStatusLabel } from "../taskUtils"
import { useIconLabelsFit } from "../useIconLabelsFit"
import { EffortBadge } from "./EffortBadge"
import { LabelChip } from "./LabelChip"
import { LabelIconMark } from "./LabelIconMark"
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
  const waitingChecks = (checks ?? []).filter((summary) =>
    summary.outstanding_for.some((id) => id.toLowerCase() === record.task.id.toLowerCase()),
  )
  const titleLines = clampCardTitleLines(settings?.card_title_lines)
  const labels = splitCardLabels(record.task.labels, settings?.icon_only_labels)
  const headerRef = useRef<HTMLDivElement>(null)
  const iconsFit = useIconLabelsFit(headerRef, labels.icons.length)
  const headerIcons = iconsFit ? labels.icons : []
  const footerIcons = iconsFit ? [] : labels.icons
  const commentCount = record.task.comments.length
  const hasFooter =
    labels.text.length > 0 ||
    footerIcons.length > 0 ||
    isBlocked ||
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
          ? "fui-floating border-line bg-popup shadow-float"
          : isDragging
            ? "border-accent-border opacity-45"
            : `border-line hover:border-line-strong ${actions ? "hover:bg-input" : ""}`
      } ${onSelect ? "cursor-pointer" : ""}`}
    >
      <div ref={headerRef} className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <TaskId
            id={record.task.id}
            className="shrink-0 font-mono text-xs font-medium text-fg-secondary"
          />
          {showStatusContext ? (
            <StatusPill
              label={formatStatusLabel(projectConfig, record.task.status)}
              group={record.status_group}
              statusId={record.task.status}
              projectConfig={projectConfig}
              className="min-w-0"
            />
          ) : (
            <TypeBadge
              typeId={record.task.type}
              projectConfig={projectConfig}
              className="min-w-0"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {record.task.github ? (
            <span
              data-tooltip={`${strings.github.cardMarker} #${record.task.github.number}`}
              className="text-fg-muted"
            >
              <CircleDot className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{strings.github.cardMarker}</span>
            </span>
          ) : null}
          {waitingChecks.length > 0 ? (
            <span data-tooltip={strings.checks.cardMarker} className="text-warning">
              <FlaskConical className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{strings.checks.cardMarker}</span>
            </span>
          ) : null}
          {headerIcons.length > 0 ? (
            <span data-label-icons className="inline-flex items-center gap-1.5">
              {headerIcons.map((labelId) => (
                <LabelIconMark
                  key={labelId}
                  labelId={labelId}
                  projectConfig={projectConfig}
                  look="plain"
                />
              ))}
            </span>
          ) : null}
          {commentCount > 0 ? (
            <span
              data-tooltip={strings.task.commentCount(commentCount)}
              className="tabular-nums inline-flex items-center gap-1 text-xs text-fg-muted"
            >
              <MessageSquare className="size-3" aria-hidden="true" />
              <span>{commentCount}</span>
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
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <SubprojectBadge
            projectUid={record.project_uid}
            config={projectConfig}
            subprojectId={record.task.subproject}
          />
          {isBlocked ? (
            <span
              data-tooltip={strings.task.blocked}
              data-tone="error" className="fui-badge"
            >
              <Ban className="size-2.5 shrink-0" aria-hidden="true" />
              <span>{strings.task.blocked}</span>
            </span>
          ) : null}
          {footerIcons.map((labelId) => (
            <LabelIconMark
              key={labelId}
              labelId={labelId}
              projectConfig={projectConfig}
              look="square"
            />
          ))}
          {labels.text.map((labelId) => (
            <LabelChip
              key={labelId}
              labelId={labelId}
              labelText={formatLabelName(projectConfig, labelId)}
              projectConfig={projectConfig}
            />
          ))}
        </div>
      ) : null}

      {acceptsPasses(record) ? (
        <OngoingPassRow record={record} waitingCheckId={waitingChecks[0]?.check.id} />
      ) : null}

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
