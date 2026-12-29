import type { ReactNode } from "react"
import { motion } from "motion/react"
import { NotificationBell, TitleBarUpdateButton } from "@fuzen/ui/react"
import type { UpdaterSnapshot } from "@fuzen/ui/core"
import { ThemeButton, TitleBar } from "@fuzen/ui/tauri/react"
import { ArrowLeft, ArrowRight, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react"
import type { ThemeMode } from "../bindings/ThemeMode"
import { MOTION_SPRING } from "../motion"
import { projectColorStyle } from "../projectColor"
import { useIsDevBuild } from "../queries"
import { strings } from "../strings"

export interface TitleBarViewSwitcher<TabId extends string> {
  label: string
  accentColor?: string | null
  tabs: ReadonlyArray<{ id: TabId; label: string; badge?: ReactNode }>
  active: TabId
  onSelect: (tab: TabId) => void
}

interface WindowTitleBarProps<TabId extends string> {
  contextTitle: string
  sidebarCollapsed: boolean
  newTaskShortcutLabel: string
  themeMode: ThemeMode
  /** Board / List / Parked / Archive while a project is open. */
  viewSwitcher: TitleBarViewSwitcher<TabId> | null
  onToggleSidebar: () => void
  /** Back and Forward through the pages visited this session. */
  history: {
    canGoBack: boolean
    canGoForward: boolean
    onBack: () => void
    onForward: () => void
  }
  onNewTask: () => void
  onOpenSearch: () => void
  onSetTheme: (mode: ThemeMode) => void
  updater?: {
    snapshot: UpdaterSnapshot | null
    onClick: () => void
  }
  notifications?: {
    unreadCount: number
    open: boolean
    onClick: () => void
  }
}

export function WindowTitleBar<TabId extends string>({
  contextTitle,
  sidebarCollapsed,
  newTaskShortcutLabel,
  themeMode,
  viewSwitcher,
  onToggleSidebar,
  history,
  onNewTask,
  onOpenSearch,
  onSetTheme,
  updater,
  notifications,
}: WindowTitleBarProps<TabId>) {
  const { data: devBuild = false } = useIsDevBuild()
  const sidebarToggleLabel = sidebarCollapsed
    ? strings.sidebar.expand
    : strings.sidebar.collapse

  return (
    <TitleBar
      left={
        <div className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarToggleLabel}
            title={sidebarToggleLabel}
            className="koma-pressable flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-input hover:text-fg"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            )}
          </button>
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={history.onBack}
              disabled={!history.canGoBack}
              aria-label={strings.titleBar.back}
              title={strings.titleBar.back}
              className="koma-pressable flex size-7 items-center justify-center rounded-md text-fg-muted enabled:hover:bg-input enabled:hover:text-fg disabled:opacity-50"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={history.onForward}
              disabled={!history.canGoForward}
              aria-label={strings.titleBar.forward}
              title={strings.titleBar.forward}
              className="koma-pressable flex size-7 items-center justify-center rounded-md text-fg-muted enabled:hover:bg-input enabled:hover:text-fg disabled:opacity-50"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex h-11 min-w-0 flex-1 items-center gap-2 pr-3">
            <span className="text-[13px] font-semibold tracking-tight text-fg">{strings.appName}</span>
            {devBuild ? <span className="fui-dev-pill">Dev</span> : null}
            <span className="text-xs text-fg-muted">/</span>
            <span className="truncate text-xs font-medium text-fg-secondary">{contextTitle}</span>
            {viewSwitcher ? (
              <div
                role="tablist"
                aria-label={viewSwitcher.label}
                className="ml-2 flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-input p-0.5"
              >
                {viewSwitcher.tabs.map((tab) => {
                  const selected = tab.id === viewSwitcher.active
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => viewSwitcher.onSelect(tab.id)}
                      className={`relative inline-flex h-6 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                        selected
                          ? "text-fg"
                          : "text-fg-secondary hover:bg-input-hover hover:text-fg"
                      }`}
                    >
                      {selected ? (
                        <motion.span
                          layoutId="titlebar-project-tab"
                          transition={MOTION_SPRING.settle}
                          aria-hidden="true"
                          style={projectColorStyle(viewSwitcher.accentColor ?? null)}
                          className={`absolute inset-0 rounded-md ${
                            viewSwitcher.accentColor ? "koma-project-tab-active" : "bg-active"
                          }`}
                        />
                      ) : null}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {tab.label}
                        {tab.badge}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>
        </div>
      }
      center={
        <div className="px-2">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={strings.titleBar.searchLabel}
            className="koma-pressable flex h-7 w-72 max-w-[32vw] items-center gap-2 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-muted hover:border-fg-secondary hover:text-fg"
          >
            <Search className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-left">{strings.titleBar.searchLabel}</span>
            <kbd className="shrink-0 rounded border border-line bg-card px-1.5 font-mono text-[10px]">
              {strings.sidebar.searchShortcut}
            </kbd>
          </button>
        </div>
      }
      right={
        <>
          {updater ? (
            <TitleBarUpdateButton snapshot={updater.snapshot} onClick={updater.onClick} />
          ) : null}
          {notifications ? (
            <NotificationBell
              unreadCount={notifications.unreadCount}
              open={notifications.open}
              onClick={notifications.onClick}
              label={strings.notifications.bellLabel}
            />
          ) : null}
          <ThemeButton theme={themeMode} onChange={onSetTheme} />
          <button
            type="button"
            onClick={onNewTask}
            title={`${strings.actions.newTask} (${newTaskShortcutLabel})`}
            className="koma-pressable mr-2 flex h-7 items-center gap-1.5 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent hover:bg-accent-fill-hover"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{strings.actions.newTask}</span>
          </button>
        </>
      }
    />
  )
}
