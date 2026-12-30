import { CopyButton } from "@fuzen/ui/react"
import { strings } from "../strings"

/** A titled, copyable block of code or configuration. */
export function CopyableCodeBlock({ title, content }: { title: string; content: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-fg-secondary">{title}</span>
        <CopyButton
          size="sm"
          value={content}
          label={strings.settings.copySnippet}
          copiedLabel={strings.settings.copiedSnippet}
        />
      </div>
      <pre className="koma-scroll overflow-x-auto font-mono text-xs leading-relaxed text-fg-secondary">
        {content}
      </pre>
    </div>
  )
}
