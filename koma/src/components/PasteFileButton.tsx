import { formatApiError } from "../api"
import { readClipboardImages } from "../pastedFiles"
import { strings } from "../strings"
import { useToast } from "../toast"
import { ExpandingIconButton } from "./ExpandingIconButton"

/** Pastes a screenshot from the clipboard as a task file. Ctrl+V also takes files copied in Explorer. */
export function PasteFileButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { pushToast } = useToast()
  const paste = async () => {
    try {
      const files = await readClipboardImages()
      if (files.length === 0) {
        pushToast({
          tone: "info",
          title: strings.taskFiles.nothingToPasteTitle,
          message: strings.taskFiles.nothingToPasteBody,
        })
        return
      }
      onFiles(files)
    } catch (error) {
      pushToast({ tone: "error", title: strings.taskFiles.failedTitle, message: formatApiError(error) })
    }
  }
  return (
    <ExpandingIconButton
      actionId="attachFile"
      label={strings.taskFiles.paste}
      title={strings.taskFiles.pasteHint}
      size="sm"
      onClick={() => void paste()}
    />
  )
}
