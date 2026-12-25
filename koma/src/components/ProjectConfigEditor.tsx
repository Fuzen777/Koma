import { useEffect, useRef } from "react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import type { Template } from "../bindings/Template"
import { useBuiltinTaxonomy, useSettings, useTasks, useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import {
  followingEdits,
  followingRows,
  legacyEdits,
  legacyRows,
  sameId,
  EMPTY_TAXONOMY,
} from "../taxonomyModel"
import { useToast } from "../toast"
import { CommitTextInput } from "./CommitTextInput"
import { InheritanceReview } from "./InheritanceReview"
import { ProjectIdentityEditor } from "./ProjectIdentityEditor"
import { ChangelogSettings } from "./ChangelogSettings"
import { GithubSettings } from "./GithubSettings"
import { AgentNotesEditor } from "./AgentNotesEditor"
import { AgentsMdRow } from "./AgentsMdRow"
import { NewTaskDefaultsFields } from "./NewTaskDefaultsFields"
import { newTaskDefaults } from "../newTaskDefaults"
import { SubprojectsEditor } from "./SubprojectsEditor"
import { TaxonomyEditor, type TaxonomyEditorActions } from "./TaxonomyEditor"

/**
 * Edits one project's name, prefix, default template, statuses, types and labels. Every change
 * saves at once; text fields save when they lose focus or on Enter.
 */
export function ProjectConfigEditor({
  project,
  globalTemplates,
  onSetSubprojectArchived,
  onDeleteSubproject,
}: {
  project: ProjectSummary
  globalTemplates: ReadonlyArray<Template>
  onSetSubprojectArchived: (subproject: SubprojectDef, archived: boolean) => void
  onDeleteSubproject: (subproject: SubprojectDef) => void
}) {
  const config = project.config

  const updateConfig = useUpdateProjectConfig()
  const { data: settings } = useSettings()
  const { data: builtinData } = useBuiltinTaxonomy()
  const globalTaxonomy = settings?.global_taxonomy ?? EMPTY_TAXONOMY
  const builtin = builtinData ?? globalTaxonomy
  const { data: tasks = [] } = useTasks({ project_uid: project.uid, include_archived: true })
  const { pushToast } = useToast()

  const mergedTemplates = [...globalTemplates, ...config.templates]
  // What an unset New Task Status / Type gives this project: the global setting or Koma's default.
  const inheritedNewTask = newTaskDefaults(config, null, settings)

  // Edits made in quick succession build on the latest one, not on a config still being saved.
  const latestRef = useRef(config)
  useEffect(() => {
    latestRef.current = config
  }, [config])

  const saveConfig = async (next: ProjectConfig, undo?: { title: string; message: string }) => {
    const previous = latestRef.current
    latestRef.current = next
    try {
      await updateConfig.mutateAsync({
        projectUid: project.uid,
        config: { ...next, statuses: next.statuses.map((s, order) => ({ ...s, order })) },
      })
      if (undo) {
        pushToast({
          tone: "info",
          title: undo.title,
          message: undo.message,
          action: { label: strings.actions.undo, onClick: () => void saveConfig(previous) },
        })
      }
    } catch (error) {
      latestRef.current = previous
      pushToast({
        tone: "error",
        title: strings.settings.projectConfigSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const patch = (changes: Partial<ProjectConfig>) =>
    void saveConfig({ ...latestRef.current, ...changes })

  const usage = {
    status: (id: string) => tasks.filter((t) => sameId(t.task.status, id)).length,
    type: (id: string) => tasks.filter((t) => sameId(t.task.type, id)).length,
    label: (id: string) => tasks.filter((t) => t.task.labels.some((l) => sameId(l, id))).length,
  }

  const following = Boolean(config.overrides) && project.inheritance === "in_sync"
  const taxonomy = following
    ? followingRows(config, globalTaxonomy, builtin)
    : { rows: legacyRows(config, builtin), hidden: { status: [], type: [], label: [] } }

  const deletedToast = (label: string) => ({ title: strings.settings.itemDeletedTitle, message: label })
  const latest = () => latestRef.current
  const save = (next: ProjectConfig | null, undo?: { title: string; message: string }) => {
    if (next) {
      void saveConfig(next, undo)
    } else {
      pushToast({ tone: "error", title: strings.taxonomy.duplicateTitle })
    }
  }

  const taxonomyActions: TaxonomyEditorActions = {
    usage: (kind, id) => usage[kind](id),
    onRename: (kind, id, label) =>
      save((following ? followingEdits : legacyEdits).update(latest(), kind, id, { label })),
    onChangeGroup: (id, group) =>
      save((following ? followingEdits : legacyEdits).update(latest(), "status", id, { group })),
    onChangeColor: (kind, id, color) =>
      save((following ? followingEdits : legacyEdits).update(latest(), kind, id, { color })),
    onPromoteEphemeral: (id) =>
      save((following ? followingEdits : legacyEdits).update(latest(), "label", id, { ephemeral: false })),
    onToggleBoard: (id, visible) =>
      save(
        following
          ? followingEdits.setBoard(latest(), id, visible)
          : legacyEdits.update(latest(), "status", id, { visible_on_board: visible }),
      ),
    onDelete: (kind, row) =>
      save(
        (following ? followingEdits : legacyEdits).remove(latest(), kind, row.id),
        deletedToast(row.label),
      ),
    onHide: (kind, row) =>
      save(followingEdits.setHidden(latest(), kind, row.id, true), {
        title: strings.settings.itemHiddenTitle,
        message: row.label,
      }),
    onShow: (kind, id) => save(followingEdits.setHidden(latest(), kind, id, false)),
    onReorder: (kind, activeId, overId) => {
      const next = (following ? followingEdits : legacyEdits).move(latest(), kind, activeId, overId)
      if (next) {
        void saveConfig(next)
      }
    },
    onAdd: (kind, label, group) =>
      save(
        following
          ? followingEdits.add(latest(), globalTaxonomy, kind, label, group)
          : legacyEdits.add(latest(), kind, label, group),
      ),
  }


  return (
    <div className="flex flex-col gap-5">
      <ProjectIdentityEditor
        projectUid={project.uid}
        projectPath={project.path}
        config={config}
        onChange={patch}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectNameLabel}
          </span>
          <CommitTextInput
            value={config.name}
            allowEmpty={false}
            onCommit={(name) => patch({ name })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectPrefixLabel}
          </span>
          <CommitTextInput
            value={config.prefix}
            allowEmpty={false}
            onCommit={(prefix) => patch({ prefix })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
          />
          <span className="text-[11px] text-fg-muted">{strings.settings.prefixHint}</span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.defaultTemplateLabel}
          </span>
          <select
            value={config.default_template ?? ""}
            onChange={(event) => patch({ default_template: event.target.value || null })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          >
            <option value="">{strings.settings.defaultTemplateUsesGlobal}</option>
            {mergedTemplates.map((tmpl) => (
              <option key={tmpl.id} value={tmpl.id}>
                {tmpl.name}
              </option>
            ))}
          </select>
        </label>

        <div className="sm:col-span-2">
          <NewTaskDefaultsFields
            statuses={config.statuses}
            types={config.types}
            value={{ status: config.new_task_status ?? null, type: config.new_task_type ?? null }}
            inherited={{
              status: inheritedNewTask.status?.label ?? "",
              type: inheritedNewTask.type?.label ?? "",
            }}
            onChange={(next) =>
              patch({
                ...("status" in next ? { new_task_status: next.status ?? undefined } : {}),
                ...("type" in next ? { new_task_type: next.type ?? undefined } : {}),
              })
            }
          />
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.followUpTemplateLabel}
          </span>
          <select
            value={config.follow_up_template ?? ""}
            onChange={(event) => patch({ follow_up_template: event.target.value || undefined })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          >
            <option value="">{strings.settings.followUpUsesGlobal}</option>
            {mergedTemplates.map((tmpl) => (
              <option key={tmpl.id} value={tmpl.id}>
                {tmpl.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {project.inheritance === "in_sync" ? null : <InheritanceReview project={project} />}

      {project.inheritance === "needs_review" ? null : (
        <TaxonomyEditor rows={taxonomy.rows} hidden={taxonomy.hidden} actions={taxonomyActions} />
      )}

      <GithubSettings project={project} onSave={(github) => patch({ github })} />

      <ChangelogSettings
        project={project}
        onSave={(changelogPatch) => patch(changelogPatch)}
      />

      <div className="flex flex-col gap-2">
        <AgentNotesEditor
          value={config.agent_notes ?? ""}
          onSave={(notes) => patch({ agent_notes: notes || undefined })}
        />
        <label className="flex cursor-pointer items-start gap-2 text-xs text-fg">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={Boolean(config.skip_global_agent_notes)}
            onChange={(event) => patch({ skip_global_agent_notes: event.target.checked })}
          />
          <span className="flex flex-col">
            <span className="font-medium">{strings.agentNotes.skipGlobalLabel}</span>
            <span className="text-[11px] text-fg-muted">{strings.agentNotes.skipGlobalHint}</span>
          </span>
        </label>
        {/* The project's AGENTS.md state: a notes change shows here as out of date, ready to write. */}
        <ul>
          <AgentsMdRow project={project} />
        </ul>
      </div>

      <SubprojectsEditor
        projectUid={project.uid}
        projectPath={project.path}
        config={config}
        onSave={(subprojects) => patch({ subprojects })}
        onSetSubprojectArchived={onSetSubprojectArchived}
        onDeleteSubproject={onDeleteSubproject}
      />
    </div>
  )
}
