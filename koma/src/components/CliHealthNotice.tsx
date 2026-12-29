import { useEffect, useRef } from "react"
import { hasCliMismatch, takeOutdatedSessionsNotice } from "../cliHealth"
import { settingsNotificationTarget } from "../notificationTargets"
import { useCliHealth } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { useCliRepair } from "../useCliRepair"

/**
 * Once per start: warns when the command line has another version than the app, and after an
 * update says how many agents' sessions still run the old one. Draws nothing itself.
 */
export function CliHealthNotice() {
  const { data: health } = useCliHealth()
  const { pushToast } = useToast()
  const { label, repair } = useCliRepair()
  const repairRef = useRef(repair)
  useEffect(() => {
    repairRef.current = repair
  })
  const checkedRef = useRef(false)

  useEffect(() => {
    if (!health || checkedRef.current) {
      return
    }
    checkedRef.current = true
    const target = settingsNotificationTarget(strings.cliHealth.settingsTarget, "setup")
    if (hasCliMismatch(health)) {
      pushToast({
        tone: "warning",
        title: strings.cliHealth.mismatchTitle,
        message: strings.cliHealth.mismatchBody(health.cli_version ?? "", health.app_version),
        durationMs: 15000,
        target,
        action: { label, onClick: () => repairRef.current() },
      })
    }
    if (takeOutdatedSessionsNotice(health, localStorage)) {
      pushToast({
        tone: "info",
        title: strings.cliHealth.sessionsTitle,
        message: strings.cliHealth.sessionsBody(health.outdated_sessions),
        durationMs: 15000,
        target,
      })
    }
  }, [health, label, pushToast])

  return null
}
