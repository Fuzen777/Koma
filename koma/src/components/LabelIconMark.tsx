import { Badge } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { resolveLabelColor } from "../taxonomyColors"
import { formatLabelName } from "../taskUtils"
import { LabelIcon } from "./LabelIcon"

interface LabelIconMarkProps {
  labelId: string
  projectConfig?: ProjectConfig
  /** `plain` in a card's header, `square` on its last line. */
  look: "plain" | "square"
}

/** A built-in label shown as its icon alone, with its name on hover. */
export function LabelIconMark({ labelId, projectConfig, look }: LabelIconMarkProps) {
  const color = resolveLabelColor(labelId, projectConfig) ?? undefined
  const name = formatLabelName(projectConfig, labelId)
  if (look === "square") {
    return (
      <Badge
        color={color}
        tooltip={name}
        aria-label={name}
        role="img"
        className="w-5 shrink-0 justify-center px-0!"
        icon={<LabelIcon labelId={labelId} className="size-3" />}
      />
    )
  }
  return (
    <span
      data-tooltip={name}
      aria-label={name}
      role="img"
      style={{ color }}
      className="inline-flex shrink-0 text-fg-secondary"
    >
      <LabelIcon labelId={labelId} className="size-3.5" />
    </span>
  )
}
