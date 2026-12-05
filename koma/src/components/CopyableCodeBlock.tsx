import { useEffect, useState } from "react"
import { Check, ClipboardCopy } from "lucide-react"
import { strings } from "../strings"

/** A titled, copyable block of code or configuration. */
export function CopyableCodeBlock({ title, content }: { title: string; content: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const handleCopy = () => {
    void navigator.clipboard?.writeText(content).then(() => setCopied(true))
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-fg-secondary">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="size-3.5" aria-hidden="true" />
          )}
          <span>
            {copied ? strings.settings.copiedSnippet : strings.settings.copySnippet}
          </span>
        </button>
      </div>
      <pre className="koma-scroll overflow-x-auto font-mono text-[11px] leading-relaxed text-fg-secondary">
        {content}
      </pre>
    </div>
  )
}
