import { Bot, Check, CircleHelp } from "lucide-react"
import { resolveAgentReadyBadgeState } from "../sidebarBadges"
import { strings } from "../strings"
import { AnimatedCount } from "./AnimatedCount"

/** 4-state Agent Ready / Needs Grilling split pill for sidebar project and subproject rows. */
export function AgentReadyBadge({ ready, unready }: { ready: number; unready: number }) {
  const state = resolveAgentReadyBadgeState(ready, unready)
  if (!state) {
    return null
  }

  if (state.kind === "all-ready") {
    return (
      <span
        data-tooltip={strings.sidebar.agentReadyAllGreenTitle(state.ready)}
        data-tone="success" className="fui-badge tabular-nums h-[18px]!"
      >
        <Check className="size-2.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        <span className="inline-flex items-center leading-none">
          <AnimatedCount value={state.ready} />
        </span>
      </span>
    )
  }

  if (state.kind === "partial") {
    return (
      <span
        data-tooltip={strings.sidebar.agentReadySplitTitle(state.ready, state.unready)}
        className="tabular-nums inline-flex h-[18px] items-stretch overflow-hidden rounded text-[11px] leading-none font-medium"
      >
        <span className="inline-flex items-center gap-1 bg-success-soft px-1.5 text-success">
          <Bot className="size-2.5 shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center leading-none">
            <AnimatedCount value={state.ready} />
          </span>
        </span>
        <span className="inline-flex items-center gap-1 bg-warning-soft px-1.5 text-warning">
          <CircleHelp className="size-2.5 shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center leading-none">
            <AnimatedCount value={state.unready} />
          </span>
        </span>
      </span>
    )
  }

  return (
    <span
      data-tooltip={strings.sidebar.agentReadySplitTitle(0, state.unready)}
      className="tabular-nums inline-flex h-[18px] items-stretch overflow-hidden rounded text-[11px] leading-none font-medium"
    >
      <span className="inline-flex items-center gap-1 bg-input px-1.5 text-fg-muted">
        <Bot className="size-2.5 shrink-0" aria-hidden="true" />
        <span className="inline-flex items-center leading-none">0</span>
      </span>
      <span className="inline-flex items-center gap-1 bg-warning-soft px-1.5 text-warning">
        <CircleHelp className="size-2.5 shrink-0" aria-hidden="true" />
        <span className="inline-flex items-center leading-none">
          <AnimatedCount value={state.unready} />
        </span>
      </span>
    </span>
  )
}
