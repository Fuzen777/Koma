import { useState } from "react"
import { useLinkableTasks } from "../queries"
import { strings } from "../strings"
import { MarkdownEditor } from "./MarkdownEditor"

/** Settings field for the agent notes Koma writes into AGENTS.md sections. */
export function AgentNotesEditor({
  value,
  onSave,
  heading = strings.agentNotes.heading,
  hint = strings.agentNotes.hint,
  placeholder = strings.agentNotes.placeholder,
  rows = 4,
  projectUid = null,
}: {
  value: string
  /** Called with the trimmed notes when the field loses focus, if they changed. */
  onSave: (notes: string) => void
  heading?: string
  hint?: string
  placeholder?: string
  rows?: number
  /** The project the notes belong to, whose tasks `@` then suggests. */
  projectUid?: string | null
}) {
  const { data: tasks = [] } = useLinkableTasks(projectUid, projectUid !== null)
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
      {/* A table's cells take the focus from the text without leaving the field. */}
      <div
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            commit()
          }
        }}
      >
        <MarkdownEditor
          ariaLabel={heading}
          rows={rows}
          value={draft}
          placeholder={placeholder}
          onChange={setDraft}
          onEscape={() => setDraft(value)}
          allTasks={tasks}
          currentProjectUid={projectUid}
          disableMentions={projectUid === null}
        />
      </div>
    </div>
  )
}
