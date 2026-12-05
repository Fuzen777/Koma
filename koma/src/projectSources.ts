import { formatApiError, pickDirectory } from "./api"
import { useAddWatchedRoot, usePinProject } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"

/** Adding projects by folder, shared by the Projects page and the setup wizard. */
export function useProjectSources() {
  const addWatchedRoot = useAddWatchedRoot()
  const pinProject = usePinProject()
  const { pushToast } = useToast()

  const addWatchedFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addWatchedFolder)
      if (!selected) {
        return
      }
      await addWatchedRoot.mutateAsync(selected)
      pushToast({
        tone: "success",
        title: strings.notices.projectsRefreshedTitle,
        message: strings.notices.projectsRefreshedBody,
      })
    } catch (error) {
      pushToast({ tone: "error", title: strings.projectsPage.title, message: formatApiError(error) })
    }
  }

  const pinFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addProjectFolder)
      if (!selected) {
        return
      }
      const proj = await pinProject.mutateAsync(selected)
      pushToast({
        tone: "success",
        title: strings.settings.pinSuccessTitle,
        message: `${proj.name} (${proj.prefix})`,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.pinFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return { addWatchedFolder, pinFolder }
}
