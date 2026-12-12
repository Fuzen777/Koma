import { useRef, useState, type KeyboardEvent } from "react"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  detectActiveMentionQuery,
  filterMentionCandidates,
  insertMentionAtRange,
} from "../mentionAutocomplete"
import { strings } from "../strings"
import { useFocusAutoGrow } from "../useAutoGrow"
import { TaskCandidateRow } from "./TaskCandidateRow"

interface MentionTextareaProps {
  value: string
  onChange: (nextValue: string) => void
  allTasks: ReadonlyArray<TaskRecord>
  placeholder?: string
  rows?: number
  ariaLabel?: string
  disabled?: boolean
  onFocus?: () => void
  onBlur?: () => void
  onSubmitShortcut?: () => void
  className?: string
}

export function MentionTextarea({
  value,
  onChange,
  allTasks,
  placeholder,
  rows = 5,
  ariaLabel,
  disabled = false,
  onFocus,
  onBlur,
  onSubmitShortcut,
  className = "",
}: MentionTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [focused, setFocused] = useState(false)
  const [caretIndex, setCaretIndex] = useState<number>(0)
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0)
  const [dismissedStartIndex, setDismissedStartIndex] = useState<number | null>(null)

  useFocusAutoGrow(textareaRef, value, focused)

  const activeMatch = detectActiveMentionQuery(value, caretIndex)
  const isPopupOpen =
    activeMatch !== null && activeMatch.startIndex !== dismissedStartIndex

  const candidates = isPopupOpen
    ? filterMentionCandidates(allTasks, activeMatch.query, 7)
    : []

  const clampedHighlight =
    candidates.length > 0 ? Math.min(highlightedIndex, candidates.length - 1) : 0

  const selectCandidate = (record: TaskRecord) => {
    if (!activeMatch) {
      return
    }
    const { text, nextCaret } = insertMentionAtRange(
      value,
      activeMatch.startIndex,
      activeMatch.endIndex,
      record.task.id,
    )
    setDismissedStartIndex(null)
    setHighlightedIndex(0)
    onChange(text)
    setCaretIndex(nextCaret)
    window.requestAnimationFrame(() => {
      const el = textareaRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(nextCaret, nextCaret)
      }
    })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isPopupOpen && candidates.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setHighlightedIndex((clampedHighlight + 1) % candidates.length)
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        setHighlightedIndex(
          (clampedHighlight - 1 + candidates.length) % candidates.length,
        )
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        selectCandidate(candidates[clampedHighlight])
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        setDismissedStartIndex(activeMatch.startIndex)
        return
      }
    }

    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault()
      onSubmitShortcut?.()
    }
  }

  return (
    <div className="relative">
      <textarea
        ref={textareaRef}
        rows={rows}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onFocus={() => {
          setFocused(true)
          onFocus?.()
        }}
        onBlur={() => {
          setFocused(false)
          onBlur?.()
        }}
        onKeyDown={handleKeyDown}
        onClick={(event) => {
          setCaretIndex(event.currentTarget.selectionStart ?? 0)
        }}
        onKeyUp={(event) => {
          setCaretIndex(event.currentTarget.selectionStart ?? 0)
        }}
        onChange={(event) => {
          const next = event.target.value
          const nextPos = event.target.selectionStart ?? next.length
          setDismissedStartIndex(null)
          setHighlightedIndex(0)
          setCaretIndex(nextPos)
          onChange(next)
        }}
        className={`koma-scroll w-full resize-y rounded-lg border border-line bg-input px-3 py-2 font-sans text-[13px] leading-relaxed text-fg placeholder:text-fg-muted disabled:opacity-50 ${className}`}
      />

      {isPopupOpen ? (
        <div
          role="listbox"
          className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line-strong bg-bg/95 p-1 shadow-xl backdrop-blur-md"
        >
          {candidates.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-fg-muted">
              {strings.markdown.mentionNoMatches}
            </p>
          ) : (
            candidates.map((candidate, index) => (
              <TaskCandidateRow
                key={candidate.internal_uid}
                candidate={candidate}
                active={index === clampedHighlight}
                onPick={selectCandidate}
                onHover={() => setHighlightedIndex(index)}
              />
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
