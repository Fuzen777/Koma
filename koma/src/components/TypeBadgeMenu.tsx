import { useState } from "react"
import { AnimatePresence } from "motion/react"
import { ChevronDown } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { resolveTypeColor } from "../taxonomyColors"
import { ContextMenu } from "./ContextMenu"
import { TypeBadge } from "./TypeBadge"

/** A task's type badge that opens the project's types in a menu, so the color stays on screen. */
export function TypeBadgeMenu({
  ariaLabel,
  typeId,
  projectConfig,
  onChange,
}: {
  ariaLabel: string
  typeId: string
  projectConfig: ProjectConfig
  onChange: (typeId: string) => void
}) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const color = resolveTypeColor(typeId, projectConfig)

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setAnchor({ x: rect.left, y: rect.bottom + 4 })
        }}
        className="relative inline-flex max-w-full items-center rounded"
      >
        <TypeBadge typeId={typeId} projectConfig={projectConfig} className="pr-5" />
        <ChevronDown
          style={color ? { color } : undefined}
          className={`pointer-events-none absolute right-1.5 size-3 opacity-75 ${color ? "" : "text-fg-secondary"}`}
          aria-hidden="true"
        />
      </button>
      <AnimatePresence>
        {anchor ? (
          <ContextMenu
            key="type-menu"
            x={anchor.x}
            y={anchor.y}
            groups={[
              {
                id: "types",
                items: projectConfig.types.map((item) => ({
                  id: item.id,
                  label: item.label,
                  isCurrent: item.id === typeId,
                  onSelect: () => onChange(item.id),
                })),
              },
            ]}
            onClose={() => setAnchor(null)}
          />
        ) : null}
      </AnimatePresence>
    </>
  )
}
