import { useState, type InputHTMLAttributes } from "react"

interface CommitTextInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur"> {
  value: string
  /** Called with the trimmed text when the field loses focus or Enter is pressed, if it changed. */
  onCommit: (value: string) => void
  /** Rejects an empty value (e.g. a name); the field then returns to `value`. */
  allowEmpty?: boolean
  /** Rejects other values the same way, e.g. a malformed color. */
  isValid?: (value: string) => boolean
}

/** Text field that saves on blur or Enter instead of on every keystroke. Escape reverts. */
export function CommitTextInput({
  value,
  onCommit,
  allowEmpty = true,
  isValid,
  onKeyDown,
  ...rest
}: CommitTextInputProps) {
  const [draft, setDraft] = useState(value)
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(value)
  }

  const commit = () => {
    const next = draft.trim()
    if ((!allowEmpty && !next) || (next && isValid && !isValid(next))) {
      setDraft(value)
      return
    }
    setDraft(next)
    if (next !== value) {
      onCommit(next)
    }
  }

  return (
    <input
      type="text"
      {...rest}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit()
        } else if (event.key === "Escape") {
          setDraft(value)
        }
        onKeyDown?.(event)
      }}
    />
  )
}
