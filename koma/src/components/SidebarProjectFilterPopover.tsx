import { useRef, useState } from "react"
import { Check, RotateCcw, SlidersHorizontal } from "lucide-react"
import { Button, PopoverPanel } from "@fuzen/ui/react"
import type { ProjectSort } from "../bindings/ProjectSort"
import type { SidebarActivityScope } from "../bindings/SidebarActivityScope"
import { SIDEBAR_ACTIVITY_SCOPES, isSidebarSortFilterActive } from "../projectOrder"
import { PROJECT_SORT_OPTIONS } from "../projectSortOptions"
import { strings } from "../strings"

function sortLabel(sort: ProjectSort): string {
  switch (sort) {
    case "manual":
      return strings.projectSort.manual
    case "last_activity":
      return strings.projectSort.lastActivity
    case "alphabetical":
      return strings.projectSort.alphabetical
  }
}

interface SidebarProjectFilterPopoverProps {
  projectSort: ProjectSort
  excludePinned: boolean
  activityScope: SidebarActivityScope
  hideEmptyProjects: boolean
  onSetProjectSort: (sort: ProjectSort) => void
  onSetExcludePinned: (exclude: boolean) => void
  onSetActivityScope: (scope: SidebarActivityScope) => void
  onSetHideEmptyProjects: (hide: boolean) => void
  onReset: () => void
}

/** Compact sidebar header trigger opening the Sort & Filter popover for projects. */
export function SidebarProjectFilterPopover({
  projectSort,
  excludePinned,
  activityScope,
  hideEmptyProjects,
  onSetProjectSort,
  onSetExcludePinned,
  onSetActivityScope,
  onSetHideEmptyProjects,
  onReset,
}: SidebarProjectFilterPopoverProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const activeIndicator = isSidebarSortFilterActive(projectSort, activityScope)
  const canReset =
    projectSort !== "manual" || activityScope !== "all" || !hideEmptyProjects || !excludePinned
  const tooltip = activeIndicator
    ? `${strings.projectSort.sortAndFilter} (${sortLabel(projectSort)} · ${strings.projectSort.scopes[activityScope]})`
    : strings.projectSort.sortAndFilter

  return (
    <>
      <Button
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tooltip}
        tooltip={tooltip}
        onClick={() => setOpen((prev) => !prev)}
        variant="ghost"
        size="icon-sm"
        active={activeIndicator || open || undefined}
      >
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        {activeIndicator ? (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 size-1.5 rounded-full bg-accent"
          />
        ) : null}
      </Button>

      <PopoverPanel
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        label={strings.projectSort.sortAndFilter}
        width={240}
      >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-fg">
                      {strings.projectSort.popoverHeading}
                    </span>
                    {canReset ? (
                      <button
                        type="button"
                        onClick={onReset}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>{strings.projectSort.reset}</span>
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-2.5">
                    <p className="mb-1 text-xs font-medium text-fg-muted">
                      {strings.projectSort.sortByHeading}
                    </p>
                    <div className="flex flex-col gap-0.5">
                      {PROJECT_SORT_OPTIONS.map((option) => {
                        const selected = projectSort === option.value
                        return (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSetProjectSort(option.value)}
                            className={`flex h-7 w-full items-center justify-between rounded-md px-2 text-left text-xs transition-colors ${
                              selected
                                ? "bg-accent-soft font-medium text-accent"
                                : "text-fg-secondary hover:bg-input hover:text-fg"
                            }`}
                          >
                            <span>{option.label}</span>
                            {selected ? (
                              <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-2">
                      <label
                        className={`flex items-center gap-2 text-xs ${
                          projectSort === "manual"
                            ? "cursor-not-allowed text-fg-muted opacity-60"
                            : "cursor-pointer text-fg"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={excludePinned}
                          disabled={projectSort === "manual"}
                          onChange={(event) => onSetExcludePinned(event.target.checked)}
                          className="size-3.5 rounded border-line accent-accent-fill"
                        />
                        <span>{strings.projectSort.excludePinned}</span>
                      </label>
                      {projectSort === "manual" ? (
                        <p className="mt-1 text-xs text-fg-muted">
                          {strings.projectSort.excludePinnedManualHint}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-2.5 border-t border-line pt-2.5">
                    <p className="mb-1.5 text-xs font-medium text-fg-muted">
                      {strings.projectSort.activityFilterHeading}
                    </p>
                    <div className="grid grid-cols-2 gap-1">
                      {SIDEBAR_ACTIVITY_SCOPES.map((scope) => {
                        const selected = activityScope === scope
                        return (
                          <Button
                            key={scope}
                            onClick={() => onSetActivityScope(scope)}
                            size="sm"
                            active={selected}
                          >
                            {strings.projectSort.scopes[scope]}
                          </Button>
                        )
                      })}
                    </div>
                    {projectSort === "last_activity" && activityScope !== "all" ? (
                      <p className="mt-1.5 text-xs text-fg-muted">
                        {strings.projectSort.scopedActivityHint}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-2.5 border-t border-line pt-2.5">
                    <label
                      className={`flex items-center gap-2 text-xs ${
                        activityScope === "all"
                          ? "cursor-not-allowed text-fg-muted opacity-60"
                          : "cursor-pointer text-fg"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={hideEmptyProjects}
                        disabled={activityScope === "all"}
                        onChange={(event) => onSetHideEmptyProjects(event.target.checked)}
                        className="size-3.5 rounded border-line accent-accent-fill"
                      />
                      <span>{strings.projectSort.hideEmptyProjects}</span>
                    </label>
                    {activityScope === "all" ? (
                      <p className="mt-1 text-xs text-fg-muted">
                        {strings.projectSort.hideEmptyProjectsHint}
                      </p>
                    ) : null}
                  </div>
      </PopoverPanel>
    </>
  )
}
