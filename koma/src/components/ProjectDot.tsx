import type { ProjectConfig } from "../bindings/ProjectConfig"
import { getProjectColor } from "../projectColor"

/** A project's color as a small dot, where tasks from several projects mix. */
export function ProjectDot({ config, name }: { config: ProjectConfig | undefined; name?: string }) {
  return (
    <span
      aria-hidden="true"
      data-tooltip={name}
      style={{ background: getProjectColor(config) ?? "var(--color-fg-muted)" }}
      className="size-2 shrink-0 rounded-full"
    />
  )
}
