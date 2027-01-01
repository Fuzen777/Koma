import { useState, type ReactNode } from "react"
import { AnimatePresence } from "motion/react"
import { FolderPlus, Kanban, Settings2, Trash2 } from "lucide-react"
import { Badge, Button } from "@fuzen/ui/react"
import { deleteTemplateProject, formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { statusBreakdown } from "../projectTemplates"
import { useChecks, useSettings, useTasks, useTemplateProjectMutation } from "../queries"
import { strings } from "../strings"
import { syncedTemplateOf } from "../syncedTasks"
import { useToast } from "../toast"
import { Dialog } from "./Dialog"
import { ProjectIcon } from "./ProjectIcon"

const copy = strings.projectTemplates

/** What a project template holds, and what can be done with it. */
export function ProjectTemplateCard({
  template,
  onOpenBoard,
  onOpenSettings,
  onNewProject,
  onDeleted,
}: {
  template: ProjectSummary
  onOpenBoard: () => void
  onOpenSettings: () => void
  onNewProject: () => void
  onDeleted: () => void
}) {
  const { data: tasks = [] } = useTasks({ project_uid: template.uid, include_archived: true })
  const { data: checks = [] } = useChecks(template.uid)
  const { data: settings } = useSettings()
  const mutation = useTemplateProjectMutation()
  const { pushToast } = useToast()
  const [confirming, setConfirming] = useState(false)
  const { config } = template
  const synced = tasks.flatMap((record) => syncedTemplateOf(settings, record.task)?.name ?? [])

  const withDetail = (count: number, detail: string) =>
    count === 0 ? copy.none : `${count} · ${detail}`
  const rows: [string, ReactNode][] = [
    [copy.rows.tasks, withDetail(tasks.length, statusBreakdown(template, tasks))],
    [
      copy.rows.subprojects,
      config.subprojects?.map((subproject) => subproject.name).join(", ") || copy.none,
    ],
    [copy.rows.checks, checks.length || copy.none],
    [
      copy.rows.taskTemplates,
      withDetail(config.templates.length, config.templates.map((item) => item.name).join(", ")),
    ],
    [copy.rows.synced, withDetail(synced.length, synced.join(", "))],
    [copy.rows.agentNotes, config.agent_notes ? copy.yes : copy.none],
  ]

  const remove = async () => {
    try {
      await mutation.mutateAsync({ run: () => deleteTemplateProject(template.uid) })
      pushToast({ tone: "info", title: copy.deletedTitle, message: template.name })
      onDeleted()
    } catch (error) {
      setConfirming(false)
      pushToast({ tone: "error", title: copy.deleteFailedTitle, message: formatApiError(error) })
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-line bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ProjectIcon config={config} projectUid={template.uid} className="size-5" />
          <h2 className="truncate text-sm font-semibold text-fg">{template.name}</h2>
          <Badge>{copy.badge}</Badge>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" onClick={onOpenSettings}>
            <Settings2 className="size-3" aria-hidden="true" />
            <span>{copy.settings}</span>
          </Button>
          <Button size="sm" onClick={() => setConfirming(true)}>
            <Trash2 className="size-3" aria-hidden="true" />
            <span>{copy.delete}</span>
          </Button>
        </div>
      </header>

      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">
        <dl className="divide-y divide-line">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-3 py-2 text-[13px]">
              <dt className="w-32 shrink-0 text-fg-muted">{label}</dt>
              <dd className="min-w-0 break-words text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-fg-muted">{copy.contentsHint}</p>
      </div>

      <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
        <Button variant="boxless" onClick={onOpenBoard}>
          <Kanban className="size-3.5" aria-hidden="true" />
          <span>{copy.openBoard}</span>
        </Button>
        <Button variant="primary" onClick={onNewProject}>
          <FolderPlus className="size-3.5" aria-hidden="true" />
          <span>{copy.newProject}</span>
        </Button>
      </footer>

      <AnimatePresence>
        {confirming ? (
          <Dialog
            size="sm"
            title={copy.deleteDialogTitle(template.name)}
            onClose={() => setConfirming(false)}
            footer={
              <>
                <Button variant="boxless" onClick={() => setConfirming(false)}>
                  {strings.actions.cancel}
                </Button>
                <Button
                  variant="danger"
                  loading={mutation.isPending}
                  onClick={() => void remove()}
                >
                  {copy.deleteConfirm}
                </Button>
              </>
            }
          >
            <p className="text-sm text-fg-secondary">
              {tasks.length > 0 ? copy.deleteDialogBody(tasks.length) : copy.deleteDialogBodyEmpty}
            </p>
          </Dialog>
        ) : null}
      </AnimatePresence>
    </section>
  )
}
