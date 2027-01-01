import { useState, type ReactNode } from "react"
import { FolderOpen, FolderPlus, FolderSearch } from "lucide-react"
import { Button, Input, Select } from "@fuzen/ui/react"
import { formatApiError, pickDirectory } from "../api"
import { useProjectSources } from "../projectSources"
import { templateContents } from "../projectTemplates"
import { useChecks, useInitProject, useTasks, useTemplateProjects } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { projectNotificationTarget } from "../notificationTargets"

/**
 * Ways to add or reconnect projects: watch a parent folder, add a project folder, or launch
 * Smart Relink. Used by the Projects page and the setup wizard.
 */
export function ProjectSourceActions({
  leading,
  showWatchedFolder = true,
  onOpenSmartRelink,
  fromTemplate,
}: {
  /** Extra buttons placed first in the row (e.g. Rescan). */
  leading?: ReactNode
  showWatchedFolder?: boolean
  onOpenSmartRelink?: () => void
  /** Starts with Add Project open on this project template. */
  fromTemplate?: string
}) {
  const { addWatchedFolder } = useProjectSources()
  const initProject = useInitProject()
  const { pushToast } = useToast()
  const { data: templates = [] } = useTemplateProjects()
  const [initOpen, setInitOpen] = useState(fromTemplate !== undefined)
  const [templateUid, setTemplateUid] = useState(fromTemplate ?? "")
  const template = templates.find((candidate) => candidate.uid === templateUid)
  const { data: templateTasks = [] } = useTasks(
    { project_uid: template?.uid, include_archived: true },
    Boolean(template),
  )
  const { data: templateChecks = [] } = useChecks(template?.uid ?? "", Boolean(template))
  const [initPath, setInitPath] = useState("")
  const [initName, setInitName] = useState("")
  const [initPrefix, setInitPrefix] = useState("")

  const handleChooseInitFolder = async () => {
    const selected = await pickDirectory(strings.settings.chooseFolder)
    if (!selected) {
      return
    }
    setInitPath(selected)
    if (!initName.trim()) {
      const base = selected.split(/[\\/]/).filter(Boolean).pop() ?? ""
      setInitName(base)
      if (!initPrefix.trim() && base) {
        setInitPrefix(base.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase())
      }
    }
  }

  const handleInitSubmit = async () => {
    if (!initPath.trim() || !initName.trim() || !initPrefix.trim()) {
      return
    }
    try {
      const created = await initProject.mutateAsync({
        rootPath: initPath.trim(),
        name: initName.trim(),
        prefix: initPrefix.trim(),
        templateUid: template?.uid,
      })
      setTemplateUid("")
      setInitOpen(false)
      setInitPath("")
      setInitName("")
      setInitPrefix("")
      pushToast({
        tone: "success",
        title: strings.settings.initSuccessTitle,
        message: `${created.name} (${created.prefix})`,
        target: projectNotificationTarget(created.uid, created.name),
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.initFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {leading}
        {showWatchedFolder ? (
          <Button
            onClick={() => void addWatchedFolder()}
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{strings.settings.addWatchedFolder}</span>
          </Button>
        ) : null}
        <Button
          aria-expanded={initOpen}
          onClick={() => setInitOpen((prev) => !prev)}
        >
          <FolderPlus className="size-3.5" aria-hidden="true" />
          <span>{strings.settings.addProjectFolder}</span>
        </Button>
        {onOpenSmartRelink ? (
          <Button onClick={onOpenSmartRelink}>
            <FolderSearch className="size-3.5" aria-hidden="true" />
            <span>{strings.projectsPage.smartRelink}</span>
          </Button>
        ) : null}
      </div>

      {initOpen ? (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-52 flex-1 flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.folderPathLabel}
              </span>
              <Input
                value={initPath}
                onChange={(event) => setInitPath(event.target.value)}
                className="font-mono"
              />
            </label>
            <Button
              onClick={() => void handleChooseInitFolder()}
            >
              {strings.settings.chooseFolder}
            </Button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectNameLabel}
              </span>
              <Input
                value={initName}
                onChange={(event) => setInitName(event.target.value)}

              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectPrefixLabel}
              </span>
              <Input
                value={initPrefix}
                onChange={(event) => setInitPrefix(event.target.value)}
                className="font-mono"
              />
            </label>
          </div>

          {templates.length > 0 ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.projectTemplates.startFrom}
              </span>
              <Select
                ariaLabel={strings.projectTemplates.startFrom}
                value={template?.uid ?? ""}
                options={[
                  { value: "", label: strings.projectTemplates.startBlank },
                  ...templates.map((candidate) => ({ value: candidate.uid, label: candidate.name })),
                ]}
                onChange={setTemplateUid}
              />
              {template ? (
                <p className="text-xs text-fg-muted">
                  {strings.projectTemplates.startAdds(
                    templateContents(template, templateTasks.length, templateChecks.length),
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              onClick={() => setInitOpen(false)}
              variant="boxless"
            >
              {strings.actions.cancel}
            </Button>
            <Button
              disabled={
                !initPath.trim() || !initName.trim() || !initPrefix.trim() || initProject.isPending
              }
              onClick={() => void handleInitSubmit()}
              variant="primary"
            >
              {strings.settings.initSubmit}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  )
}
