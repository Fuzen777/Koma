import { describe, expect, it } from "vitest"
import {
  CLAUDE_CODE_ALLOW_SNIPPET,
  CLAUDE_CODE_MCP_COMMAND,
  CODEX_MCP_COMMAND,
  MCP_CLIENTS,
  MCP_CLIENT_GUIDES,
  MCP_CONFIG_SNIPPET,
  MCP_SETUP_PROMPT,
} from "./agentSetup"

describe("agentSetup snippets", () => {
  it("provides valid MCP client config for koma mcp", () => {
    const parsed = JSON.parse(MCP_CONFIG_SNIPPET) as {
      mcpServers: { koma: { command: string; args: string[] } }
    }
    expect(parsed.mcpServers.koma).toEqual({
      command: "koma",
      args: ["mcp"],
    })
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

  it("exposes client setup guides and a self-contained setup prompt", () => {
    expect(MCP_CLIENTS).toEqual(["claude_code", "antigravity", "codex", "cursor", "other"])
    expect(MCP_CLIENT_GUIDES.claude_code.cliCommand).toBe(CLAUDE_CODE_MCP_COMMAND)
    expect(MCP_CLIENT_GUIDES.codex.cliCommand).toBe(CODEX_MCP_COMMAND)
    for (const client of MCP_CLIENTS) {
      expect(MCP_CLIENT_GUIDES[client].showJson).toBe(true)
    }
    expect(MCP_SETUP_PROMPT).toContain("koma")
    expect(MCP_SETUP_PROMPT).toContain("mcp")
    expect(MCP_SETUP_PROMPT).toContain("koma_prime")
  })
})
