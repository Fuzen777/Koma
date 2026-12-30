import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Check, ChevronDown, ShieldCheck, Sparkles } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import {
  MCP_CLIENTS,
  MCP_CLIENT_GUIDES,
  MCP_SAFE_TOOLS_LIST,
  buildMcpCliCommand,
  buildMcpConfigSnippet,
  buildMcpSetupPrompt,
  buildPermissionPrompt,
  buildPermissionSnippet,
  type McpClientId,
} from "../agentSetup"
import { COLLAPSE_MOTION } from "../motion"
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
 * Guided MCP setup and permission configuration shared by Settings -> Agent and MCP Setup
 * and the Setup Wizard. Combines per-client registration, `--no-destructive` safe mode,
 * copyable prompts, and per-client auto-approval snippets/allowlists.
 */
export function McpSetupCard() {
  const [client, setClient] = useState<McpClientId>("claude_code")
  const [safeMode, setSafeMode] = useState(false)
  const [tipsExpanded, setTipsExpanded] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState<"setup" | "permission" | null>(null)

  const guide = MCP_CLIENT_GUIDES[client]
  const cliCommand = guide.cliCommand ? buildMcpCliCommand(client, safeMode) : null
  const jsonSnippet = buildMcpConfigSnippet(safeMode)
  const permissionSnippet = buildPermissionSnippet(client)

  useEffect(() => {
    if (!copiedPrompt) {
      return
    }
    const timer = window.setTimeout(() => setCopiedPrompt(null), 2000)
    return () => window.clearTimeout(timer)
  }, [copiedPrompt])

  const copyPrompt = (kind: "setup" | "permission", text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopiedPrompt(kind))
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fg-secondary">{strings.settings.mcpSetup.heading}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
            {strings.settings.mcpSetup.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            onClick={() => copyPrompt("setup", buildMcpSetupPrompt(safeMode))}
            className="shrink-0"
            size="sm"
          >
            {copiedPrompt === "setup" ? (
              <Check className="size-3.5 text-success" aria-hidden="true" />
            ) : (
              <Sparkles className="size-3.5" aria-hidden="true" />
            )}
            <span>
              {copiedPrompt === "setup"
                ? strings.settings.mcpSetup.promptCopied
                : strings.settings.mcpSetup.copyPrompt}
            </span>
          </Button>
          <Button
            onClick={() => copyPrompt("permission", buildPermissionPrompt(client))}
            className="shrink-0"
            size="sm"
          >
            {copiedPrompt === "permission" ? (
              <Check className="size-3.5 text-success" aria-hidden="true" />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden="true" />
            )}
            <span>
              {copiedPrompt === "permission"
                ? strings.settings.mcpSetup.permissionPromptCopied
                : strings.settings.mcpSetup.copyPermissionPrompt}
            </span>
          </Button>
        </div>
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

      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-line bg-surface-alt px-3 py-2 text-xs">
        <input
          type="checkbox"
          checked={safeMode}
          onChange={(event) => setSafeMode(event.target.checked)}
          className="mt-0.5 size-3.5 shrink-0 accent-accent-fill"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-fg">{strings.settings.mcpSetup.safeModeLabel}</span>
          <span className="text-xs leading-relaxed text-fg-muted">
            {strings.settings.mcpSetup.safeModeHint}
          </span>
        </span>
      </label>

      {cliCommand ? (
        <CopyableCodeBlock
          title={strings.settings.mcpSetup.cliCommandHeading}
          content={cliCommand}
        />
      ) : null}

      {guide.showJson ? (
        <CopyableCodeBlock
          title={strings.settings.mcpSetup.jsonConfigHeading}
          content={jsonSnippet}
        />
      ) : null}

      <div className="border-t border-line pt-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden="true" />
            <div>
              <p className="text-xs font-medium text-fg-secondary">
                {strings.settings.mcpSetup.permissionsHeading}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                {strings.settings.mcpSetup.permissionsSummary}
              </p>
            </div>
          </div>
          <Button
            onClick={() => setTipsExpanded((prev) => !prev)}
            aria-expanded={tipsExpanded}
            className="shrink-0"
            size="sm"
          >
            <span>
              {tipsExpanded
                ? strings.settings.mcpSetup.permissionsHide
                : strings.settings.mcpSetup.permissionsShow}
            </span>
            <ChevronDown
              className={`size-3.5 transition-transform duration-150 ${tipsExpanded ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {tipsExpanded ? (
            <motion.div
              key={`mcp-permissions-${client}`}
              {...COLLAPSE_MOTION}
              className="overflow-hidden"
            >
              <div className="mt-2.5 flex flex-col gap-2.5 rounded-lg border border-line bg-surface-alt p-3">
                <p className="text-xs leading-relaxed text-fg-secondary">
                  {strings.settings.mcpSetup.permissionGuidance[client]}
                </p>
                <CopyableCodeBlock
                  title={strings.settings.mcpSetup.permissionSnippetHeadings[client]}
                  content={permissionSnippet}
                />
                {client !== "claude_code" ? (
                  <div className="flex flex-col gap-1">
                    <CopyableCodeBlock
                      title={strings.settings.mcpSetup.safeToolsHeading}
                      content={MCP_SAFE_TOOLS_LIST}
                    />
                    <p className="text-xs leading-relaxed text-fg-muted">
                      {strings.settings.mcpSetup.safeToolsHint}
                    </p>
                  </div>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  )
}
