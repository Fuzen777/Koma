export interface DiffLine {
  kind: "same" | "added" | "removed"
  text: string
}

/**
 * Line-by-line difference between two texts (longest common subsequence), in reading order:
 * removed lines come before the added lines that replace them.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  // common[i][j]: length of the longest common subsequence of a[i..] and b[j..].
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i] })
      i += 1
      j += 1
    } else if (common[i + 1][j] >= common[i][j + 1]) {
      lines.push({ kind: "removed", text: a[i] })
      i += 1
    } else {
      lines.push({ kind: "added", text: b[j] })
      j += 1
    }
  }
  for (; i < a.length; i += 1) {
    lines.push({ kind: "removed", text: a[i] })
  }
  for (; j < b.length; j += 1) {
    lines.push({ kind: "added", text: b[j] })
  }
  return lines
}
