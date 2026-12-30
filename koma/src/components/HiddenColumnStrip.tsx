import { useDroppable } from "@dnd-kit/core"
import { motion } from "motion/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { StatusGroup } from "../bindings/StatusGroup"
import { HIDDEN_COLUMN_DRAG_KIND, columnDropId, type BoardAxis } from "../boardMath"
import { MOTION_DURATION } from "../motion"
import { strings } from "../strings"
import { resolveBoardColumnColor, tintedColumnStyle } from "../taxonomyColors"

interface HiddenColumn {
  id: string
  axis: BoardAxis
  valueId: string
  label: string
  statusGroup?: StatusGroup
}

function HiddenColumnTarget({
  column,
  projectConfig,
  isDropTarget,
}: {
  column: HiddenColumn
  projectConfig: ProjectConfig
  isDropTarget: boolean
}) {
  const { setNodeRef } = useDroppable({
    id: columnDropId(column.id),
    data: { kind: HIDDEN_COLUMN_DRAG_KIND },
  })
  const color = resolveBoardColumnColor(column, projectConfig)
  return (
    <div
      ref={setNodeRef}
      style={isDropTarget ? undefined : tintedColumnStyle(color)}
      className={`flex h-12 min-w-32 items-center justify-center rounded-lg border border-dashed px-4 text-xs font-medium transition-colors ${
        isDropTarget
          ? "border-accent-border bg-accent-soft text-accent ring-1 ring-inset ring-accent-border"
          : color
            ? "koma-tinted-column text-fg"
            : "border-line-strong bg-card text-fg-secondary"
      }`}
    >
      <span className="truncate">{column.label}</span>
    </div>
  )
}

/**
 * Drop targets for the Custom board's hidden empty columns, floating over the board while a card
 * is dragged so the columns underneath never move. It sits above the dragged card (dnd-kit's
 * overlay is at 999), which would otherwise cover the labels. Fades in without sliding: drop
 * targets are measured as soon as they mount.
 */
export function HiddenColumnStrip({
  columns,
  projectConfig,
  dropColumnId,
}: {
  columns: ReadonlyArray<HiddenColumn>
  projectConfig: ProjectConfig
  dropColumnId: string | null
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: MOTION_DURATION.fast }}
      className="fui-floating absolute inset-x-0 bottom-4 z-[1000] mx-auto flex w-fit max-w-full flex-col gap-1.5 rounded-xl border border-line bg-popup p-2 shadow-float"
    >
      <p className="px-1 text-xs font-medium text-fg-muted">{strings.board.hiddenColumns}</p>
      <div className="flex flex-wrap gap-2">
        {columns.map((column) => (
          <HiddenColumnTarget
            key={column.id}
            column={column}
            projectConfig={projectConfig}
            isDropTarget={dropColumnId?.toLowerCase() === column.id.toLowerCase()}
          />
        ))}
      </div>
    </motion.div>
  )
}
