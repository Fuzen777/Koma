import { useMemo } from "react"
import { diffLines } from "../lineDiff"

/** Shows what changes between two texts, line by line: removed in red, added in green. */
export function LineDiffView({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => diffLines(before, after), [before, after])
  return (
    <pre className="koma-scroll overflow-x-auto rounded-lg border border-line bg-card py-1.5 font-mono text-[11px] leading-relaxed">
      {lines.map((line, index) => (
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
          {line.text || " "}
        </div>
      ))}
    </pre>
  )
}
