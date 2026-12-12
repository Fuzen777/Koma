import { useEffect, useState, type ReactNode } from "react"
import { motion } from "motion/react"
import { ArrowLeft, ArrowRight, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Sun, SunMoon } from "lucide-react"
import type { ThemeMode } from "../bindings/ThemeMode"
import { nextAlternateTheme } from "../colorScheme"
import { MOTION_SPRING } from "../motion"
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  subscribeWindowState,
  toggleMaximizeWindow,
} from "../api"
import { strings } from "../strings"

export interface TitleBarViewSwitcher<TabId extends string> {
  label: string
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
}

const THEME_ICONS = { auto: SunMoon, dark: Moon, light: Sun } as const

/** Left click alternates Dark and Light; right click returns to Auto (follow Windows). */
function ThemeSwitch({
  mode,
  onSetTheme,
}: {
  mode: ThemeMode
  onSetTheme: (mode: ThemeMode) => void
}) {
  const Icon = THEME_ICONS[mode]
  const label = strings.theme.switchLabels[mode]
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => onSetTheme(nextAlternateTheme(mode))}
      onContextMenu={(event) => {
        event.preventDefault()
        if (mode !== "auto") {
          onSetTheme("auto")
        }
      }}
      className="koma-pressable mr-1 flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-input hover:text-fg"
    >
      <Icon key={mode} className="koma-theme-icon size-4" aria-hidden="true" />
    </button>
  )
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
}: WindowTitleBarProps<TabId>) {
  const [maximized, setMaximized] = useState(false)
  const [focused, setFocused] = useState(true)

  useEffect(() => {
    let active = true
    let cleanup = () => {}

    void isWindowMaximized().then((value) => {
      if (active) {
        setMaximized(value)
      }
    })

    void subscribeWindowState({
      onMaximizedChange: (nextMax) => {
        if (active) {
          setMaximized(nextMax)
        }
      },
      onFocusChange: (nextFocused) => {
        if (active) {
          setFocused(nextFocused)
        }
      },
    }).then((unlisten) => {
      if (active) {
        cleanup = unlisten
      } else {
        unlisten()
      }
    })

    return () => {
      active = false
      cleanup()
    }
  }, [])

  const sidebarToggleLabel = sidebarCollapsed
    ? strings.sidebar.expand
    : strings.sidebar.collapse
  const maxLabel = maximized
    ? strings.windowControls.restoreDown
    : strings.windowControls.maximize

  return (
    <header className="flex h-11 shrink-0 select-none items-center justify-between">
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

        <div
          data-tauri-drag-region
          onDoubleClick={() => void toggleMaximizeWindow()}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 pr-3"
        >
          <span
            data-tauri-drag-region
            className="text-[13px] font-semibold tracking-tight text-fg"
          >
            {strings.appName}
          </span>
          <span data-tauri-drag-region className="text-xs text-fg-muted">
            /
          </span>
          <span
            data-tauri-drag-region
            className="truncate text-xs font-medium text-fg-secondary"
          >
            {contextTitle}
          </span>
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
                        className="absolute inset-0 rounded-md bg-active"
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

      <div data-tauri-drag-region className="flex h-11 shrink-0 items-center justify-center px-2">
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

      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center justify-end">
        <ThemeSwitch mode={themeMode} onSetTheme={onSetTheme} />
        <button
          type="button"
          onClick={onNewTask}
          title={`${strings.actions.newTask} (${newTaskShortcutLabel})`}
          className="koma-pressable mr-2 flex h-7 items-center gap-1.5 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent hover:bg-accent-fill-hover"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>{strings.actions.newTask}</span>
        </button>

        <div
          className={`flex h-11 items-center ${focused ? "text-fg" : "text-fg-muted"}`}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={strings.windowControls.minimize}
            title={strings.windowControls.minimize}
            onClick={() => void minimizeWindow()}
            className="flex h-11 w-[46px] items-center justify-center text-[10px] transition-colors hover:bg-input active:bg-input-hover"
            style={{ fontFamily: "var(--font-caption)" }}
          >
            &#xE921;
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={maxLabel}
            title={maxLabel}
            onClick={() => void toggleMaximizeWindow()}
            className="flex h-11 w-[46px] items-center justify-center text-[10px] transition-colors hover:bg-input active:bg-input-hover"
            style={{ fontFamily: "var(--font-caption)" }}
          >
            {maximized ? "\uE923" : "\uE922"}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={strings.windowControls.close}
            title={strings.windowControls.close}
            onClick={() => void closeWindow()}
            className="flex h-11 w-[46px] items-center justify-center text-[10px] transition-colors hover:bg-close hover:text-on-close active:bg-close-pressed"
            style={{ fontFamily: "var(--font-caption)" }}
          >
            &#xE8BB;
          </button>
        </div>
      </div>
    </header>
  )
}
