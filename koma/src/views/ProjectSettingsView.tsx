import { useState } from "react"
import { ArrowLeft } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { ProjectConfigEditor } from "../components/ProjectConfigEditor"
import { useRemoveProject, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

interface ProjectSettingsViewProps {
  project: ProjectSummary | null
  onBack: () => void
}

/** One project's configuration page, reached from the Projects page. */
export function ProjectSettingsView({ project, onBack }: ProjectSettingsViewProps) {
  const { data: settings } = useSettings()
  const removeProject = useRemoveProject()
  const { pushToast } = useToast()
  const [confirmingUnregister, setConfirmingUnregister] = useState(false)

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
          <h1 className="truncate text-xl font-semibold text-fg">{project.name}</h1>
          <span className="rounded bg-input px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
            {project.prefix}
          </span>
        </div>
        <p className="text-sm text-fg-secondary">{strings.projectsPage.settingsSubtitle}</p>
      </div>

      <section className="rounded-xl border border-line bg-card p-5">
        <ProjectConfigEditor
          key={`${project.uid}:${JSON.stringify(project.config)}`}
          project={project}
          globalTemplates={settings?.global_templates ?? []}
        />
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
