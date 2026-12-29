import { describe, expect, it } from "vitest"
import {
  CLAUDE_CODE_ALLOW_SNIPPET,
  CLAUDE_CODE_MCP_COMMAND,
  CODEX_MCP_COMMAND,
  CODEX_SAFE_TOML_SNIPPET,
  MCP_CLIENTS,
  MCP_CLIENT_GUIDES,
  MCP_CONFIG_SNIPPET,
  MCP_DESTRUCTIVE_TOOLS,
  MCP_SAFE_CONFIG_SNIPPET,
  MCP_SAFE_TOOLS,
  MCP_SAFE_TOOLS_LIST,
  MCP_SETUP_PROMPT,
  buildMcpCliCommand,
  buildMcpConfigSnippet,
  buildMcpSetupPrompt,
  buildPermissionPrompt,
  buildPermissionSnippet,
} from "./agentSetup"

const mcpCoreSources = import.meta.glob<string>("../core/src/mcp_core.rs", {
  query: "?raw",
  import: "default",
  eager: true,
})

function extractRustStringArray(source: string, constName: string): string[] {
  const escaped = constName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = source.match(
    new RegExp(`pub const ${escaped}:\\s*&\\[&str\\]\\s*=\\s*&\\[([\\s\\S]*?)\\];`),
  )
  if (!match) {
    throw new Error(`Could not find ${constName} in mcp_core.rs`)
  }
  return Array.from(match[1].matchAll(/"([^"]+)"/g), (item) => item[1])
}

describe("agentSetup snippets", () => {
  it("provides valid MCP client configs for default and --no-destructive safe mode", () => {
    const standard = JSON.parse(MCP_CONFIG_SNIPPET) as {
      mcpServers: { koma: { command: string; args: string[] } }
    }
    expect(standard.mcpServers.koma).toEqual({
      command: "Koma-CLI",
      args: ["mcp"],
    })

    const safe = JSON.parse(MCP_SAFE_CONFIG_SNIPPET) as {
      mcpServers: { koma: { command: string; args: string[] } }
    }
    expect(safe.mcpServers.koma).toEqual({
      command: "Koma-CLI",
      args: ["mcp", "--no-destructive"],
    })
    expect(buildMcpConfigSnippet(true)).toBe(MCP_SAFE_CONFIG_SNIPPET)
  })

  it("provides valid Claude Code permission allowlist keeping delete and move gated", () => {
    const parsed = JSON.parse(CLAUDE_CODE_ALLOW_SNIPPET) as {
      permissions: { allow: string[]; ask: string[] }
    }
    expect(parsed.permissions.allow).toEqual(["mcp__koma__*"])
    expect(parsed.permissions.ask).toEqual([
      "mcp__koma__koma_delete_task",
      "mcp__koma__koma_move_task",
    ])
  })

  it("exposes client setup guides, safe-mode CLI commands, and permission prompts for every client", () => {
    expect(MCP_CLIENTS).toEqual(["claude_code", "antigravity", "codex", "cursor", "other"])
    expect(MCP_CLIENT_GUIDES.claude_code.cliCommand).toBe(CLAUDE_CODE_MCP_COMMAND)
    expect(MCP_CLIENT_GUIDES.codex.cliCommand).toBe(CODEX_MCP_COMMAND)
    expect(buildMcpCliCommand("claude_code", true)).toBe(
      "claude mcp add koma -- Koma-CLI mcp --no-destructive",
    )
    expect(buildMcpCliCommand("codex", true)).toBe(
      "codex mcp add koma -- Koma-CLI mcp --no-destructive",
    )
    expect(buildMcpCliCommand("antigravity", true)).toBeNull()

    expect(MCP_SETUP_PROMPT).toContain("koma")
    expect(MCP_SETUP_PROMPT).toContain("mcp")
    expect(MCP_SETUP_PROMPT).toContain("koma_prime")
    expect(buildMcpSetupPrompt(true)).toContain("--no-destructive")

    expect(buildPermissionSnippet("claude_code")).toBe(CLAUDE_CODE_ALLOW_SNIPPET)
    expect(buildPermissionSnippet("codex")).toBe(CODEX_SAFE_TOML_SNIPPET)
    expect(buildPermissionSnippet("antigravity")).toBe(MCP_SAFE_CONFIG_SNIPPET)

    for (const client of MCP_CLIENTS) {
      expect(MCP_CLIENT_GUIDES[client].showJson).toBe(true)
      const prompt = buildPermissionPrompt(client)
      expect(prompt.length).toBeGreaterThan(0)
      if (client !== "claude_code") {
        expect(prompt).toContain(MCP_SAFE_TOOLS_LIST)
        expect(prompt).toContain("--no-destructive")
      }
    }
  })

  it("keeps MCP_SAFE_TOOLS and MCP_DESTRUCTIVE_TOOLS synced with mcp_core.rs", () => {
    const mcpCoreSource = Object.values(mcpCoreSources)[0]
    expect(mcpCoreSource).toBeDefined()

    const rustAllTools = extractRustStringArray(mcpCoreSource, "MCP_TOOL_NAMES")
    const rustDestructiveTools = extractRustStringArray(
      mcpCoreSource,
      "MCP_DESTRUCTIVE_TOOL_NAMES",
    )
    const rustSafeTools = rustAllTools.filter((name) => !rustDestructiveTools.includes(name))

    expect([...MCP_DESTRUCTIVE_TOOLS]).toEqual(rustDestructiveTools)
    expect([...MCP_SAFE_TOOLS]).toEqual(rustSafeTools)
    expect(new Set(MCP_SAFE_TOOLS).size + MCP_DESTRUCTIVE_TOOLS.length).toBe(rustAllTools.length)
  })
})
