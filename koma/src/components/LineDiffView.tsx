import { useMemo, useState } from "react"
import { annotateInlineDiffs, collapseUnchangedLines, diffLines } from "../lineDiff"
import { strings } from "../strings"

/** Shows what changes between two texts, collapsing unchanged stretches and highlighting word edits. */
export function LineDiffView({ before, after }: { before: string; after: string }) {
  const [showFull, setShowFull] = useState(false)
  const enhanced = useMemo(() => annotateInlineDiffs(diffLines(before, after)), [before, after])
  const focused = useMemo(() => collapseUnchangedLines(enhanced, 1), [enhanced])
  const hasCollapsed = focused.some((entry) => entry.kind === "collapsed")

  const entries = showFull
    ? enhanced.map((line, index) => ({ kind: "line" as const, line, index }))
    : focused

  return (
    <div className="flex flex-col gap-1">
      {hasCollapsed ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowFull((open) => !open)}
            className="h-6 rounded px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {showFull ? strings.agentsMd.showChangesOnly : strings.agentsMd.showFullSection}
          </button>
        </div>
      ) : null}
      <pre className="koma-scroll overflow-x-auto rounded-lg border border-line bg-card py-1.5 font-mono text-[11px] leading-relaxed">
        {entries.map((entry, rowIndex) => {
          if (entry.kind === "collapsed") {
            const label =
              entry.count === 1
                ? strings.agentsMd.unchangedLine
                : strings.agentsMd.unchangedLines
            return (
              <button
                key={`collapsed-${rowIndex}`}
                type="button"
                onClick={() => setShowFull(true)}
                className="block w-full border-y border-line/60 bg-surface/60 px-2.5 py-0.5 text-left font-sans text-[10px] text-fg-muted transition-colors hover:bg-input hover:text-fg-secondary"
              >
                ··· {entry.count} {label} ···
              </button>
            )
          }
          const { line, index } = entry
          const markClass =
            line.kind === "added"
              ? "rounded-[2px] bg-success-mark text-inherit"
              : "rounded-[2px] bg-danger-mark text-inherit"
          return (
            <div
              key={index}
              className={`px-2.5 ${
                line.kind === "added"
                  ? "bg-success-soft text-success"
                  : line.kind === "removed"
                    ? "bg-danger-soft text-danger"
                    : "text-fg-secondary"
              }`}
            >
              <span aria-hidden="true" className="mr-2 select-none text-fg-muted">
                {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
              </span>
              {line.spans ? (
                line.spans.map((span, spanIndex) =>
                  span.changed ? (
                    <mark key={spanIndex} className={markClass}>
                      {span.text}
                    </mark>
                  ) : (
                    <span key={spanIndex}>{span.text}</span>
                  ),
                )
              ) : (
                line.text || " "
              )}
            </div>
          )
        })}
      </pre>
    </div>
  )
}
