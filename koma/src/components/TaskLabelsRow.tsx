import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Clock, EyeOff, Palette, Pencil, Pin, Trash2, Zap } from "lucide-react"
import { formatApiError } from "../api"
import type { GlobalTaxonomy } from "../bindings/GlobalTaxonomy"
import type { LabelDef } from "../bindings/LabelDef"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { isOfferedLabel, visibleProjectLabels } from "../ephemeralLabels"
import {
  applyGlobalLabelChange,
  applyProjectLabelChange,
  applyProjectLabelDelete,
  applyProjectLabelHide,
  countLabelUsage,
  resolveLabelQuickEdit,
  type LabelQuickEditCapabilities,
} from "../labelQuickEdit"
import { PROJECT_COLORS, resolveProjectColor } from "../projectColor"
import { useBuiltinTaxonomy, useSaveSettings, useSettings, useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { resolveLabelColor, tintedBadgeStyle } from "../taxonomyColors"
import { sameId } from "../taxonomyModel"
import { hasActiveQuickWin, QUICK_WIN_LABEL } from "../taskUtils"
import { useToast } from "../toast"
import { ContextMenu, type ContextMenuGroup } from "./ContextMenu"
import { QuickLabelButton } from "./QuickLabelButton"

interface LabelMenuTarget {
  label: LabelDef
  caps: LabelQuickEditCapabilities
  x: number
  y: number
}

interface RenameDialogTarget {
  label: LabelDef
  caps: LabelQuickEditCapabilities
}

interface DeleteDialogTarget {
  label: LabelDef
  usageCount: number
}

function RenameLabelDialog({
  target,
  saving,
  onCancel,
  onSave,
}: {
  target: RenameDialogTarget
  saving: boolean
  onCancel: () => void
  onSave: (nextName: string) => void
}) {
  const [name, setName] = useState(target.label.label)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [onCancel])

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError(strings.labelMenu.renameEmptyError)
      return
    }
    if (trimmed === target.label.label) {
      onCancel()
      return
    }
    onSave(trimmed)
  }

  return createPortal(
    <div
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        onCancel()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          target.caps.isGlobalTarget
            ? strings.labelMenu.renameGlobalHeading
            : strings.labelMenu.renameHeading
        }
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-line-strong bg-bg p-4 shadow-2xl"
      >
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-fg">
            {target.caps.isGlobalTarget
              ? strings.labelMenu.renameGlobalHeading
              : strings.labelMenu.renameHeading}
          </h3>
          {target.caps.isGlobalTarget ? (
            <p className="text-xs text-fg-muted">{strings.labelMenu.renameGlobalHint}</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <input
            ref={inputRef}
            type="text"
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
                submit()
              }
            }}
            placeholder={strings.labelMenu.renamePlaceholder}
            aria-label={strings.labelMenu.renamePlaceholder}
            className="h-8 w-full rounded-lg border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
          />
          {error ? <p className="text-[11px] text-danger">{error}</p> : null}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="button"
            disabled={!name.trim() || saving}
            onClick={submit}
            className="h-7 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-40"
          >
            {strings.actions.save}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function DeleteLabelDialog({
  target,
  saving,
  onCancel,
  onConfirm,
}: {
  target: DeleteDialogTarget
  saving: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [onCancel])

  return createPortal(
    <div
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        onCancel()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={strings.labelMenu.confirmDeleteHeading}
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-line-strong bg-bg p-4 shadow-2xl"
      >
        <h3 className="text-sm font-semibold text-fg">{strings.labelMenu.confirmDeleteHeading}</h3>
        <p className="text-xs leading-relaxed text-fg-secondary">
          {strings.labelMenu.confirmDeleteBody(target.label.label, target.usageCount)}
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onConfirm}
            className="h-7 rounded-lg border border-danger-border bg-danger-fill px-3 text-xs font-medium text-on-danger transition-colors hover:opacity-90 disabled:opacity-40"
          >
            {strings.labelMenu.confirmDeleteAction}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

interface TaskLabelsRowProps {
  project: ProjectSummary | undefined
  projectTasks: ReadonlyArray<TaskRecord>
  selectedLabels: ReadonlyArray<string>
  onToggle: (labelId: string) => void
  /** Called after deleting or hiding a label so unsaved drafts can drop it. */
  onLabelRemoved?: (labelId: string) => void
  size?: "sm" | "md"
}

/**
 * Shared label toggle pill row for Task Drawer and New Task Modal, including the Quick Label `[+]`
 * button and a right-click quick-edit context menu respecting built-in, global, and project tiers.
 */
export function TaskLabelsRow({
  project,
  projectTasks,
  selectedLabels,
  onToggle,
  onLabelRemoved,
  size = "md",
}: TaskLabelsRowProps) {
  const { data: settings } = useSettings()
  const { data: builtinTaxonomy } = useBuiltinTaxonomy()
  const updateProjectConfig = useUpdateProjectConfig()
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  const [menuTarget, setMenuTarget] = useState<LabelMenuTarget | null>(null)
  const [renameTarget, setRenameTarget] = useState<RenameDialogTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteDialogTarget | null>(null)

  const isQuickWin = hasActiveQuickWin([...selectedLabels])
  const extraLabels = visibleProjectLabels(project?.config, projectTasks, selectedLabels).filter(
    (label) => !sameId(label.id, QUICK_WIN_LABEL) && isOfferedLabel(label.id, selectedLabels),
  )

  const saveProjectConfig = async (
    targetProject: ProjectSummary,
    nextConfig: ProjectConfig,
    toast?: {
      title: string
      message: string
      undoConfig?: ProjectConfig
    },
  ): Promise<boolean> => {
    try {
      await updateProjectConfig.mutateAsync({
        projectUid: targetProject.uid,
        config: nextConfig,
      })
      if (toast) {
        pushToast({
          tone: "info",
          title: toast.title,
          message: toast.message,
          action: toast.undoConfig
            ? {
                label: strings.actions.undo,
                onClick: () => void saveProjectConfig(targetProject, toast.undoConfig!),
              }
            : undefined,
        })
      }
      return true
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.labelMenu.saveFailedTitle,
        message: formatApiError(error),
      })
      return false
    }
  }

  const saveGlobalTaxonomy = async (
    nextGlobal: GlobalTaxonomy,
    toast?: {
      title: string
      message: string
      undoGlobal?: GlobalTaxonomy
    },
  ): Promise<boolean> => {
    if (!settings) {
      return false
    }
    try {
      await saveSettings.mutateAsync({ ...settings, global_taxonomy: nextGlobal })
      if (toast) {
        pushToast({
          tone: "info",
          title: toast.title,
          message: toast.message,
          action: toast.undoGlobal
            ? {
                label: strings.actions.undo,
                onClick: () => void saveGlobalTaxonomy(toast.undoGlobal!),
              }
            : undefined,
        })
      }
      return true
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.labelMenu.saveFailedTitle,
        message: formatApiError(error),
      })
      return false
    }
  }

  const applyLabelPatch = (
    label: LabelDef,
    caps: LabelQuickEditCapabilities,
    change: Partial<LabelDef>,
    toastTitle?: string,
  ) => {
    if (!project) {
      return
    }
    if (caps.isGlobalTarget) {
      if (!settings) {
        return
      }
      const previousGlobal = settings.global_taxonomy
      const nextGlobal = applyGlobalLabelChange(previousGlobal, label.id, change)
      void saveGlobalTaxonomy(
        nextGlobal,
        toastTitle
          ? { title: toastTitle, message: label.label, undoGlobal: previousGlobal }
          : undefined,
      )
      return
    }
    const previousConfig = project.config
    const nextConfig = applyProjectLabelChange(project, label.id, change)
    void saveProjectConfig(
      project,
      nextConfig,
      toastTitle
        ? { title: toastTitle, message: label.label, undoConfig: previousConfig }
        : undefined,
    )
  }

  const executeDelete = async (label: LabelDef) => {
    if (!project) {
      return false
    }
    const previousConfig = project.config
    const nextConfig = applyProjectLabelDelete(project, label.id)
    const ok = await saveProjectConfig(project, nextConfig, {
      title: strings.settings.itemDeletedTitle,
      message: label.label,
      undoConfig: previousConfig,
    })
    if (ok) {
      onLabelRemoved?.(label.id)
    }
    return ok
  }

  const executeHide = async (label: LabelDef) => {
    if (!project) {
      return false
    }
    const previousConfig = project.config
    const nextConfig = applyProjectLabelHide(project, label.id)
    const ok = await saveProjectConfig(project, nextConfig, {
      title: strings.settings.itemHiddenTitle,
      message: label.label,
      undoConfig: previousConfig,
    })
    if (ok) {
      onLabelRemoved?.(label.id)
    }
    return ok
  }

  const buildMenuGroups = (target: LabelMenuTarget): ContextMenuGroup[] => {
    const { label, caps } = target
    const groups: ContextMenuGroup[] = []

    const editItems = []
    if (caps.canEditColor) {
      editItems.push({
        id: "color",
        label: caps.isGlobalTarget ? strings.labelMenu.colorGlobal : strings.labelMenu.color,
        icon: <Palette className="size-3.5" aria-hidden="true" />,
        submenu: [
          {
            id: "color-default",
            label: strings.labelMenu.defaultColor,
            icon: (
              <span
                aria-hidden="true"
                className="size-3 rounded-full border border-line-strong bg-surface"
              />
            ),
            isCurrent: !label.color,
            disabled: !label.color,
            onSelect: () => applyLabelPatch(label, caps, { color: undefined }),
          },
          ...PROJECT_COLORS.map((hue) => {
            const isCurrent = label.color?.toLowerCase() === hue
            return {
              id: `color-${hue}`,
              label: strings.projectIdentity.colors[hue],
              icon: (
                <span
                  aria-hidden="true"
                  className="size-3 rounded-full"
                  style={{ backgroundColor: resolveProjectColor(hue) ?? undefined }}
                />
              ),
              isCurrent,
              disabled: isCurrent,
              onSelect: () => applyLabelPatch(label, caps, { color: hue }),
            }
          }),
        ],
      })
    }

    if (caps.canToggleEphemeral) {
      const nextEphemeral = !label.ephemeral
      editItems.push({
        id: "toggle-ephemeral",
        label: nextEphemeral
          ? caps.isGlobalTarget
            ? strings.labelMenu.makeEphemeralGlobal
            : strings.labelMenu.makeEphemeral
          : caps.isGlobalTarget
            ? strings.labelMenu.makePermanentGlobal
            : strings.labelMenu.makePermanent,
        icon: nextEphemeral ? (
          <Clock className="size-3.5" aria-hidden="true" />
        ) : (
          <Pin className="size-3.5" aria-hidden="true" />
        ),
        onSelect: () =>
          applyLabelPatch(
            label,
            caps,
            { ephemeral: nextEphemeral },
            nextEphemeral
              ? strings.labelMenu.madeEphemeralTitle
              : strings.labelMenu.madePermanentTitle,
          ),
      })
    }

    if (caps.canRename) {
      editItems.push({
        id: "rename",
        label: caps.isGlobalTarget ? strings.labelMenu.renameGlobal : strings.labelMenu.rename,
        icon: <Pencil className="size-3.5" aria-hidden="true" />,
        onSelect: () => setRenameTarget({ label, caps }),
      })
    }

    if (editItems.length > 0) {
      groups.push({ id: "edit", items: editItems })
    }

    const removeItems = []
    if (caps.canDelete) {
      removeItems.push({
        id: "delete",
        label: strings.labelMenu.delete,
        icon: <Trash2 className="size-3.5" aria-hidden="true" />,
        danger: true,
        onSelect: () => {
          const usageCount = countLabelUsage(label.id, projectTasks)
          if (usageCount > 0) {
            setDeleteTarget({ label, usageCount })
          } else {
            void executeDelete(label)
          }
        },
      })
    }
    if (caps.canHide) {
      removeItems.push({
        id: "hide",
        label: strings.labelMenu.hideInProject,
        icon: <EyeOff className="size-3.5" aria-hidden="true" />,
        onSelect: () => void executeHide(label),
      })
    }
    if (removeItems.length > 0) {
      groups.push({ id: "remove", items: removeItems })
    }

    return groups
  }

  const quickWinSizeClass =
    size === "sm"
      ? "inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors"
      : "inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors"
  const pillSizeClass =
    size === "sm"
      ? "h-6 rounded border px-2 text-[11px] font-medium transition-colors"
      : "h-7 rounded-md border px-2.5 text-xs font-medium transition-colors"

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={isQuickWin}
          onClick={() => onToggle(QUICK_WIN_LABEL)}
          className={`${quickWinSizeClass} ${
            isQuickWin
              ? "border-accent-border bg-accent-soft text-accent"
              : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
          }`}
        >
          <Zap className="size-3" aria-hidden="true" />
          <span>{strings.task.quickWin}</span>
        </button>

        {extraLabels.map((label) => {
          const active = selectedLabels.some((existing) => sameId(existing, label.id))
          const cssColor = active ? resolveLabelColor(label.id, project?.config, label.color) : null
          return (
            <button
              key={label.id}
              type="button"
              aria-pressed={active}
              onClick={() => onToggle(label.id)}
              onContextMenu={(event) => {
                if (!project) {
                  return
                }
                const caps = resolveLabelQuickEdit(
                  label,
                  project,
                  settings?.global_taxonomy,
                  builtinTaxonomy,
                )
                if (!caps) {
                  return
                }
                event.preventDefault()
                event.stopPropagation()
                setMenuTarget({ label, caps, x: event.clientX, y: event.clientY })
              }}
              style={tintedBadgeStyle(cssColor)}
              className={`${pillSizeClass} ${
                active
                  ? cssColor
                    ? "koma-tinted-badge"
                    : "border-line-strong bg-active text-fg"
                  : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
              }`}
            >
              {label.label}
            </button>
          )
        })}

        <QuickLabelButton
          project={project}
          size={size}
          onCreated={(id) => {
            if (!selectedLabels.some((existing) => sameId(existing, id))) {
              onToggle(id)
            }
          }}
        />
      </div>

      {menuTarget ? (
        <ContextMenu
          x={menuTarget.x}
          y={menuTarget.y}
          groups={buildMenuGroups(menuTarget)}
          onClose={() => setMenuTarget(null)}
        />
      ) : null}

      {renameTarget ? (
        <RenameLabelDialog
          target={renameTarget}
          saving={updateProjectConfig.isPending || saveSettings.isPending}
          onCancel={() => setRenameTarget(null)}
          onSave={(nextName) => {
            applyLabelPatch(renameTarget.label, renameTarget.caps, { label: nextName })
            setRenameTarget(null)
          }}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteLabelDialog
          target={deleteTarget}
          saving={updateProjectConfig.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            const target = deleteTarget
            setDeleteTarget(null)
            void executeDelete(target.label)
          }}
        />
      ) : null}
    </>
  )
}
