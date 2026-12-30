import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { motion } from "motion/react"
import { Button, NotificationBell, TitleBarUpdateButton } from "@fuzen/ui/react"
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

/** Half the search field, plus the gap that keeps it apart from the project tabs. */
const SEARCH_HALF_WIDTH = 160

/** True while the project tabs reach the search field in the middle of the bar, so it shrinks to an icon. */
function useCompactSearch(tabsRef: RefObject<HTMLDivElement | null>, tabCount: number): boolean {
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const tabs = tabsRef.current
    const measure = () => {
      const tabsEnd = tabs ? tabs.getBoundingClientRect().left + tabs.scrollWidth : 0
      setCompact(tabsEnd > window.innerWidth / 2 - SEARCH_HALF_WIDTH)
    }
    measure()
    window.addEventListener("resize", measure)
    const observer = new ResizeObserver(measure)
    if (tabs) {
      observer.observe(tabs)
    }
    return () => {
      window.removeEventListener("resize", measure)
      observer.disconnect()
    }
  }, [tabsRef, tabCount])
  return compact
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
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const compactSearch = useCompactSearch(tabsRef, viewSwitcher?.tabs.length ?? 0)
  const sidebarToggleLabel = sidebarCollapsed
    ? strings.sidebar.expand
    : strings.sidebar.collapse

  return (
    <TitleBar
      left={
        <div className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
          <Button
            onClick={onToggleSidebar}
            aria-label={sidebarToggleLabel}
            tooltip={sidebarToggleLabel}
            className="shrink-0"
            variant="ghost"
            size="icon-sm"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            )}
          </Button>
          <div className="flex shrink-0 items-center">
            <Button
              onClick={history.onBack}
              disabled={!history.canGoBack}
              aria-label={strings.titleBar.back}
              tooltip={strings.titleBar.back}
              variant="ghost"
              size="icon-sm"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Button>
            <Button
              onClick={history.onForward}
              disabled={!history.canGoForward}
              aria-label={strings.titleBar.forward}
              tooltip={strings.titleBar.forward}
              variant="ghost"
              size="icon-sm"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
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
                ref={tabsRef}
                className="ml-2 flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg border border-line bg-card p-0.5 [scrollbar-width:none]"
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
                      style={projectColorStyle(viewSwitcher.accentColor ?? null)}
                      className="koma-project-tab relative inline-flex h-6 shrink-0 items-center rounded px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:text-fg"
                    >
                      {selected ? (
                        <motion.span
                          layoutId="titlebar-project-tab"
                          transition={MOTION_SPRING.glide}
                          aria-hidden="true"
                          className="koma-project-tab-active absolute inset-0 rounded"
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
        compactSearch ? null : (
          <div className="px-2">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label={strings.titleBar.searchLabel}
              className="koma-pressable koma-well flex h-[30px] w-72 items-center gap-2 rounded-lg px-2.5 text-[13px] text-fg-muted hover:border-line-strong hover:text-fg"
            >
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left">{strings.titleBar.searchLabel}</span>
              <kbd className="shrink-0 rounded border border-line bg-input px-1.5 font-mono text-[11px]">
                {strings.sidebar.searchShortcut}
              </kbd>
            </button>
          </div>
        )
      }
      right={
        <>
          {compactSearch ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="mr-1"
              tooltip={`${strings.titleBar.searchLabel}\n${strings.sidebar.searchShortcut}`}
              aria-label={strings.titleBar.searchLabel}
              onClick={onOpenSearch}
            >
              <Search className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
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
          <Button
            onClick={onNewTask}
            tooltip={`${strings.actions.newTask} (${newTaskShortcutLabel})`}
            className="mr-2"
            variant="primary"
            size="sm"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{strings.actions.newTask}</span>
          </Button>
        </>
      }
    />
  )
}
