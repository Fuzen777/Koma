import { useEffect, useRef } from "react"
import { formatApiError, previewAllAgentsMd, updateAllAgentsMd } from "./api"
import { agentsMdErrors, countOutdatedAgentsMd } from "./agentsMdStatus"
import { useAppMeta, usePatchSettings, useSettings } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"

/**
 * Once per start, in the background: records the running version and checks every project's
 * AGENTS.md. Right after a Koma update with Refresh After Koma Updates on, out-of-date sections
 * are refreshed (each file backed up first) and a toast says so; otherwise a toast warns about
 * them, with Review opening Settings.
 */
export function useStartupAgentsMdCheck({
  projectsLoaded,
  projectCount,
  onReview,
}: {
  projectsLoaded: boolean
  projectCount: number
  onReview: () => void
}) {
  const { data: settings } = useSettings()
  const { data: meta } = useAppMeta()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const checkedRef = useRef(false)
  const onReviewRef = useRef(onReview)
  useEffect(() => {
    onReviewRef.current = onReview
  })

  useEffect(() => {
    if (!projectsLoaded || !settings || !meta || checkedRef.current) {
      return
    }
    checkedRef.current = true
    const previousVersion = settings.last_run_version
    if (previousVersion !== meta.version) {
      patchSettings.mutate({ last_run_version: meta.version })
    }
    if (projectCount === 0) {
      return
    }
    const justUpdated = previousVersion !== "" && previousVersion !== meta.version
    const refresh = justUpdated && settings.auto_refresh_agents_md

    const run = async () => {
      const before = await previewAllAgentsMd()
      const outdated = countOutdatedAgentsMd(before)
      const statuses = refresh && outdated > 0 ? await updateAllAgentsMd() : before
      const errors = agentsMdErrors(statuses)
      if (errors.length > 0) {
        pushToast({
          tone: "error",
          title: strings.agentsMd.checkFailedTitle,
          message: errors.join("\n"),
        })
      }
      const stillOutdated = countOutdatedAgentsMd(statuses)
      if (refresh && outdated > stillOutdated) {
        pushToast({
          tone: "success",
          title: strings.agentsMd.autoRefreshedTitle,
          message: `${outdated - stillOutdated} ${strings.agentsMd.autoRefreshedBody} ${meta.version}.`,
          durationMs: 10000,
          action: { label: strings.agentsMd.review, onClick: () => onReviewRef.current() },
        })
      } else if (stillOutdated > 0) {
        pushToast({
          tone: "warning",
          title: strings.agentsMd.outdatedToastTitle,
          message: `${stillOutdated} ${
            stillOutdated === 1 ? strings.agentsMd.outdatedOne : strings.agentsMd.outdatedMany
          }`,
          durationMs: 12000,
          action: { label: strings.agentsMd.review, onClick: () => onReviewRef.current() },
        })
      }
    }
    void run().catch((error: unknown) =>
      pushToast({
        tone: "error",
        title: strings.agentsMd.checkFailedTitle,
        message: formatApiError(error),
      }),
    )
  }, [projectsLoaded, projectCount, settings, meta, patchSettings, pushToast])
}
