import type { AgentsMdAction } from "./bindings/AgentsMdAction"
import type { AgentsMdStatus } from "./bindings/AgentsMdStatus"

/** An existing Koma section that differs from the current one; a project without one isn't. */
export function isAgentsMdOutdated(action: AgentsMdAction | undefined): boolean {
  return action === "update" || action === "replace"
}

export function countOutdatedAgentsMd(statuses: ReadonlyArray<AgentsMdStatus>): number {
  return statuses.filter((status) => isAgentsMdOutdated(status.preview?.action)).length
}

/** Projects whose AGENTS.md could not be checked, as "Name: reason" lines. */
export function agentsMdErrors(statuses: ReadonlyArray<AgentsMdStatus>): string[] {
  return statuses
    .filter((status) => status.error)
    .map((status) => `${status.project_name}: ${status.error}`)
}
