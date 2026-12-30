import { useState } from "react"
import { strings } from "../strings"
import { AutoGrowTextarea } from "./AutoGrowTextarea"

/** Settings field for the agent notes Koma writes into AGENTS.md sections. */
export function AgentNotesEditor({
  value,
  onSave,
  heading = strings.agentNotes.heading,
  hint = strings.agentNotes.hint,
  placeholder = strings.agentNotes.placeholder,
  rows = 4,
}: {
  value: string
  /** Called with the trimmed notes when the field loses focus, if they changed. */
  onSave: (notes: string) => void
  heading?: string
  hint?: string
  placeholder?: string
  rows?: number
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
      <h3 className="text-xs font-semibold text-fg-secondary">
        {heading}
      </h3>
      <p className="text-xs text-fg-muted">{hint}</p>
      <AutoGrowTextarea
        aria-label={heading}
        rows={rows}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            setDraft(value)
          }
        }}
        className="fui-textarea koma-mono-field"
      />
    </div>
  )
}
