/** Canonical ordered list of non-destructive Koma MCP tools (`destructiveHint: false`). */
export const MCP_SAFE_TOOLS = [
  "koma_prime",
  "koma_list_projects",
  "koma_update_project",
  "koma_list_tasks",
  "koma_ready_tasks",
  "koma_get_task",
  "koma_create_task",
  "koma_update_task",
  "koma_add_comment",
  "koma_list_checks",
  "koma_create_check",
  "koma_update_check",
  "koma_link_check",
  "koma_record_check_run",
  "koma_changelog",
  "koma_release_workspace",
  "koma_save_release_draft",
  "koma_publish_release",
  "koma_find_duplicates",
  "koma_attach_file",
  "koma_detach_file",
  "koma_list_templates",
  "koma_notify",
] as const

/** Destructive Koma MCP tools omitted when running `Koma-CLI mcp --no-destructive`. */
export const MCP_DESTRUCTIVE_TOOLS = ["koma_move_task", "koma_delete_task"] as const

/** Comma-separated list of all non-destructive Koma MCP tools for allowlist copy/paste. */
export const MCP_SAFE_TOOLS_LIST = MCP_SAFE_TOOLS.join(", ")

/** What agents run. `koma` works too, but it starts this one, so each session would be two programs. */
const MCP_PROGRAM = "Koma-CLI"

/** Builds the canonical MCP client JSON config snippet, optionally using `--no-destructive`. */
export function buildMcpConfigSnippet(safeMode: boolean): string {
  return JSON.stringify(
    {
      mcpServers: {
        koma: {
          command: MCP_PROGRAM,
          args: safeMode ? ["mcp", "--no-destructive"] : ["mcp"],
        },
      },
    },
    null,
    2,
  )
}

/** MCP client configuration to copy; every client stores it differently, so Koma never writes it. */
export const MCP_CONFIG_SNIPPET = buildMcpConfigSnippet(false)

/** Safe-mode MCP client configuration omitting delete and move tools. */
export const MCP_SAFE_CONFIG_SNIPPET = buildMcpConfigSnippet(true)

export const MCP_CLIENTS = ["claude_code", "antigravity", "codex", "cursor", "other"] as const
export type McpClientId = (typeof MCP_CLIENTS)[number]

export const CLAUDE_CODE_MCP_COMMAND = `claude mcp add koma -- ${MCP_PROGRAM} mcp`
export const CODEX_MCP_COMMAND = `codex mcp add koma -- ${MCP_PROGRAM} mcp`

export const MCP_CLIENT_GUIDES: Record<McpClientId, { cliCommand?: string; showJson: boolean }> = {
  claude_code: { cliCommand: CLAUDE_CODE_MCP_COMMAND, showJson: true },
  antigravity: { showJson: true },
  codex: { cliCommand: CODEX_MCP_COMMAND, showJson: true },
  cursor: { showJson: true },
  other: { showJson: true },
}

/** Returns the terminal setup command for CLI-capable clients, respecting safe mode. */
export function buildMcpCliCommand(client: McpClientId, safeMode: boolean): string | null {
  const args = `${MCP_PROGRAM} mcp${safeMode ? " --no-destructive" : ""}`
  switch (client) {
    case "claude_code":
      return `claude mcp add koma -- ${args}`
    case "codex":
      return `codex mcp add koma -- ${args}`
    default:
      return null
  }
}

/** Builds a prompt a user can paste into any AI client so the agent configures Koma's MCP server. */
export function buildMcpSetupPrompt(safeMode: boolean): string {
  const args = safeMode ? '["mcp", "--no-destructive"]' : '["mcp"]'
  const lines = [
    "Configure the local Koma MCP server for this client using stdio transport:",
    '- Server name: "koma"',
    '- Command: "koma"',
    `- Args: ${args}`,
  ]
  if (safeMode) {
    lines.push("- Safe Mode: omits `koma_delete_task` and `koma_move_task` on the server.")
  }
  lines.push(
    "",
    "1. Check that `koma` is reachable on PATH (if not, let me know so I can click Add to PATH in Koma).",
    "2. Add the server entry to this client's MCP configuration file (or run the client's MCP add command).",
    "3. Verify the connection by calling `koma_prime`.",
  )
  return lines.join("\n")
}

/** Prompt a user can paste into any AI client so the agent configures Koma's MCP server for them. */
export const MCP_SETUP_PROMPT = buildMcpSetupPrompt(false)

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

/** Codex TOML server entry running Koma in `--no-destructive` safe mode. */
export const CODEX_SAFE_TOML_SNIPPET = `[mcp_servers.koma]\ncommand = "koma"\nargs = ["mcp", "--no-destructive"]`

/** Returns the per-client permission / safe-mode snippet shown inside Reduce Permission Prompts. */
export function buildPermissionSnippet(client: McpClientId): string {
  switch (client) {
    case "claude_code":
      return CLAUDE_CODE_ALLOW_SNIPPET
    case "codex":
      return CODEX_SAFE_TOML_SNIPPET
    default:
      return MCP_SAFE_CONFIG_SNIPPET
  }
}

/** Builds a copyable prompt asking an AI client to auto-approve Koma's non-destructive tools. */
export function buildPermissionPrompt(client: McpClientId): string {
  const destructiveList = MCP_DESTRUCTIVE_TOOLS.join(", ")
  switch (client) {
    case "claude_code":
      return [
        "Update my Claude Code permissions (settings.json) so non-destructive Koma MCP tools are auto-approved while destructive ones still ask:",
        "",
        CLAUDE_CODE_ALLOW_SNIPPET,
      ].join("\n")
    case "antigravity":
      return [
        "Configure Antigravity / Gemini MCP permissions so Koma's non-destructive tools are auto-approved without prompts while keeping destructive tools gated:",
        `- Auto-approve (${MCP_SAFE_TOOLS.length} tools): ${MCP_SAFE_TOOLS_LIST}`,
        `- Keep prompted: ${destructiveList}`,
        "",
        "If Antigravity only supports server-wide trust for stdio servers, update `mcp_config.json` to run `Koma-CLI mcp --no-destructive` so destructive tools stay disabled before trusting the `koma` server:",
        MCP_SAFE_CONFIG_SNIPPET,
      ].join("\n")
    case "codex":
      return [
        "Configure Codex MCP tool approvals for Koma:",
        "- Safe option (omit delete and move completely in `~/.codex/config.toml`):",
        CODEX_SAFE_TOML_SNIPPET,
        `- Or allowlist only Koma's ${MCP_SAFE_TOOLS.length} non-destructive tools: ${MCP_SAFE_TOOLS_LIST}`,
        `- Keep prompted: ${destructiveList}`,
      ].join("\n")
    case "cursor":
      return [
        "Configure Cursor MCP tool approvals for Koma:",
        `- Allowlist only Koma's ${MCP_SAFE_TOOLS.length} non-destructive tools: ${MCP_SAFE_TOOLS_LIST}`,
        `- Keep prompted: ${destructiveList}`,
        "",
        "If you prefer one-click server trust in Cursor Settings -> MCP, update `mcp.json` to run `Koma-CLI mcp --no-destructive` first:",
        MCP_SAFE_CONFIG_SNIPPET,
      ].join("\n")
    case "other":
      return [
        "Configure MCP tool approvals for the `koma` server in my client:",
        `- Auto-approve these ${MCP_SAFE_TOOLS.length} non-destructive tools: ${MCP_SAFE_TOOLS_LIST}`,
        `- Keep prompted: ${destructiveList}`,
        "",
        'If my client only supports trusting an entire MCP server, switch its args to `["mcp", "--no-destructive"]` so delete and move are disabled on the server:',
        MCP_SAFE_CONFIG_SNIPPET,
      ].join("\n")
  }
}
