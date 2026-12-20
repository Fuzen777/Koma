import { useEffect, useState } from "react"
import { ArrowLeft } from "lucide-react"
import { formatApiError } from "../api"
import type { CustomBoardColumn } from "../bindings/CustomBoardColumn"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import type { ProjectSettingsSection } from "../navigation"
import { customLayoutOptions } from "../boardMath"
import { withBoardViewPrefs } from "../boardViewPrefs"
import { CustomLayoutEditor } from "../components/CustomLayoutEditor"
import { ProjectConfigEditor } from "../components/ProjectConfigEditor"
import { ProjectIcon } from "../components/ProjectIcon"
import { usePatchSettings, useRemoveProject, useSettings } from "../queries"
import { strings } from "../strings"
import { SUBPROJECTS_SECTION_ID } from "../subprojects"
import { useToast } from "../toast"

interface ProjectSettingsViewProps {
  project: ProjectSummary | null
  /** Section to scroll to when the page opens. */
  section?: ProjectSettingsSection
  onBack: () => void
  onSetSubprojectArchived: (
    project: ProjectSummary,
    subproject: SubprojectDef,
    archived: boolean,
  ) => void
  onDeleteSubproject: (project: ProjectSummary, subproject: SubprojectDef) => void
}

const SECTION_IDS: Record<ProjectSettingsSection, string> = {
  subprojects: SUBPROJECTS_SECTION_ID,
}

/** One project's configuration page, reached from the Projects page. */
export function ProjectSettingsView({
  project,
  section,
  onBack,
  onSetSubprojectArchived,
  onDeleteSubproject,
}: ProjectSettingsViewProps) {
  const { data: settings } = useSettings()
  const removeProject = useRemoveProject()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const [confirmingUnregister, setConfirmingUnregister] = useState(false)
  const projectUid = project?.uid

  useEffect(() => {
    if (section && projectUid) {
      document.getElementById(SECTION_IDS[section])?.scrollIntoView({ block: "start" })
    }
  }, [section, projectUid])

  const backLink = (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex h-7 w-fit items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      <span>{strings.projectsPage.backToProjects}</span>
    </button>
  )

  if (!project) {
    return (
      <div className="flex h-full flex-col gap-4 p-6">
        {backLink}
        <p className="text-sm text-fg-secondary">{strings.projectsPage.projectNotFound}</p>
      </div>
    )
  }

  const ownLayout = settings?.board_views?.[project.uid]?.custom_layout ?? null
  const layoutOptions = customLayoutOptions([project.config])

  /** `null` drops the project's own layout so it follows the global one again. */
  const saveOwnLayout = (layout: CustomBoardColumn[] | null) =>
    patchSettings.mutate(
      { board_views: withBoardViewPrefs(settings, project.uid, { custom_layout: layout }) },
      {
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.customLayout.saveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )

  const handleUnregister = async () => {
    if (!confirmingUnregister) {
      setConfirmingUnregister(true)
      return
    }
    try {
      await removeProject.mutateAsync(project.uid)
      pushToast({ tone: "info", title: strings.settings.unregisteredToastTitle, message: project.name })
      onBack()
    } catch (error) {
      setConfirmingUnregister(false)
      pushToast({
        tone: "error",
        title: strings.projectsPage.title,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-col gap-2">
        {backLink}
        <div className="flex items-center gap-2.5">
          <ProjectIcon config={project.config} className="size-5" />
          <h1 className="truncate text-xl font-semibold text-fg">{project.name}</h1>
          <span className="rounded bg-input px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
            {project.prefix}
          </span>
        </div>
        <p className="text-sm text-fg-secondary">{strings.projectsPage.settingsSubtitle}</p>
      </div>

      <section className="rounded-xl border border-line bg-card p-5">
        <ProjectConfigEditor
          key={project.uid}
          project={project}
          globalTemplates={settings?.global_templates ?? []}
          onSetSubprojectArchived={(sub, archived) =>
            onSetSubprojectArchived(project, sub, archived)
          }
          onDeleteSubproject={(sub) => onDeleteSubproject(project, sub)}
        />
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
        <h2 className="text-sm font-semibold text-fg">{strings.customLayout.heading}</h2>
        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
          <input
            type="checkbox"
            checked={ownLayout !== null}
            onChange={(event) =>
              saveOwnLayout(event.target.checked ? [...(settings?.board_custom_layout ?? [])] : null)
            }
            className="mt-0.5"
          />
          <span className="flex flex-col gap-0.5">
            <span className="font-medium text-fg">{strings.customLayout.projectToggle}</span>
            <span className="text-fg-muted">{strings.customLayout.projectHint}</span>
          </span>
        </label>
        {ownLayout !== null ? (
          <CustomLayoutEditor
            layout={ownLayout}
            statuses={layoutOptions.statuses}
            types={layoutOptions.types}
            onChange={saveOwnLayout}
          />
        ) : null}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold text-fg">{strings.projectsPage.folderHeading}</h2>
          <p className="mt-1 font-mono text-xs text-fg-secondary">{project.path}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-xs text-fg-muted">{strings.settings.unregisterNote}</p>
          <button
            type="button"
            onClick={() => void handleUnregister()}
            onBlur={() => setConfirmingUnregister(false)}
            disabled={removeProject.isPending}
            className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors ${
              confirmingUnregister
                ? "border-danger-border bg-danger-fill text-on-danger"
                : "border-line bg-input text-fg-secondary hover:border-danger-border hover:text-danger"
            }`}
          >
            {confirmingUnregister
              ? strings.settings.confirmUnregister
              : strings.settings.unregisterProject}
          </button>
        </div>
      </section>
    </div>
  )
}
