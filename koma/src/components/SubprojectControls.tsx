import { Boxes } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { strings } from "../strings"
import {
  SUBPROJECT_NONE,
  findSubproject,
  projectSubprojects,
  type SubprojectFilterValue,
} from "../subprojects"

/** Badge naming a task's subproject; renders nothing for tasks without one. */
export function SubprojectBadge({
  config,
  subprojectId,
}: {
  config: ProjectConfig | undefined
  subprojectId: string | null | undefined
}) {
  const subproject = findSubproject(config, subprojectId)
  if (!subprojectId) {
    return null
  }
  const name = subproject?.name ?? subprojectId
  return (
    <span
      title={`${strings.subprojects.label}: ${name}`}
      className="inline-flex h-5 max-w-40 items-center gap-1 rounded border border-line bg-input px-1.5 text-[11px] font-medium text-fg-secondary"
    >
      <Boxes className="size-2.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** Board and List filter; hidden for projects without subprojects. */
export function SubprojectFilterSelect({
  config,
  value,
  onChange,
}: {
  config: ProjectConfig
  value: SubprojectFilterValue
  onChange: (value: SubprojectFilterValue) => void
}) {
  const subprojects = projectSubprojects(config)
  if (subprojects.length === 0) {
    return null
  }
  return (
    <select
      aria-label={strings.subprojects.label}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
      className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
    >
      <option value="">{strings.subprojects.allSubprojects}</option>
      {subprojects.map((sub) => (
        <option key={sub.id} value={sub.id}>
          {sub.name}
        </option>
      ))}
      <option value={SUBPROJECT_NONE}>{strings.subprojects.noSubproject}</option>
    </select>
  )
}

/** Picks a task's subproject, or none. */
export function SubprojectSelect({
  config,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  config: ProjectConfig | undefined
  value: string | null | undefined
  onChange: (value: string | null) => void
  ariaLabel: string
  className?: string
}) {
  const subprojects = projectSubprojects(config)
  const current = findSubproject(config, value)?.id ?? ""
  return (
    <select
      aria-label={ariaLabel}
      value={current}
      onChange={(event) => onChange(event.target.value || null)}
      className={className}
    >
      <option value="">{strings.subprojects.noSubproject}</option>
      {subprojects.map((sub) => (
        <option key={sub.id} value={sub.id}>
          {sub.name}
        </option>
      ))}
    </select>
  )
}
