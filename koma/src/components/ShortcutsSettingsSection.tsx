import { useEffect, useState } from "react"
import { ChevronDown, ChevronRight, RotateCcw, X } from "lucide-react"
import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import { useSaveSettings } from "../queries"
import {
  SHORTCUT_ACTIONS,
  eventToBinding,
  findShortcutConflicts,
  formatBindingLabel,
  hasCustomKeybinds,
  resolveKeybinds,
  setShortcutRecording,
  type ShortcutActionDef,
  type ShortcutActionId,
} from "../shortcuts"
import { strings } from "../strings"
import { useToast } from "../toast"

export function ShortcutsSettingsSection({ settings }: { settings: AppSettings }) {
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null)
  const [showProjectJumps, setShowProjectJumps] = useState(false)

  const resolved = resolveKeybinds(settings)
  const conflicts = findShortcutConflicts(resolved)
  const overrides = settings.keybinds ?? {}

  const actionById = new Map(SHORTCUT_ACTIONS.map((action) => [action.id, action]))

  useEffect(() => {
    setShortcutRecording(recordingId !== null)
    return () => setShortcutRecording(false)
  }, [recordingId])

  const persistKeybinds = async (nextMap: Record<string, string>) => {
    try {
      await saveSettings.mutateAsync({ ...settings, keybinds: nextMap })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.shortcuts.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  useEffect(() => {
    if (!recordingId) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()

      if (event.code === "Escape" || event.key === "Escape") {
        setRecordingId(null)
        return
      }

      const result = eventToBinding(event)
      if (!result.ok) {
        if (result.reason === "modifier-only") {
          return
        }
        const message =
          result.reason === "reserved"
            ? strings.shortcuts.reservedWarning
            : result.reason === "altgr" || result.reason === "meta"
              ? strings.shortcuts.altGrWarning
              : strings.shortcuts.unsupportedWarning
        pushToast({
          tone: "warning",
          title: strings.shortcuts.heading,
          message,
        })
        return
      }

      const action = actionById.get(recordingId)
      const next = { ...(settings.keybinds ?? {}) }
      if (action && result.binding === action.defaultBinding && recordingId !== "new-task") {
        delete next[recordingId]
      } else {
        next[recordingId] = result.binding
      }
      setRecordingId(null)
      void persistKeybinds(next)
    }

    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  })

  const setBinding = (id: ShortcutActionId, nextBinding: string | null) => {
    const next = { ...(settings.keybinds ?? {}) }
    if (nextBinding === null) {
      delete next[id]
    } else {
      next[id] = nextBinding
    }
    void persistKeybinds(next)
  }

  const resetAll = async () => {
    try {
      await saveSettings.mutateAsync({
        ...settings,
        new_task_shortcut: "ctrl+n",
        keybinds: {},
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.shortcuts.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const renderRow = (action: ShortcutActionDef) => {
    const isRecording = recordingId === action.id
    const current = resolved[action.id]
    const conflictIds = conflicts[action.id] ?? []
    const isOverridden =
      Object.prototype.hasOwnProperty.call(overrides, action.id) ||
      current !== action.defaultBinding

    return (
      <div
        key={action.id}
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-fg">{action.label}</span>
          {conflictIds.length > 0 ? (
            <span className="text-[11px] text-warning">
              {strings.shortcuts.conflictPrefix}{" "}
              {conflictIds.map((otherId) => actionById.get(otherId)?.label ?? otherId).join(", ")}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRecordingId(isRecording ? null : action.id)}
            className={`inline-flex h-7 min-w-24 items-center justify-center rounded border px-2.5 font-mono text-[11px] font-medium transition-colors ${
              isRecording
                ? "border-accent-border bg-accent-soft text-accent"
                : current
                  ? "border-line bg-card text-fg hover:border-line-strong"
                  : "border-dashed border-line bg-input text-fg-muted hover:border-line-strong hover:text-fg"
            }`}
          >
            {isRecording ? strings.shortcuts.recordingPrompt : formatBindingLabel(current)}
          </button>

          {current ? (
            <button
              type="button"
              onClick={() => setBinding(action.id, "")}
              aria-label={`${strings.shortcuts.clearAction}: ${action.label}`}
              title={strings.shortcuts.clearAction}
              className="flex size-7 items-center justify-center rounded border border-line bg-input text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}

          {isOverridden ? (
            <button
              type="button"
              onClick={() => setBinding(action.id, null)}
              aria-label={`${strings.shortcuts.resetAction}: ${action.label}`}
              title={strings.shortcuts.resetAction}
              className="flex size-7 items-center justify-center rounded border border-line bg-input text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  const navigationActions = SHORTCUT_ACTIONS.filter((a) => a.group === "navigation")
  const cardActions = SHORTCUT_ACTIONS.filter((a) => a.group === "card")
  const projectActions = SHORTCUT_ACTIONS.filter((a) => a.group === "projects")

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg">{strings.shortcuts.heading}</h2>
          <p className="mt-1 text-xs text-fg-muted">{strings.shortcuts.hint}</p>
        </div>

        <button
          type="button"
          disabled={!hasCustomKeybinds(settings)}
          onClick={() => void resetAll()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>{strings.shortcuts.resetAll}</span>
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.shortcuts.navigationHeading}
        </h3>
        <div className="grid gap-2 md:grid-cols-2">{navigationActions.map(renderRow)}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
            {strings.shortcuts.cardActionsHeading}
          </h3>
          <span className="text-[11px] text-fg-muted">{strings.shortcuts.cardActionsHint}</span>
        </div>
        <div className="grid gap-2 md:grid-cols-2">{cardActions.map(renderRow)}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => setShowProjectJumps((prev) => !prev)}
          aria-expanded={showProjectJumps}
          className="flex w-fit items-center gap-1.5 text-xs font-semibold tracking-wide text-fg-secondary uppercase transition-colors hover:text-fg"
        >
          {showProjectJumps ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
          <span>{strings.shortcuts.projectJumpHeading}</span>
          <span className="font-normal normal-case text-fg-muted">
            (
            {showProjectJumps
              ? strings.shortcuts.hideProjectJumps
              : strings.shortcuts.showProjectJumps}
            )
          </span>
        </button>

        {showProjectJumps ? (
          <div className="grid gap-2 md:grid-cols-3">{projectActions.map(renderRow)}</div>
        ) : null}
      </div>
    </section>
  )
}
