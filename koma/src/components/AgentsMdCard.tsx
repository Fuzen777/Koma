import { AlertTriangle, CheckCircle2, LoaderCircle } from "lucide-react"
import { formatApiError } from "../api"
import { countOutdatedAgentsMd } from "../agentsMdStatus"
import {
  useAgentsMdStatusAll,
  usePatchSettings,
  useProjects,
  useSettings,
  useUpdateAllAgentsMd,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { AgentNotesEditor } from "./AgentNotesEditor"
import { AgentsMdRow } from "./AgentsMdRow"

/**
 * Settings' AGENTS.md block: every project's state (checked again each time it opens, off the UI
 * thread), Update All for the out-of-date ones, and each row's details and backup.
 */
export function AgentsMdCard() {
  const { data: projects = [] } = useProjects()
  const { data: statuses } = useAgentsMdStatusAll()
  const updateAll = useUpdateAllAgentsMd()
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const outdated = statuses ? countOutdatedAgentsMd(statuses) : 0
  const visibleProjects = projects.filter((project) => !project.is_archived)

  const handleUpdateAll = async () => {
    try {
      const result = await updateAll.mutateAsync()
      const failed = result.filter((status) => status.error)
      if (failed.length > 0) {
        pushToast({
          tone: "error",
          title: strings.onboarding.writeFailedTitle,
          message: failed.map((status) => `${status.project_name}: ${status.error}`).join("\n"),
        })
      } else {
        pushToast({
          tone: "success",
          title: strings.agentsMd.updatedAllTitle,
          message: strings.agentsMd.updatedAllBody,
        })
      }
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.onboarding.writeFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-fg-secondary">{strings.agentsMd.heading}</p>
          <p className="mt-0.5 text-[11px] text-fg-muted">{strings.agentsMd.hint}</p>
        </div>
        {outdated > 0 ? (
          <button
            type="button"
            disabled={updateAll.isPending}
            onClick={() => void handleUpdateAll()}
            className="relative inline-flex h-8 items-center rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
          >
            <span className={updateAll.isPending ? "invisible" : undefined}>
              {strings.agentsMd.updateAll}
            </span>
            {updateAll.isPending ? (
              <LoaderCircle className="absolute inset-0 m-auto size-4 animate-spin" aria-hidden="true" />
            ) : null}
          </button>
        ) : null}
      </div>
      {statuses ? (
        outdated > 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              <span className="tabular-nums">{outdated}</span>{" "}
              {outdated === 1 ? strings.agentsMd.outdatedOne : strings.agentsMd.outdatedMany}
            </span>
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-success">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{strings.agentsMd.allUpToDate}</span>
          </p>
        )
      ) : null}
      {settings ? (
        <div className="border-y border-line py-3">
          <AgentNotesEditor
            value={settings.global_agent_notes ?? ""}
            heading={strings.agentNotes.globalHeading}
            hint={strings.agentNotes.globalHint}
            placeholder={strings.agentNotes.globalPlaceholder}
            rows={3}
            onSave={(notes) =>
              patchSettings.mutate(
                { global_agent_notes: notes || undefined },
                {
                  onError: (error) =>
                    pushToast({
                      tone: "error",
                      title: strings.settings.preferencesSaveFailedTitle,
                      message: formatApiError(error),
                    }),
                },
              )
            }
          />
        </div>
      ) : null}
      {settings ? (
        <label className="flex cursor-pointer items-start gap-2 text-xs text-fg">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={settings.auto_refresh_agents_md}
            onChange={(event) =>
              patchSettings.mutate({ auto_refresh_agents_md: event.target.checked })
            }
          />
          <span className="flex flex-col">
            <span className="font-medium">{strings.agentsMd.autoRefresh}</span>
            <span className="text-[11px] text-fg-secondary">{strings.agentsMd.autoRefreshHint}</span>
          </span>
        </label>
      ) : null}
      {visibleProjects.length === 0 ? (
        <p className="text-xs text-fg-muted">{strings.onboarding.noProjectsYet}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {visibleProjects.map((project) => (
            <AgentsMdRow key={project.uid} project={project} />
          ))}
        </ul>
      )}
    </div>
  )
}
