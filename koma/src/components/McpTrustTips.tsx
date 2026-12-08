import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { CLAUDE_CODE_ALLOW_SNIPPET } from "../agentSetup"
import { strings } from "../strings"
import { CopyableCodeBlock } from "./CopyableCodeBlock"

/** Collapsible guidance and copyable allowlist snippet for reducing MCP client permission prompts. */
export function McpTrustTips() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fg-secondary">{strings.settings.agentTrust.heading}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">
            {strings.settings.agentTrust.summary}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {open ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
          <span>{open ? strings.settings.agentTrust.hide : strings.settings.agentTrust.show}</span>
        </button>
      </div>

      {open ? (
        <div className="flex flex-col gap-2.5 border-t border-line pt-2.5">
          <p className="text-xs leading-relaxed text-fg-secondary">
            {strings.settings.agentTrust.note}
          </p>
          <CopyableCodeBlock
            title={strings.settings.agentTrust.claudeCodeHeading}
            content={CLAUDE_CODE_ALLOW_SNIPPET}
          />
          <div className="flex flex-col gap-0.5 rounded-lg border border-line bg-input px-3 py-2">
            <span className="text-[11px] font-medium text-fg-secondary">
              {strings.settings.agentTrust.otherClientsHeading}
            </span>
            <p className="text-[11px] leading-relaxed text-fg-muted">
              {strings.settings.agentTrust.otherClientsBody}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
