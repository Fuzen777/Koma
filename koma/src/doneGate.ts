/**
 * Review gate: moving a task to Done while a linked manual check has no human Passed run asks
 * first. It never blocks; the host component (mounted once in App) shows the question.
 */
export interface DoneGateRequest {
  taskId: string
  taskTitle: string
  checks: string[]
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
