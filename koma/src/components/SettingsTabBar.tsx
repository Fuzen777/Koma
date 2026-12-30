import { Tabs } from "@fuzen/ui/react"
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
  return (
    <Tabs
      ariaLabel={strings.settings.tabsLabel}
      className="w-full flex-wrap"
      value={activeTab}
      onChange={onSelect}
      items={SETTINGS_TABS.map((tab) => {
        const mark = markedTabs[tab]
        return {
          id: tab,
          tooltip: mark,
          label: (
            <span className="inline-flex items-center gap-1.5">
              {strings.settings.tabs[tab]}
              {mark ? (
                <span role="img" aria-label={mark} className="size-1.5 rounded-full bg-accent-fill" />
              ) : null}
            </span>
          ),
        }
      })}
    />
  )
}
