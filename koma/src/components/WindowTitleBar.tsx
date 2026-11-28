import { useEffect, useState } from "react"
import { PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react"
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  subscribeWindowState,
  toggleMaximizeWindow,
} from "../api"
import { strings } from "../strings"

interface WindowTitleBarProps {
  contextTitle: string
  sidebarCollapsed: boolean
  newTaskShortcutLabel: string
  onToggleSidebar: () => void
  onNewTask: () => void
}

export function WindowTitleBar({
  contextTitle,
  sidebarCollapsed,
  newTaskShortcutLabel,
  onToggleSidebar,
  onNewTask,
}: WindowTitleBarProps) {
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
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden="true" />
          )}
        </button>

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
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onNewTask}
          title={`${strings.actions.newTask} (${newTaskShortcutLabel})`}
          className="mr-2 flex h-7 items-center gap-1.5 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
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
