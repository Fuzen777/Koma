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
