import type { RecordRunItemInput } from "./bindings/RecordRunItemInput"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { Template } from "./bindings/Template"
import { isStructuredTemplate, templateSections } from "./templateStructure"

/** What a follow-up starts with: the check it came from, its failed items with notes, the summary. */
export function buildFollowUpIntro(
  lead: string,
  itemResults: ReadonlyArray<RecordRunItemInput>,
  evidence: string,
): string {
  const failed = itemResults
    .filter((item) => item.status === "failed")
    .map((item) => {
      const label = item.header ? `${item.header}: ${item.text}` : item.text
      return item.note ? `- ${label}\n  > ${item.note.replace(/\n/g, "\n  > ")}` : `- ${label}`
    })
  return [lead, failed.join("\n"), evidence.trim()].filter(Boolean).join("\n\n")
}

/** Puts `intro` first in a template's body: in its first section when it is a structured form. */
export function withDescriptionIntro(
  template: Template | null | undefined,
  body: string,
  intro: string,
): string {
  const heading = isStructuredTemplate(template) ? templateSections(template)[0]?.heading : undefined
  const at = heading ? body.indexOf(heading) : -1
  if (!heading || at < 0) {
    return [intro, body.trim()].filter(Boolean).join("\n\n")
  }
  const start = at + heading.length
  const rest = body.slice(start).trimStart()
  return `${body.slice(0, start)}\n\n${intro}\n${rest ? `\n${rest}` : ""}`
}

/** One task becomes the follow-up's parent; several are only related to it. */
export function followUpLinks(taskIds: ReadonlyArray<string>): {
  parent: string | null
  related: string[]
} {
  return taskIds.length === 1
    ? { parent: taskIds[0], related: [] }
    : { parent: null, related: [...taskIds] }
}

/** The subproject every task is in, or null when they differ or have none. */
export function sharedSubproject(records: ReadonlyArray<TaskRecord>): string | null {
  const first = records[0]?.task.subproject ?? null
  return first && records.every((record) => record.task.subproject === first) ? first : null
}
