import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"

/** Type ID marking a task as a concern: an observation to watch, not work to do. */
export const CONCERN_TYPE_ID = "concern"

/** Sections of a concern's description, in order. */
export const CONCERN_SECTIONS = ["Observation", "Why It Matters", "Trigger to Act"] as const

export function isConcern(record: TaskRecord): boolean {
  return record.task.type.toLowerCase() === CONCERN_TYPE_ID
}

export function hasConcernType(config: ProjectConfig): boolean {
  return config.types.some((t) => t.id.toLowerCase() === CONCERN_TYPE_ID)
}

/** The project as the board sees it: without the Concern type, unless it is the only type. */
export function withoutConcernType(project: ProjectSummary): ProjectSummary {
  const types = project.config.types.filter((t) => t.id.toLowerCase() !== CONCERN_TYPE_ID)
  if (types.length === project.config.types.length || types.length === 0) {
    return project
  }
  return { ...project, config: { ...project.config, types } }
}

/** Builds a concern's Markdown description from its three sections, honoring Allow Empty Headers. */
export function buildConcernDescription(
  sections: ReadonlyArray<string>,
  allowEmptyHeaders = true,
): string {
  const trimmed = CONCERN_SECTIONS.map((heading, index) => ({
    heading,
    body: (sections[index] ?? "").trim(),
  }))
  if (allowEmptyHeaders) {
    return trimmed
      .filter(({ body }) => body.length > 0)
      .map(({ heading, body }) => `## ${heading}\n\n${body}`)
      .join("\n\n")
  }
  if (trimmed.every(({ body }) => body.length === 0)) {
    return ""
  }
  return trimmed
    .map(({ heading, body }) => (body.length > 0 ? `## ${heading}\n\n${body}` : `## ${heading}`))
    .join("\n\n")
}

/** First line of text under a `## heading` in Markdown, if any. */
export function sectionFirstLine(markdown: string, heading: string): string | null {
  const lines = markdown.split(/\r?\n/)
  const start = lines.findIndex(
    (line) => line.replace(/^#+\s*/, "").trim().toLowerCase() === heading.toLowerCase() &&
      line.trimStart().startsWith("#"),
  )
  if (start < 0) {
    return null
  }
  for (const line of lines.slice(start + 1)) {
    if (line.trimStart().startsWith("#")) {
      return null
    }
    if (line.trim()) {
      return line.trim()
    }
  }
  return null
}

/** Type for a task created from a concern: Task when it exists, else the first other type. */
export function followUpTypeFor(config: ProjectConfig): string {
  const others = config.types.filter((t) => t.id.toLowerCase() !== CONCERN_TYPE_ID)
  return (others.find((t) => t.id.toLowerCase() === "task") ?? others[0] ?? config.types[0]).id
}
