import { useEffect, useState } from "react"
import { Check, Sparkles } from "lucide-react"
import {
  MCP_CLIENTS,
  MCP_CLIENT_GUIDES,
  MCP_CONFIG_SNIPPET,
  MCP_SETUP_PROMPT,
  type McpClientId,
} from "../agentSetup"
import { strings } from "../strings"
import { CopyableCodeBlock } from "./CopyableCodeBlock"
import { SegmentedControl } from "./SegmentedControl"

const CLIENT_OPTIONS: ReadonlyArray<{ value: McpClientId; label: string }> = MCP_CLIENTS.map(
  (client) => ({
    value: client,
    label: strings.settings.mcpSetup.clients[client],
  }),
)

/**
 * Guided MCP setup shared by Settings → Agent and MCP Setup and the Setup Wizard.
 * Shows client-specific commands/paths plus an always-available Copy Setup Prompt action.
 */
export function McpSetupCard() {
  const [client, setClient] = useState<McpClientId>("claude_code")
  const [promptCopied, setPromptCopied] = useState(false)
  const guide = MCP_CLIENT_GUIDES[client]

  useEffect(() => {
    if (!promptCopied) {
      return
    }
    const timer = window.setTimeout(() => setPromptCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [promptCopied])

  const handleCopyPrompt = () => {
    void navigator.clipboard?.writeText(MCP_SETUP_PROMPT).then(() => setPromptCopied(true))
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fg-secondary">{strings.settings.mcpSetup.heading}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">
            {strings.settings.mcpSetup.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyPrompt}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {promptCopied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <Sparkles className="size-3.5" aria-hidden="true" />
          )}
          <span>
            {promptCopied
              ? strings.settings.mcpSetup.promptCopied
              : strings.settings.mcpSetup.copyPrompt}
          </span>
        </button>
      </div>

      <SegmentedControl
        label={strings.settings.mcpSetup.clientTabsLabel}
        hideLabel
        options={CLIENT_OPTIONS}
        value={client}
        onChange={setClient}
        className="flex-wrap"
      />

      <p className="text-xs leading-relaxed text-fg-secondary">
        {strings.settings.mcpSetup.instructions[client]}
      </p>

      {guide.cliCommand ? (
        <CopyableCodeBlock
          title={strings.settings.mcpSetup.cliCommandHeading}
          content={guide.cliCommand}
        />
      ) : null}

      {guide.showJson ? (
        <CopyableCodeBlock
          title={strings.settings.mcpSetup.jsonConfigHeading}
          content={MCP_CONFIG_SNIPPET}
        />
      ) : null}
    </div>
  )
}
