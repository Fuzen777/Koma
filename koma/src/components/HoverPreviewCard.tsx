import { Ban } from "lucide-react"
import { HoverCard } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskPreview } from "../bindings/TaskPreview"
import { useFloatingPresence } from "../floatingPresence"
import type { AnchorRect } from "../hoverPreview"
import { strings } from "../strings"
import { formatLabelName, formatStatusLabel } from "../taskUtils"
import { LabelChip } from "./LabelChip"
import { PriorityBadge } from "./PriorityBadge"
import { StatusPill } from "./StatusPill"
import { TypeBadge } from "./TypeBadge"

interface HoverPreviewCardProps {
  preview: TaskPreview
  anchor: AnchorRect
  projectConfig?: ProjectConfig
  onClose: () => void
}

export function HoverPreviewCard({ preview, anchor, projectConfig, onClose }: HoverPreviewCardProps) {
  const isOpen = useFloatingPresence()
  return (
    <HoverCard
      anchor={isOpen ? anchor : null}
      onClose={onClose}
      eyebrow={
        <>
          <span className="font-mono font-medium">{preview.id}</span>
          <span className="min-w-0 flex-1 truncate">{preview.project_name}</span>
          <PriorityBadge priority={preview.priority} />
        </>
      }
      title={preview.title}
      badges={
        <>
          <StatusPill
            label={formatStatusLabel(projectConfig, preview.status)}
            group={preview.status_group}
            statusId={preview.status}
            projectConfig={projectConfig}
          />
          <TypeBadge typeId={preview.type} projectConfig={projectConfig} />
          {preview.is_blocked ? (
            <span data-tone="error" className="fui-badge">
              <Ban className="size-2.5 shrink-0" aria-hidden="true" />
              <span>{strings.task.blocked}</span>
            </span>
          ) : null}
          {preview.labels.map((labelId) => (
            <LabelChip
              key={labelId}
              labelId={labelId}
              labelText={formatLabelName(projectConfig, labelId)}
              projectConfig={projectConfig}
            />
          ))}
        </>
      }
      description={
        <span className={preview.description_excerpt ? undefined : "italic"}>
          {preview.description_excerpt || strings.task.noDescription}
        </span>
      }
    />
  )
}
