import { useMemo, useRef, useState } from "react"
import { ChevronDown, X } from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { filterPickerCandidates } from "../mentionAutocomplete"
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
  /** Limits matches to this project until the user turns on All Projects in the dropdown. */
  scopeProjectUid?: string | null
  /** Subproject of the task being linked; its tasks are suggested first. */
  subproject?: string | null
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
  scopeProjectUid = null,
  subproject = null,
  className = "",
}: TaskPickerProps) {
  const [query, setQuery] = useState("")
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  // Off each time the picker opens: cross-project links are the exception.
  const [showAllProjects, setShowAllProjects] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const isScoped = scopeProjectUid !== null && !showAllProjects
  const matches = useMemo(() => {
    if (!isOpen) {
      return []
    }
    const pool = isScoped
      ? candidates.filter((rec) => rec.project_uid === scopeProjectUid)
      : candidates
    return filterPickerCandidates(pool, query, MAX_PICKER_CANDIDATES, {
      projectUid: scopeProjectUid,
      subproject,
    })
  }, [candidates, isOpen, isScoped, query, scopeProjectUid, subproject])
  const selected = value
    ? candidates.find((rec) => rec.task.id.toLowerCase() === value.toLowerCase())
    : undefined
  const selectedLabel = value ? (selected ? `${value} — ${selected.task.title}` : value) : ""
  const clampedHighlight = Math.min(highlightedIndex, Math.max(0, matches.length - 1))

  const close = () => {
    setIsOpen(false)
    setQuery("")
    setHighlightedIndex(0)
    setShowAllProjects(false)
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
      <Input
        ref={inputRef}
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
        trailing={
          <>
            {value && onClear ? (
          <Button
            tabIndex={-1}
            aria-label={strings.taskPicker.clear}
            tooltip={strings.taskPicker.clear}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClear}
            variant="ghost"
            size="icon-bare"
          >
            <X className="size-3"aria-hidden="true" />
          </Button>
        ) : null}
            <span className="fui-combobox-toggle -mr-1.5" data-open={isOpen ? "true" : undefined}>
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </span>
          </>
        }
      />

      {isOpen ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="fui-floating absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-line bg-popup p-1 shadow-float"
        >
          {scopeProjectUid !== null ? (
            <div className="flex justify-end px-1 pt-0.5 pb-1">
              <Button
                tabIndex={-1}
                // Keeps focus in the field so the dropdown stays open.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setShowAllProjects((previous) => !previous)
                  setHighlightedIndex(0)
                }}
                size="sm"
                active={showAllProjects}
              >
                {strings.taskPicker.allProjects}
              </Button>
            </div>
          ) : null}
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
