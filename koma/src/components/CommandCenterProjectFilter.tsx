import { useRef, useState } from "react"
import { ChevronDown } from "lucide-react"
import { Button, PopoverPanel } from "@fuzen/ui/react"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { toggleSelectedProject } from "../commandCenter"
import { strings } from "../strings"
import { ProjectDot } from "./ProjectDot"

const PANEL_WIDTH = 240

/** Narrows the whole Command Center to one or several projects; none ticked means all of them. */
export function CommandCenterProjectFilter({
  projects,
  selected,
  onChange,
}: {
  projects: ReadonlyArray<ProjectSummary>
  selected: ReadonlyArray<string>
  onChange: (next: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const single = selected.length === 1 ? projects.find((proj) => proj.uid === selected[0]) : null
  const label =
    selected.length === 0
      ? strings.commandCenter.allProjects
      : (single?.name ?? `${selected.length} ${strings.commandCenter.projectsSelectedSuffix}`)

  const rowClass =
    "flex min-h-7 cursor-pointer items-center gap-2 rounded px-2 text-[13px] text-fg transition-colors hover:bg-input"

  return (
    <>
      <Button
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        active={selected.length > 0}
        tooltip={strings.commandCenter.filterByProject}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{label}</span>
        <ChevronDown
          className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </Button>
      <PopoverPanel
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        label={strings.commandCenter.filterByProject}
        width={PANEL_WIDTH}
      >
        <div className="koma-scroll flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto">
          <label className={rowClass}>
            <input
              type="checkbox"
              checked={selected.length === 0}
              onChange={() => onChange([])}
              className="size-3.5 shrink-0 accent-accent-fill"
            />
            <span>{strings.commandCenter.allProjects}</span>
          </label>
          <div className="my-1 border-t border-line" />
          {projects.map((project) => (
            <label key={project.uid} className={rowClass}>
              <input
                type="checkbox"
                checked={selected.includes(project.uid)}
                onChange={() => onChange(toggleSelectedProject(selected, project.uid))}
                className="size-3.5 shrink-0 accent-accent-fill"
              />
              <ProjectDot config={project.config} />
              <span className="min-w-0 truncate">{project.name}</span>
            </label>
          ))}
        </div>
      </PopoverPanel>
    </>
  )
}
