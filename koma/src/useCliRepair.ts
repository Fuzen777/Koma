import { useCallback } from "react"
import { formatApiError, openExternalUrl } from "./api"
import { LATEST_RELEASE_URL } from "./cliHealth"
import { strings } from "./strings"
import { useToast } from "./toast"
import { useKomaUpdater } from "./UpdaterContext"

/**
 * Puts the command line back on the app's version: an installed copy runs the latest setup program
 * again, and any other copy opens the page to download it from.
 */
export function useCliRepair(): { label: string; repair: () => void } {
  const { controller, safeRepairInstall } = useKomaUpdater()
  const { pushToast } = useToast()
  const copyKind = controller?.snapshot?.copyKind
  const canReinstall = copyKind === "installed" || copyKind === "orphanedInstall"

  const repair = useCallback(() => {
    const run = canReinstall ? safeRepairInstall() : openExternalUrl(LATEST_RELEASE_URL)
    void run.catch((error: unknown) =>
      pushToast({
        tone: "error",
        title: strings.cliHealth.repairFailedTitle,
        message: formatApiError(error),
      }),
    )
  }, [canReinstall, pushToast, safeRepairInstall])

  return {
    label: canReinstall ? strings.cliHealth.repair : strings.cliHealth.downloadRelease,
    repair,
  }
}
