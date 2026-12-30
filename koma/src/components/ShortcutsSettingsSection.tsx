import { useEffect, useState } from "react"
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react"
import { Button, ShortcutField } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import { useSaveSettings } from "../queries"
import {
  SHORTCUT_ACTIONS,
  findShortcutConflicts,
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
  const [showProjectJumps, setShowProjectJumps] = useState(false)

  const resolved = resolveKeybinds(settings)
  const conflicts = findShortcutConflicts(resolved)

  const actionById = new Map(SHORTCUT_ACTIONS.map((action) => [action.id, action]))

  // Leaving the page while a field listens must not leave the app shortcuts off.
  useEffect(() => () => setShortcutRecording(false), [])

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
    const current = resolved[action.id]
    const conflictIds = conflicts[action.id] ?? []

    return (
      <div
        key={action.id}
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-fg">{action.label}</span>
          {conflictIds.length > 0 ? (
            <span className="text-xs text-warning">
              {strings.shortcuts.conflictPrefix}{" "}
              {conflictIds.map((otherId) => actionById.get(otherId)?.label ?? otherId).join(", ")}
            </span>
          ) : null}
        </div>

        <div className="shrink-0">
          <ShortcutField
            mode="in-app"
            size="sm"
            label={action.label}
            value={current || null}
            defaultValue={action.defaultBinding || null}
            placeholder={strings.shortcuts.unbound}
            onRecordingChange={setShortcutRecording}
            onChange={(next) =>
              setBinding(
                action.id,
                next === action.defaultBinding && action.id !== "new-task" ? null : (next ?? ""),
              )
            }
          />
        </div>
      </div>
    )
  }

  const navigationActions = SHORTCUT_ACTIONS.filter((a) => a.group === "navigation")
  const cardActions = SHORTCUT_ACTIONS.filter((a) => a.group === "card")
  const projectActions = SHORTCUT_ACTIONS.filter((a) => a.group === "projects")

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{strings.shortcuts.heading}</h2>
          <p className="mt-1 text-xs text-fg-muted">{strings.shortcuts.hint}</p>
        </div>

        <Button
          disabled={!hasCustomKeybinds(settings)}
          onClick={() => void resetAll()}
          className="shrink-0"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>{strings.shortcuts.resetAll}</span>
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-fg-secondary">
          {strings.shortcuts.navigationHeading}
        </h3>
        <div className="grid gap-2 md:grid-cols-2">{navigationActions.map(renderRow)}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-fg-secondary">
            {strings.shortcuts.cardActionsHeading}
          </h3>
          <span className="text-xs text-fg-muted">{strings.shortcuts.cardActionsHint}</span>
        </div>
        <div className="grid gap-2 md:grid-cols-2">{cardActions.map(renderRow)}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => setShowProjectJumps((prev) => !prev)}
          aria-expanded={showProjectJumps}
          className="flex w-fit items-center gap-1.5 text-xs font-semibold text-fg-secondary transition-colors hover:text-fg"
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
