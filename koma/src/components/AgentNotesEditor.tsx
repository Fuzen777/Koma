import { useState } from "react"
import { strings } from "../strings"

/** Project settings field for the agent notes Koma writes into the project's AGENTS.md section. */
export function AgentNotesEditor({
  value,
  onSave,
}: {
  value: string
  /** Called with the trimmed notes when the field loses focus, if they changed. */
  onSave: (notes: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(value)
  }

  const commit = () => {
    const next = draft.trim()
    setDraft(next)
    if (next !== value.trim()) {
      onSave(next)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
        {strings.agentNotes.heading}
      </h3>
      <p className="text-xs text-fg-muted">{strings.agentNotes.hint}</p>
      <textarea
        aria-label={strings.agentNotes.heading}
        rows={4}
        value={draft}
        placeholder={strings.agentNotes.placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            setDraft(value)
          }
        }}
        className="koma-scroll w-full resize-y rounded-lg border border-line bg-input p-2.5 font-mono text-xs leading-relaxed text-fg placeholder:font-sans placeholder:text-fg-muted"
      />
    </div>
  )
}
