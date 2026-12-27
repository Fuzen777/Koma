import type { KeyboardEvent } from "react"
import { SETTINGS_TABS, type SettingsTab } from "../navigation"
import { strings } from "../strings"

/** The tabs across the top of Settings. The arrow keys, Home and End move between them. */
export function SettingsTabBar({
  activeTab,
  markedTabs,
  onSelect,
}: {
  activeTab: SettingsTab
  /** Tabs with something new, and the text that says what. */
  markedTabs: Partial<Record<SettingsTab, string>>
  onSelect: (tab: SettingsTab) => void
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = SETTINGS_TABS.indexOf(activeTab)
    const last = SETTINGS_TABS.length - 1
    const nextIndex = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (nextIndex === undefined || event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    event.preventDefault()
    const nextTab = SETTINGS_TABS[nextIndex]
    onSelect(nextTab)
    document.getElementById(`settings-tab-${nextTab}`)?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={strings.settings.tabsLabel}
      onKeyDown={handleKeyDown}
      className="flex flex-wrap gap-0.5 border-b border-line"
    >
      {SETTINGS_TABS.map((tab) => {
        const selected = tab === activeTab
        const mark = markedTabs[tab]
        return (
          <button
            key={tab}
            id={`settings-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? `settings-panel-${tab}` : undefined}
            tabIndex={selected ? 0 : -1}
            data-tooltip={mark}
            onClick={() => onSelect(tab)}
            className={`relative flex h-9 items-center gap-1.5 rounded-t-md px-3 text-[13px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-fill ${
              selected ? "font-medium text-fg" : "text-fg-secondary hover:bg-input hover:text-fg"
            }`}
          >
            {strings.settings.tabs[tab]}
            {mark ? (
              <span role="img" aria-label={mark} className="size-1.5 rounded-full bg-accent-fill" />
            ) : null}
            {selected ? (
              <span
                className="absolute right-3 -bottom-px left-3 border-b-2 border-accent"
                aria-hidden="true"
              />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
