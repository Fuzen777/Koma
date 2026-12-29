import { useEffect, useRef } from "react"
import {
  formatApiError,
  getBundledSkillStatus,
  previewAllAgentsMd,
  updateAllAgentsMd,
  updateOutdatedSkills,
} from "./api"
import { agentsMdErrors, countOutdatedAgentsMd } from "./agentsMdStatus"
import { useAppMeta, useIsDevBuild, usePatchSettings, useSettings } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"
import { settingsNotificationTarget } from "./notificationTargets"

/**
 * Once per start, in the background: records the running version, checks every project's
 * AGENTS.md, and (after a Koma update with Refresh Installed Skills on) refreshes outdated
 * installed bundled skill copies without auto-installing missing skills or targets.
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
  const { data: devBuild } = useIsDevBuild()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const checkedRef = useRef(false)
  const onReviewRef = useRef(onReview)
  useEffect(() => {
    onReviewRef.current = onReview
  })

  useEffect(() => {
    if (!projectsLoaded || !settings || !meta || devBuild === undefined || checkedRef.current) {
      return
    }
    checkedRef.current = true
    const previousVersion = settings.last_run_version
    if (previousVersion !== meta.version) {
      patchSettings.mutate({ last_run_version: meta.version })
    }
    // Koma Dev never changes agent files or skills.
    if (devBuild) {
      return
    }
    const justUpdated = previousVersion !== "" && previousVersion !== meta.version

    if (justUpdated && settings.auto_refresh_skills) {
      const refreshSkills = async () => {
        const before = await getBundledSkillStatus()
        const outdatedBefore = before.targets.reduce((sum, t) => sum + t.outdated_count, 0)
        if (outdatedBefore === 0) {
          return
        }
        const after = await updateOutdatedSkills()
        const errors = after.targets.flatMap((t) =>
          t.skills
            .filter((entry) => entry.error)
            .map((entry) => `${t.label} (${entry.skill_id}): ${entry.error}`),
        )
        if (errors.length > 0) {
          pushToast({
            tone: "error",
            title: strings.skills.installFailedTitle,
            message: errors.join("\n"),
          })
        }
        const outdatedAfter = after.targets.reduce((sum, t) => sum + t.outdated_count, 0)
        if (outdatedBefore > outdatedAfter) {
          pushToast({
            tone: "success",
            title: strings.skills.autoRefreshedTitle,
            message: `${outdatedBefore - outdatedAfter} ${strings.skills.autoRefreshedBody} ${meta.version}.`,
            durationMs: 10000,
            target: settingsNotificationTarget(strings.agentsMd.review, "setup"),
            action: { label: strings.agentsMd.review, onClick: () => onReviewRef.current() },
          })
        }
      }
      void refreshSkills().catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.skills.installFailedTitle,
          message: formatApiError(error),
        }),
      )
    }

    if (projectCount === 0) {
      return
    }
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
          target: settingsNotificationTarget(strings.agentsMd.review, "setup"),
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
          target: settingsNotificationTarget(strings.agentsMd.review, "setup"),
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
  }, [projectsLoaded, projectCount, settings, meta, devBuild, patchSettings, pushToast])
}
