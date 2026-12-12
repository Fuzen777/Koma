import { useRef, useState, type Ref, type TextareaHTMLAttributes } from "react"
import { useFocusAutoGrow } from "../useAutoGrow"

export interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>
  maxViewportRatio?: number
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) {
    return
  }
  if (typeof ref === "function") {
    ref(value)
  } else {
    ref.current = value
  }
}

/**
 * Multi-line textarea that expands to fit its content while focused (capped at ~45vh) and
 * collapses back to its compact resting rows on blur.
 */
export function AutoGrowTextarea({
  ref,
  value,
  maxViewportRatio,
  onFocus,
  onBlur,
  ...rest
}: AutoGrowTextareaProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null)
  const [focused, setFocused] = useState(false)
  const textValue = typeof value === "string" ? value : String(value ?? "")

  useFocusAutoGrow(internalRef, textValue, focused, maxViewportRatio)

  return (
    <textarea
      {...rest}
      ref={(node) => {
        internalRef.current = node
        assignRef(ref, node)
      }}
      value={value}
      onFocus={(event) => {
        setFocused(true)
        onFocus?.(event)
      }}
      onBlur={(event) => {
        setFocused(false)
        onBlur?.(event)
      }}
    />
  )
}
