import { useEffect, useRef } from "react"
import { ArrowLeft } from "lucide-react"
import { formatApiError } from "../api"
import type { GlobalTaxonomy } from "../bindings/GlobalTaxonomy"
import type { TaxonomyKind } from "../bindings/TaxonomyKind"
import { CustomBoardCard } from "../components/CustomBoardCard"
import { ProjectDefaultsCard } from "../components/ProjectDefaultsCard"
import { TaxonomyEditor, type TaxonomyEditorActions } from "../components/TaxonomyEditor"
import { useBuiltinTaxonomy, useSaveSettings, useSettings, useTasks } from "../queries"
import { strings } from "../strings"
import { EMPTY_TAXONOMY, globalEdits, globalRows, sameId } from "../taxonomyModel"
import { useToast } from "../toast"

/**
 * The global configuration every project inherits (KOMA-009), edited with the same editor as a
 * project's settings page. Each change saves at once and reaches every following project.
 */
export function GlobalSettingsView({ onBack }: { onBack: () => void }) {
  const { data: settings } = useSettings()
  const { data: builtinData } = useBuiltinTaxonomy()
  const { data: tasks = [] } = useTasks({ include_archived: true })
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  const global = settings?.global_taxonomy ?? EMPTY_TAXONOMY
  const builtin = builtinData ?? global
  const latestRef = useRef(global)
  useEffect(() => {
    latestRef.current = global
  }, [global])

  const saveGlobal = async (
    next: GlobalTaxonomy | null,
    undo?: { title: string; message: string },
  ) => {
    if (!settings) {
      return
    }
    if (!next) {
      pushToast({ tone: "error", title: strings.taxonomy.duplicateTitle })
      return
    }
    const previous = latestRef.current
    latestRef.current = next
    try {
      await saveSettings.mutateAsync({ ...settings, global_taxonomy: next })
      if (undo) {
        pushToast({
          tone: "info",
          title: undo.title,
          message: undo.message,
          action: { label: strings.actions.undo, onClick: () => void saveGlobal(previous) },
        })
      }
    } catch (error) {
      latestRef.current = previous
      pushToast({
        tone: "error",
        title: strings.globalSettings.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const usage = (kind: TaxonomyKind, id: string) =>
    tasks.filter((t) =>
      kind === "status"
        ? sameId(t.task.status, id)
        : kind === "type"
          ? sameId(t.task.type, id)
          : t.task.labels.some((label) => sameId(label, id)),
    ).length

  const latest = () => latestRef.current
  const actions: TaxonomyEditorActions = {
    usage,
    onRename: (kind, id, label) => void saveGlobal(globalEdits.update(latest(), kind, id, { label })),
    onChangeGroup: (id, group) =>
      void saveGlobal(globalEdits.update(latest(), "status", id, { group })),
    onChangeColor: (kind, id, color) =>
      void saveGlobal(globalEdits.update(latest(), kind, id, { color })),
    onPromoteEphemeral: (id) =>
      void saveGlobal(globalEdits.update(latest(), "label", id, { ephemeral: false })),
    onToggleBoard: (id, visible) =>
      void saveGlobal(globalEdits.update(latest(), "status", id, { visible_on_board: visible })),
    onDelete: (kind, row) =>
      void saveGlobal(globalEdits.remove(latest(), kind, row.id), {
        title: strings.settings.itemDeletedTitle,
        message: row.label,
      }),
    onHide: (kind, row) =>
      void saveGlobal(globalEdits.setHidden(latest(), kind, row.id, true), {
        title: strings.settings.itemHiddenTitle,
        message: row.label,
      }),
    onShow: (kind, id) => void saveGlobal(globalEdits.setHidden(latest(), kind, id, false)),
    onReorder: (kind, activeId, overId) => {
      const next = globalEdits.move(latest(), kind, activeId, overId)
      if (next) {
        void saveGlobal(next)
      }
    },
    onAdd: (kind, label, group) => void saveGlobal(globalEdits.add(latest(), kind, label, group)),
  }

  const { rows, hidden } = globalRows(global, builtin)

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-7 w-fit items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{strings.projectsPage.backToProjects}</span>
        </button>
        <h1 className="text-xl font-semibold text-fg">{strings.globalSettings.title}</h1>
        <p className="text-sm text-fg-secondary">{strings.globalSettings.subtitle}</p>
      </div>

      <section className="flex flex-col gap-5 rounded-xl border border-line bg-card p-5">
        <h2 className="text-sm font-semibold text-fg">{strings.globalSettings.taxonomyHeading}</h2>
        {settings ? <TaxonomyEditor rows={rows} hidden={hidden} actions={actions} /> : null}
      </section>

      {settings ? <ProjectDefaultsCard settings={settings} /> : null}

      {settings ? <CustomBoardCard settings={settings} /> : null}
    </div>
  )
}
