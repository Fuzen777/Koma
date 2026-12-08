import { describe, expect, it } from "vitest"
import { CLAUDE_CODE_ALLOW_SNIPPET, MCP_CONFIG_SNIPPET } from "./agentSetup"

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
})
