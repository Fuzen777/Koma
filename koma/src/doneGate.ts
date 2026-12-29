import type { CheckSections } from "./bindings/CheckSections"

/**
 * Review gate: moving a task to Done while a linked manual check has no human Passed run asks
 * first. It never blocks; the host component (mounted once in App) shows the question, and can
 * record a human Passed run on each outstanding check before the move goes ahead.
 */
export interface DoneGateCheck {
  id: string
  title: string
  sections?: CheckSections | null
  steps: string
  expected: string
}

export interface DoneGateRequest {
  projectUid: string
  taskId: string
  taskTitle: string
  checks: DoneGateCheck[]
  /** Asks about closing an ongoing task instead, before any question about its checks. */
  isOngoing?: boolean
}

type DoneGateHandler = (request: DoneGateRequest) => Promise<boolean>

let handler: DoneGateHandler | null = null

export function setDoneGateHandler(next: DoneGateHandler | null): void {
  handler = next
}

/** Asks the mounted host; without one (tests, early startup) the move goes ahead. */
export function askDoneGate(request: DoneGateRequest): Promise<boolean> {
  return handler ? handler(request) : Promise.resolve(true)
}
