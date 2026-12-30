import {
  AlertTriangle,
  Bot,
  Check,
  CircleDashed,
  FileText,
  GitBranch,
  ListTodo,
  Target,
  X,
} from "lucide-react"
import type { CheckResult } from "../bindings/CheckResult"
import type { CheckTier } from "../bindings/CheckTier"
import { formatCoverageTooltip, type CheckCoverage } from "../checkStructure"
import { strings } from "../strings"

/** Canonical Lucide icon representing a structured check tier (`Target` Main / `GitBranch` Sub). */
export function TierIcon({
  tier,
  className = "size-3",
}: {
  tier: CheckTier
  className?: string
}) {
  return tier === "main" ? (
    <Target className={`shrink-0 ${className}`} aria-hidden="true" />
  ) : (
    <GitBranch className={`shrink-0 ${className}`} aria-hidden="true" />
  )
}

function resultTone(result: CheckResult): "success" | "error" | "warning" {
  return result === "passed" ? "success" : result === "failed" ? "error" : "warning"
}

function resultLabel(result: CheckResult): string {
  if (result === "passed") {
    return strings.checks.passed
  }
  if (result === "failed") {
    return strings.checks.failed
  }
  return strings.checks.partial
}

/** Color-coded Bot icon representing an agent check result (tooltip explains outcome/author/date). */
export function AgentResultIconPill({
  result,
  author,
  date,
}: {
  result: CheckResult
  author: string
  date: string
}) {
  const tip = strings.checks.agentRunTooltip(resultLabel(result), author, date)
  return (
    <span
      data-tooltip={tip}
      aria-label={tip}
      data-tone={resultTone(result)}
      className="fui-badge shrink-0"
    >
      <Bot className="size-3 shrink-0" aria-hidden="true" />
    </span>
  )
}

/** Compact outcome icon pill for human check runs (tooltip explains outcome/author/date). */
export function HumanResultIconPill({
  result,
  tooltip,
}: {
  result: CheckResult
  tooltip: string
}) {
  const Icon = result === "passed" ? Check : result === "failed" ? X : AlertTriangle
  return (
    <span
      data-tooltip={tooltip}
      aria-label={tooltip}
      data-tone={resultTone(result)}
      className="fui-badge w-5! shrink-0 justify-center px-0!"
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
    </span>
  )
}

/** Amber dashed-circle badge showing how many items were left untested. */
export function UntestedCountPill({
  count,
  tooltip,
}: {
  count: number
  tooltip?: string
}) {
  if (count <= 0) {
    return null
  }
  const tip = tooltip ?? strings.checks.untestedLastRunTooltip(count)
  return (
    <span
      data-tooltip={tip}
      aria-label={tip}
      data-tone="warning" className="fui-badge tabular-nums shrink-0"
    >
      <CircleDashed className="size-3 shrink-0" aria-hidden="true" />
      <span>{count}</span>
    </span>
  )
}

/** Unified split icon pill displaying Main (`Target`) and Sub (`GitBranch`) coverage counts. */
export function SplitCoveragePill({
  coverage,
  isLegacy = false,
}: {
  coverage: CheckCoverage
  isLegacy?: boolean
}) {
  if (isLegacy) {
    const tip = strings.checks.legacyPillTooltip(coverage.main.total)
    return (
      <span
        data-tooltip={tip}
        aria-label={tip}
        data-tone="neutral" className="fui-badge tabular-nums shrink-0"
      >
        <FileText className="size-3 shrink-0" aria-hidden="true" />
        <span>{coverage.main.total}</span>
      </span>
    )
  }

  const tip = formatCoverageTooltip(coverage, {
    main: strings.checks.mainTier,
    sub: strings.checks.subTier,
    passed: strings.checks.passed.toLowerCase(),
    failed: strings.checks.failed.toLowerCase(),
    untested: strings.checks.untestedBadgeLabel.toLowerCase(),
  })

  const mainClass =
    coverage.main.failed > 0
      ? "bg-danger-soft text-danger"
      : coverage.allMainPassed
        ? "bg-success-soft text-success"
        : "text-fg-secondary"
  const subClass =
    coverage.sub.failed > 0
      ? "bg-danger-soft text-danger"
      : coverage.sub.total > 0 && coverage.sub.passed === coverage.sub.total
        ? "bg-success-soft text-success"
        : "text-fg-muted"
  const mainTone =
    coverage.main.failed > 0 ? "error" : coverage.allMainPassed ? "success" : "neutral"
  if (coverage.sub.total === 0) {
    return (
      <span
        data-tooltip={tip}
        aria-label={tip}
        data-tone={mainTone}
        className="fui-badge tabular-nums shrink-0"
      >
        <Target className="size-3 shrink-0" aria-hidden="true" />
        <span>
          {coverage.main.passed}/{coverage.main.total}
        </span>
      </span>
    )
  }

  return (
    <span
      data-tooltip={tip}
      aria-label={tip}
      className="tabular-nums inline-flex h-5 shrink-0 items-center overflow-hidden rounded bg-input text-[11px] leading-none font-medium"
    >
      <span className={`inline-flex h-full items-center gap-1 px-1.5 ${mainClass}`}>
        <Target className="size-3 shrink-0" aria-hidden="true" />
        <span>
          {coverage.main.passed}/{coverage.main.total}
        </span>
      </span>
      <span className="h-3 w-px bg-line" aria-hidden="true" />
      <span className={`inline-flex h-full items-center gap-1 px-1.5 ${subClass}`}>
        <GitBranch className="size-3 shrink-0" aria-hidden="true" />
        <span>
          {coverage.sub.passed}/{coverage.sub.total}
        </span>
      </span>
    </span>
  )
}

/** Marks a check with an unrecorded run saved on this PC. */
export function StartedCheckPill() {
  return (
    <span
      data-tooltip={strings.checks.startedTooltip}
      data-tone="signature" className="fui-badge shrink-0"
    >
      <ListTodo className="size-3 shrink-0" aria-hidden="true" />
      <span>{strings.checks.started}</span>
    </span>
  )
}
