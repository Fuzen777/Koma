import { useState, type ReactNode } from "react"
import { FolderOpen, FolderPlus, FolderSearch } from "lucide-react"
import { formatApiError, pickDirectory } from "../api"
import { useProjectSources } from "../projectSources"
import { useInitProject } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { projectNotificationTarget } from "../notificationTargets"

const secondaryButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

/**
 * Ways to add or reconnect projects: watch a parent folder, add a project folder, or launch
 * Smart Relink. Used by the Projects page and the setup wizard.
 */
export function ProjectSourceActions({
  leading,
  showWatchedFolder = true,
  onOpenSmartRelink,
}: {
  /** Extra buttons placed first in the row (e.g. Rescan). */
  leading?: ReactNode
  showWatchedFolder?: boolean
  onOpenSmartRelink?: () => void
}) {
  const { addWatchedFolder } = useProjectSources()
  const initProject = useInitProject()
  const { pushToast } = useToast()
  const [initOpen, setInitOpen] = useState(false)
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
      })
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
          <button
            type="button"
            onClick={() => void addWatchedFolder()}
            className={secondaryButtonClass}
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{strings.settings.addWatchedFolder}</span>
          </button>
        ) : null}
        <button
          type="button"
          aria-expanded={initOpen}
          onClick={() => setInitOpen((prev) => !prev)}
          className={secondaryButtonClass}
        >
          <FolderPlus className="size-3.5" aria-hidden="true" />
          <span>{strings.settings.addProjectFolder}</span>
        </button>
        {onOpenSmartRelink ? (
          <button type="button" onClick={onOpenSmartRelink} className={secondaryButtonClass}>
            <FolderSearch className="size-3.5" aria-hidden="true" />
            <span>{strings.projectsPage.smartRelink}</span>
          </button>
        ) : null}
      </div>

      {initOpen ? (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-52 flex-1 flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.folderPathLabel}
              </span>
              <input
                type="text"
                value={initPath}
                onChange={(event) => setInitPath(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleChooseInitFolder()}
              className={secondaryButtonClass}
            >
              {strings.settings.chooseFolder}
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectNameLabel}
              </span>
              <input
                type="text"
                value={initName}
                onChange={(event) => setInitName(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectPrefixLabel}
              </span>
              <input
                type="text"
                value={initPrefix}
                onChange={(event) => setInitPrefix(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setInitOpen(false)}
              className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary hover:bg-input hover:text-fg"
            >
              {strings.actions.cancel}
            </button>
            <button
              type="button"
              disabled={
                !initPath.trim() || !initName.trim() || !initPrefix.trim() || initProject.isPending
              }
              onClick={() => void handleInitSubmit()}
              className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent hover:bg-accent-fill-hover disabled:opacity-40"
            >
              {strings.settings.initSubmit}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  )
}
