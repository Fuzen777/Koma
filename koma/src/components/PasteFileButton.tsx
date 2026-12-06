import { ClipboardPaste } from "lucide-react"
import { formatApiError } from "../api"
import { readClipboardImages } from "../pastedFiles"
import { strings } from "../strings"
import { useToast } from "../toast"

/** Pastes a screenshot from the clipboard as a task file. Ctrl+V also takes files copied in Explorer. */
export function PasteFileButton({
  onFiles,
  className,
}: {
  onFiles: (files: File[]) => void
  className: string
}) {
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
    <button
      type="button"
      onClick={() => void paste()}
      title={strings.taskFiles.pasteHint}
      className={className}
    >
      <ClipboardPaste className="size-3.5" aria-hidden="true" />
      <span>{strings.taskFiles.paste}</span>
    </button>
  )
}
