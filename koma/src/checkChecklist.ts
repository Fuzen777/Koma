export interface CheckStepChecklistItem {
  index: number
  checked: boolean
  text: string
}

const FENCE_LINE_RE = /^\s{0,3}(`{3,}|~{3,})/
const TASK_ITEM_RE = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])(?=\s|$)(.*)$/

/**
 * Parses GFM task-list items from raw Markdown outside fenced code blocks using the exact same
 * fence/item rules as `toggleChecklistItemAt` so indices match `MarkdownBody` 1-to-1.
 */
export function parseCheckChecklist(markdown: string): CheckStepChecklistItem[] {
  const items: CheckStepChecklistItem[] = []
  const lines = markdown.split("\n")
  let activeFence: { char: "`" | "~"; len: number } | null = null
  let currentIndex = 0

  for (const line of lines) {
    const fenceMatch = FENCE_LINE_RE.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      const ch = marker[0] as "`" | "~"
      if (!activeFence) {
        activeFence = { char: ch, len: marker.length }
      } else if (activeFence.char === ch && marker.length >= activeFence.len) {
        activeFence = null
      }
      continue
    }
    if (activeFence) {
      continue
    }
    const taskMatch = TASK_ITEM_RE.exec(line)
    if (!taskMatch) {
      continue
    }
    items.push({
      index: currentIndex,
      checked: taskMatch[2] !== " ",
      text: taskMatch[4].trim(),
    })
    currentIndex += 1
  }

  return items
}

/** Summarizes checklist progress and unchecked step labels for the Run Check modal scratchpad. */
export function summarizeCheckChecklist(markdown: string): {
  total: number
  checked: number
  uncheckedTexts: string[]
} {
  const items = parseCheckChecklist(markdown)
  let checked = 0
  const uncheckedTexts: string[] = []
  for (const item of items) {
    if (item.checked) {
      checked += 1
    } else {
      uncheckedTexts.push(item.text || `Step ${item.index + 1}`)
    }
  }
  return { total: items.length, checked, uncheckedTexts }
}

/** Appends unchecked checklist step labels into Evidence without overwriting existing notes. */
export function appendUncheckedToEvidence(
  currentEvidence: string,
  uncheckedTexts: ReadonlyArray<string>,
  heading: string,
): string {
  if (uncheckedTexts.length === 0) {
    return currentEvidence
  }
  const block = `${heading}\n${uncheckedTexts.map((item) => `- ${item}`).join("\n")}`
  if (!currentEvidence.trim()) {
    return block
  }
  return `${currentEvidence.trimEnd()}\n\n${block}`
}
