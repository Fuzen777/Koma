/** MCP client configuration to copy; every client stores it differently, so Koma never writes it. */
export const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      koma: {
        command: "koma",
        args: ["mcp"],
      },
    },
  },
  null,
  2,
)

export const MCP_CLIENTS = ["claude_code", "antigravity", "codex", "cursor", "other"] as const
export type McpClientId = (typeof MCP_CLIENTS)[number]

export const CLAUDE_CODE_MCP_COMMAND = "claude mcp add koma -- koma mcp"
export const CODEX_MCP_COMMAND = "codex mcp add koma -- koma mcp"

export const MCP_CLIENT_GUIDES: Record<McpClientId, { cliCommand?: string; showJson: boolean }> = {
  claude_code: { cliCommand: CLAUDE_CODE_MCP_COMMAND, showJson: true },
  antigravity: { showJson: true },
  codex: { cliCommand: CODEX_MCP_COMMAND, showJson: true },
  cursor: { showJson: true },
  other: { showJson: true },
}

/** Prompt a user can paste into any AI client so the agent configures Koma's MCP server for them. */
export const MCP_SETUP_PROMPT = [
  "Configure the local Koma MCP server for this client using stdio transport:",
  '- Server name: "koma"',
  '- Command: "koma"',
  '- Args: ["mcp"]',
  "",
  "1. Check that `koma` is reachable on PATH (if not, let me know so I can click Add to PATH in Koma).",
  "2. Add the server entry to this client's MCP configuration file (or run the client's MCP add command).",
  "3. Verify the connection by calling `koma_prime`.",
].join("\n")

/** Optional Claude Code allowlist to avoid per-tool prompts while keeping delete/move gated. */
export const CLAUDE_CODE_ALLOW_SNIPPET = JSON.stringify(
  {
    permissions: {
      allow: ["mcp__koma__*"],
      ask: ["mcp__koma__koma_delete_task", "mcp__koma__koma_move_task"],
    },
  },
  null,
  2,
)
