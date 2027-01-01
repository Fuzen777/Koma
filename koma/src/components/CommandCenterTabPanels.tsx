import { useState, type ReactNode } from "react"
import { Check, CheckCheck, Copy, CornerUpRight, Play, type LucideIcon } from "lucide-react"
import { Button, CollapsibleSection } from "@fuzen/ui/react"
import { formatNotificationRelativeTime } from "@fuzen/ui/core"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  TAB_GROUP_LIMIT,
  countCatchUp,
  countWaiting,
  type CatchUpEntry,
  type CatchUpGroups,
  type WaitingCheck,
  type WaitingGroups,
} from "../commandCenterTabs"
import { showCutTextAsTooltip } from "../cutText"
import { calendarDaysBetween, isOngoing, lastPassAt } from "../ongoing"
import { strings } from "../strings"
import { tintedBadgeStyle } from "../taxonomyColors"
import {
  formatGrillProjectCommand,
  formatGrillTaskCommand,
  formatShortDate,
  formatSkillProjectCommand,
  formatStatusLabel,
  parseTimestampMs,
} from "../taskUtils"
import { AnimatedCount } from "./AnimatedCount"
import { EmptyState } from "./EmptyState"
import { ProjectDot } from "./ProjectDot"
import { TaskId, TaskReference } from "./TaskReference"

const copy = strings.commandCenter

const KIND_COLORS = {
  check: "var(--color-warning)",
  review: "var(--color-group-review)",
  grill: "var(--color-accent)",
  blocked: "var(--fui-error)",
} as const

const ROW_CLASS =
  "flex min-h-10 min-w-0 items-center gap-2.5 rounded-md border border-line bg-card px-2.5 py-1 text-left text-[13px] text-fg transition-colors hover:border-line-strong hover:bg-input"

type ConfigLookup = ReadonlyMap<string, ProjectConfig>

/** What the three tabs share: which groups are folded, and how a task is opened. */
interface PanelProps {
  configs: ConfigLookup
  isSearching: boolean
  foldedGroups: ReadonlyArray<string>
  onToggleGroup: (groupId: string) => void
  onSelectTask: (record: TaskRecord) => void
}

function KindBadge({ kind }: { kind: keyof typeof KIND_COLORS }) {
  return (
    <span style={tintedBadgeStyle(KIND_COLORS[kind])} className="fui-badge w-16 shrink-0 justify-center">
      {copy.kinds[kind]}
    </span>
  )
}

/** A group of rows that folds, showing its first rows until Show More. Left out when empty. */
function RowGroup<Item>({
  id,
  title,
  items,
  renderRow,
  actions,
  foldedGroups,
  onToggleGroup,
}: {
  id: string
  title: string
  items: ReadonlyArray<Item>
  renderRow: (item: Item) => ReactNode
  actions?: ReactNode
  foldedGroups: ReadonlyArray<string>
  onToggleGroup: (groupId: string) => void
}) {
  const [showAll, setShowAll] = useState(false)
  if (items.length === 0) {
    return null
  }
  const hiddenCount = items.length - TAB_GROUP_LIMIT
  return (
    <CollapsibleSection
      look="bar"
      title={title}
      count={<AnimatedCount value={items.length} />}
      actions={actions}
      open={!foldedGroups.includes(id)}
      onOpenChange={() => onToggleGroup(id)}
    >
      <div className="flex flex-col gap-1 py-1.5">
        {(showAll ? items : items.slice(0, TAB_GROUP_LIMIT)).map(renderRow)}
        {hiddenCount > 0 ? (
          <Button size="sm" className="mt-1 self-center" onClick={() => setShowAll((prev) => !prev)}>
            {showAll ? copy.showLess : `${copy.showMore} (+${hiddenCount})`}
          </Button>
        ) : null}
      </div>
    </CollapsibleSection>
  )
}

function TaskRow({
  record,
  configs,
  onSelectTask,
  badge,
  detail,
  trailing,
  actions,
}: {
  record: TaskRecord
  configs: ConfigLookup
  onSelectTask: (record: TaskRecord) => void
  badge?: ReactNode
  detail?: ReactNode
  trailing?: string
  actions?: ReactNode
}) {
  return (
    <TaskReference
      as="div"
      taskId={record.task.id}
      projectUid={record.project_uid}
      record={record}
      role="button"
      tabIndex={0}
      onClick={() => onSelectTask(record)}
      onKeyDown={(event) => {
        // Enter on one of the row's own buttons is that button's.
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
          onSelectTask(record)
        }
      }}
      className={`${ROW_CLASS} cursor-pointer`}
    >
      {badge}
      <ProjectDot config={configs.get(record.project_uid)} name={record.project_name} />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
        <span className="max-w-full truncate">{record.task.title}</span>
        {detail}
      </span>
      <TaskId
        id={record.task.id}
        className="shrink-0 font-mono text-xs text-fg-secondary"
      />
      {trailing ? (
        <span className="w-16 shrink-0 text-right text-xs text-fg-muted tabular-nums">{trailing}</span>
      ) : null}
      {actions ? <span className="flex shrink-0 items-center gap-1">{actions}</span> : null}
    </TaskReference>
  )
}

/** Which pass a check comes back for, when an ongoing task asks for it. */
function passDetail(records: ReadonlyArray<TaskRecord>): string | null {
  const passedAt = records
    .filter((record) => isOngoing(record.task.labels))
    .map((record) => lastPassAt(record.task.comments))
    .find((at) => at !== null)
  if (!passedAt) {
    return null
  }
  return calendarDaysBetween(parseTimestampMs(passedAt), Date.now()) === 0
    ? strings.checks.afterPassToday
    : strings.checks.afterPassOn(formatShortDate(passedAt))
}

function CheckRow({
  check,
  configs,
  onSelectTask,
  onRunCheck,
}: {
  check: WaitingCheck
  configs: ConfigLookup
  onSelectTask: (record: TaskRecord) => void
  onRunCheck: (check: WaitingCheck) => void
}) {
  const { item, records } = check
  return (
    <div className={ROW_CLASS}>
      <KindBadge kind="check" />
      <ProjectDot config={configs.get(item.project_uid)} name={item.project_name} />
      <button
        type="button"
        onClick={() => onRunCheck(check)}
        onMouseOver={showCutTextAsTooltip}
        className="min-w-0 truncate text-left"
      >
        {item.title}
      </button>
      <span className="mr-auto shrink-0 text-xs text-fg-muted tabular-nums">
        {passDetail(records)}
      </span>
      {records.map((record) => (
        <TaskReference
          key={record.internal_uid}
          as="button"
          type="button"
          taskId={record.task.id}
          projectUid={record.project_uid}
          record={record}
          onClick={() => onSelectTask(record)}
          className="shrink-0 font-mono text-xs text-fg-secondary hover:text-fg hover:underline"
        >
          <TaskId id={record.task.id} />
        </TaskReference>
      ))}
      <Button size="sm" className="shrink-0" onClick={() => onRunCheck(check)}>
        <Play className="size-3" aria-hidden="true" />
        <span>{strings.checks.run}</span>
      </Button>
    </div>
  )
}

function TabEmptyState({
  isSearching,
  title,
  description,
}: {
  isSearching: boolean
  title: string
  description: string
}) {
  return isSearching ? (
    <EmptyState title={copy.noMatchesTitle} description={copy.noMatchesBody} />
  ) : (
    <EmptyState icon={Check} title={title} description={description} />
  )
}

function RowButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <Button
      size="sm"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      <Icon className="size-3" aria-hidden="true" />
      <span>{label}</span>
    </Button>
  )
}

/** What waits on a person, handled from the list. */
export function WaitingOnYouPanel({
  groups,
  renderReviewActions,
  onRunCheck,
  onCopy,
  ...panel
}: PanelProps & {
  groups: WaitingGroups
  renderReviewActions: (record: TaskRecord) => ReactNode
  onRunCheck: (check: WaitingCheck) => void
  onCopy: (text: string, copiedTitle: string) => void
}) {
  const { configs, onSelectTask, foldedGroups, onToggleGroup } = panel
  if (countWaiting(groups) === 0) {
    return (
      <TabEmptyState
        isSearching={panel.isSearching}
        title={copy.waitingEmptyTitle}
        description={copy.waitingEmptyBody}
      />
    )
  }
  const row = { configs, onSelectTask }
  const fold = { foldedGroups, onToggleGroup }
  return (
    <div className="flex flex-col gap-2">
      <RowGroup
        id="checks"
        title={copy.groups.checks}
        items={groups.checks}
        {...fold}
        renderRow={(check) => (
          <CheckRow
            key={`${check.item.project_uid}:${check.item.check_id}`}
            check={check}
            onRunCheck={onRunCheck}
            {...row}
          />
        )}
      />
      <RowGroup
        id="reviews"
        title={copy.groups.reviews}
        items={groups.reviews}
        {...fold}
        renderRow={(record) => (
          <TaskRow
            key={record.internal_uid}
            record={record}
            badge={<KindBadge kind="review" />}
            actions={renderReviewActions(record)}
            {...row}
          />
        )}
      />
      <RowGroup
        id="grills"
        title={copy.groups.grills}
        items={groups.grills}
        {...fold}
        renderRow={(record) => (
          <TaskRow
            key={record.internal_uid}
            record={record}
            badge={<KindBadge kind="grill" />}
            actions={
              <RowButton
                icon={Copy}
                label={copy.copyGrill}
                onClick={() =>
                  onCopy(
                    formatGrillTaskCommand(record.task.id, record.task.title),
                    strings.projectMenu.copiedGrillCommandTitle,
                  )
                }
              />
            }
            {...row}
          />
        )}
      />
      <RowGroup
        id="blocked"
        title={copy.groups.blocked}
        items={groups.blocked}
        {...fold}
        renderRow={({ record, blockers }) => {
          const [first, ...others] = blockers
          const status = formatStatusLabel(configs.get(first.project_uid), first.task.status)
          return (
            <TaskRow
              key={record.internal_uid}
              record={record}
              badge={<KindBadge kind="blocked" />}
              detail={
                <span className="max-w-full truncate text-xs text-fg-muted">
                  {copy.waitingFor} <TaskId id={first.task.id} /> · {status}
                  {others.length > 0 ? ` (+${others.length} ${copy.moreSuffix})` : ""}
                </span>
              }
              actions={
                <RowButton
                  icon={CornerUpRight}
                  label={copy.openBlocker}
                  onClick={() => onSelectTask(first)}
                />
              }
              {...row}
            />
          )
        }}
      />
    </div>
  )
}

/** One row per project, with the Koma commands that start work on it. */
export function StartWorkPanel({
  projects,
  isSearching,
  onSelectProject,
  onCopy,
}: {
  projects: ReadonlyArray<ProjectSummary>
  isSearching: boolean
  onSelectProject: (projectUid: string) => void
  onCopy: (text: string, copiedTitle: string) => void
}) {
  if (projects.length === 0) {
    return (
      <TabEmptyState
        isSearching={isSearching}
        title={copy.startEmptyTitle}
        description={copy.startEmptyBody}
      />
    )
  }
  const countClass = "w-20 shrink-0 text-center tabular-nums"
  const actionsClass = "flex w-56 shrink-0 justify-end gap-1"
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2.5 px-2.5 pb-1 text-xs text-fg-muted">
        <span className="flex-1" />
        <span className={countClass}>{copy.readyColumn}</span>
        <span className={countClass}>{copy.toGrillColumn}</span>
        <span className={actionsClass} />
      </div>
      {projects.map((project) => (
        <div key={project.uid} className={ROW_CLASS}>
          <ProjectDot config={project.config} />
          <button
            type="button"
            data-tooltip={copy.openProjectTitle}
            onClick={() => onSelectProject(project.uid)}
            className="min-w-0 flex-1 truncate text-left font-semibold"
          >
            {project.name}
          </button>
          <span
            className={`${countClass} font-semibold ${project.agent_ready_count > 0 ? "text-success" : "text-fg-muted"}`}
          >
            <AnimatedCount value={project.agent_ready_count} />
          </span>
          <span
            className={`${countClass} font-semibold ${project.agent_unready_count > 0 ? "text-accent" : "text-fg-muted"}`}
          >
            <AnimatedCount value={project.agent_unready_count} />
          </span>
          <span className={actionsClass}>
            {project.agent_ready_count > 0 ? (
              <RowButton
                icon={Copy}
                label={copy.copyWorkShort}
                onClick={() =>
                  onCopy(
                    formatSkillProjectCommand("koma-work", project.prefix),
                    strings.projectMenu.copiedWorkCommandTitle,
                  )
                }
              />
            ) : null}
            {project.agent_unready_count > 0 ? (
              <RowButton
                icon={Copy}
                label={copy.copyGrillShort}
                onClick={() =>
                  onCopy(
                    formatGrillProjectCommand(project.prefix),
                    strings.projectMenu.copiedGrillCommandTitle,
                  )
                }
              />
            ) : null}
          </span>
        </div>
      ))}
    </div>
  )
}

/** What happened since the last Mark as Seen. */
export function CatchUpPanel({
  groups,
  onMarkSeen,
  ...panel
}: PanelProps & { groups: CatchUpGroups; onMarkSeen: () => void }) {
  if (countCatchUp(groups) === 0) {
    return (
      <TabEmptyState
        isSearching={panel.isSearching}
        title={copy.catchUpEmptyTitle}
        description={copy.catchUpEmptyBody}
      />
    )
  }
  const sections: Array<{ id: string; title: string; items: CatchUpEntry[] }> = [
    { id: "finished", title: copy.groups.finished, items: groups.finished },
    { id: "sentToReview", title: copy.groups.sentToReview, items: groups.sentToReview },
    { id: "deferred", title: copy.groups.deferred, items: groups.deferred },
  ].filter((section) => section.items.length > 0)
  // A search hides part of the list, and clearing what is hidden would lose it.
  const markAsSeen = panel.isSearching ? null : (
    <Button size="sm" onClick={onMarkSeen}>
      <CheckCheck className="size-3.5" aria-hidden="true" />
      <span>{copy.markAsSeen}</span>
    </Button>
  )
  return (
    <div className="flex flex-col gap-2">
      {sections.map((section, index) => (
        <RowGroup
          key={section.id}
          id={section.id}
          title={section.title}
          items={section.items}
          actions={index === 0 ? markAsSeen : undefined}
          foldedGroups={panel.foldedGroups}
          onToggleGroup={panel.onToggleGroup}
          renderRow={({ record, at }) => (
            <TaskRow
              key={record.internal_uid}
              record={record}
              configs={panel.configs}
              onSelectTask={panel.onSelectTask}
              trailing={formatNotificationRelativeTime(parseTimestampMs(at))}
            />
          )}
        />
      ))}
    </div>
  )
}
