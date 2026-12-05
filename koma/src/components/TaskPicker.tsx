import { useMemo, useRef, useState } from "react"
import { ChevronDown, X } from "lucide-react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { filterMentionCandidates } from "../mentionAutocomplete"
import { strings } from "../strings"
import { TaskCandidateRow } from "./TaskCandidateRow"
import { TaskReference } from "./TaskReference"

const MAX_PICKER_CANDIDATES = 50

interface TaskPickerProps {
  /** Selected task ID, or null. Pickers that add to a list (Blocked By) always pass null. */
  value: string | null
  candidates: ReadonlyArray<TaskRecord>
  placeholder: string
  ariaLabel: string
  onPick: (taskId: string) => void
  /** Offers a clear button when a value is set (Parent Task). */
  onClear?: () => void
  className?: string
}

/**
 * Searchable task field: type an ID, alias, title, or project name to filter, using the same
 * ranking and rows as `@` mentions. Arrow keys move, Enter picks, Escape closes.
 */
export function TaskPicker({
  value,
  candidates,
  placeholder,
  ariaLabel,
  onPick,
  onClear,
  className = "",
}: TaskPickerProps) {
  const [query, setQuery] = useState("")
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const matches = useMemo(
    () => (isOpen ? filterMentionCandidates(candidates, query, MAX_PICKER_CANDIDATES) : []),
    [candidates, isOpen, query],
  )
  const selected = value
    ? candidates.find((rec) => rec.task.id.toLowerCase() === value.toLowerCase())
    : undefined
  const selectedLabel = value ? (selected ? `${value} — ${selected.task.title}` : value) : ""
  const clampedHighlight = Math.min(highlightedIndex, Math.max(0, matches.length - 1))

  const close = () => {
    setIsOpen(false)
    setQuery("")
    setHighlightedIndex(0)
  }

  const pick = (record: TaskRecord) => {
    onPick(record.task.id)
    close()
    inputRef.current?.blur()
  }

  return (
    // While closed, the field shows the selected task, so it is a reference to it.
    <TaskReference
      as="div"
      taskId={isOpen ? null : value}
      record={selected}
      className={`relative ${className}`}
    >
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-autocomplete="list"
        value={isOpen ? query : selectedLabel}
        placeholder={placeholder}
        onFocus={() => setIsOpen(true)}
        onBlur={close}
        onChange={(event) => {
          setIsOpen(true)
          setQuery(event.target.value)
          setHighlightedIndex(0)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setIsOpen(true)
            setHighlightedIndex((index) => Math.min(index + 1, matches.length - 1))
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setHighlightedIndex((index) => Math.max(index - 1, 0))
          } else if (event.key === "Enter" && isOpen) {
            event.preventDefault()
            const match = matches[clampedHighlight]
            if (match) {
              pick(match)
            }
          } else if (event.key === "Escape" && isOpen) {
            event.preventDefault()
            event.stopPropagation()
            close()
            inputRef.current?.blur()
          }
        }}
        className={`h-8 w-full truncate rounded-lg border border-line bg-input pl-2.5 text-xs text-fg placeholder:text-fg-muted ${
          value && onClear ? "pr-12" : "pr-7"
        }`}
      />
      <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center gap-1 text-fg-muted">
        {value && onClear ? (
          <button
            type="button"
            aria-label={strings.taskPicker.clear}
            title={strings.taskPicker.clear}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClear}
            className="pointer-events-auto rounded p-0.5 hover:bg-input-hover hover:text-fg"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        ) : null}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </div>

      {isOpen ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line-strong bg-bg/95 p-1 shadow-xl backdrop-blur-md"
        >
          {matches.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-fg-muted">{strings.markdown.mentionNoMatches}</p>
          ) : (
            matches.map((candidate, index) => (
              <TaskCandidateRow
                key={candidate.internal_uid}
                candidate={candidate}
                active={index === clampedHighlight}
                onPick={pick}
                onHover={() => setHighlightedIndex(index)}
              />
            ))
          )}
        </div>
      ) : null}
    </TaskReference>
  )
}
