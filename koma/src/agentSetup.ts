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
