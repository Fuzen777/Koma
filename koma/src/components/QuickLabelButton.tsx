import { useEffect, useRef, useState } from "react"
import { Plus } from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { addQuickProjectLabel } from "../ephemeralLabels"
import { useSettings, useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { EMPTY_TAXONOMY } from "../taxonomyModel"
import { useToast } from "../toast"

interface QuickLabelButtonProps {
  project: ProjectSummary | undefined
  onCreated: (labelId: string) => void
  size?: "sm" | "md"
}

/**
 * Compact `[+]` button at the end of a task's Labels row that creates a project-only label
 * (ephemeral by default) and immediately selects it on the task.
 */
export function QuickLabelButton({ project, onCreated, size = "md" }: QuickLabelButtonProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [ephemeral, setEphemeral] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const { data: settings } = useSettings()
  const updateProjectConfig = useUpdateProjectConfig()
  const { pushToast } = useToast()

  useEffect(() => {
    if (!open) {
      return
    }
    inputRef.current?.focus()
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open])

  if (!project) {
    return null
  }

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      return
    }
    const result = addQuickProjectLabel(
      project.config,
      settings?.global_taxonomy ?? EMPTY_TAXONOMY,
      trimmed,
      ephemeral,
    )
    if (!result) {
      setError(strings.quickLabel.duplicateError)
      return
    }
    try {
      await updateProjectConfig.mutateAsync({
        projectUid: project.uid,
        config: result.config,
      })
      onCreated(result.label.id)
      setName("")
      setEphemeral(true)
      setError(null)
      setOpen(false)
    } catch (err) {
      pushToast({
        tone: "error",
        title: strings.quickLabel.createFailedTitle,
        message: formatApiError(err),
      })
    }
  }

  const buttonClass =
    size === "sm"
      ? "inline-flex size-6 items-center justify-center rounded border border-dashed border-line bg-input text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
      : "inline-flex size-7 items-center justify-center rounded-md border border-dashed border-line bg-input text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-label={strings.quickLabel.buttonTitle}
        data-tooltip={strings.quickLabel.buttonTitle}
        onClick={() => {
          setOpen((prev) => !prev)
          setError(null)
        }}
        className={buttonClass}
      >
        <Plus className="size-3.5" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={strings.quickLabel.popoverHeading}
          className="fui-floating absolute top-full left-0 z-40 mt-1 flex w-64 flex-col gap-2.5 rounded-xl border border-line bg-popup p-3 shadow-float"
        >
          <span className="text-xs font-medium text-fg">{strings.quickLabel.popoverHeading}</span>

          <div className="flex flex-col gap-1">
            <Input
              ref={inputRef}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (error) {
                  setError(null)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  event.stopPropagation()
                  void submit()
                }
              }}
              placeholder={strings.quickLabel.namePlaceholder}
              aria-label={strings.quickLabel.namePlaceholder}
              size="sm" wrapperClassName="w-full"
            />
            {error ? <p className="text-xs text-danger">{error}</p> : null}
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-xs text-fg">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={ephemeral}
              onChange={(event) => setEphemeral(event.target.checked)}
            />
            <span className="flex flex-col">
              <span className="font-medium">{strings.quickLabel.ephemeralLabel}</span>
              <span className="text-xs text-fg-muted">{strings.quickLabel.ephemeralHint}</span>
            </span>
          </label>

          <div className="flex items-center justify-end gap-1.5 border-t border-line pt-2">
            <Button
              onClick={() => setOpen(false)}
              variant="ghost"
              size="sm"
            >
              {strings.actions.cancel}
            </Button>
            <Button
              disabled={!name.trim() || updateProjectConfig.isPending}
              onClick={() => void submit()}
              variant="primary"
              size="sm"
            >
              {strings.quickLabel.add}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
