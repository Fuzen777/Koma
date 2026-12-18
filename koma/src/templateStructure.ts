import type { Template } from "./bindings/Template"
import type { TemplateSection } from "./bindings/TemplateSection"

export type { TemplateSection }

export interface StructuredDescription {
  /** Content per template section, in template order. */
  sections: string[]
  /** Free-form text that fits no section: anything before the first heading and under unknown headings. */
  notes: string
}

export const NOTES_TITLE = "Notes"

const HEADING_PATTERN = /^(#{1,6})[ \t]+(.+?)[ \t#]*$/
const FENCE_PATTERN = /^\s*(```|~~~)/

interface HeadingBlock {
  heading: string | null
  title: string
  body: string
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase()
}

/** Splits Markdown into blocks at headings, ignoring `#` lines inside fenced code. */
function splitHeadingBlocks(markdown: string): HeadingBlock[] {
  const blocks: HeadingBlock[] = [{ heading: null, title: "", body: "" }]
  let insideFence = false
  const bodyLines: string[][] = [[]]
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (FENCE_PATTERN.test(line)) {
      insideFence = !insideFence
    }
    const match = insideFence ? null : HEADING_PATTERN.exec(line)
    if (match) {
      blocks.push({ heading: line.trim(), title: match[2].trim(), body: "" })
      bodyLines.push([])
    } else {
      bodyLines[bodyLines.length - 1].push(line)
    }
  }
  return blocks.map((block, index) => ({ ...block, body: bodyLines[index].join("\n").trim() }))
}

/** Template headings form the sections; a heading titled Notes is the template's own Notes area. */
export function templateSections(template: Pick<Template, "body">): TemplateSection[] {
  return splitHeadingBlocks(template.body)
    .filter((block): block is HeadingBlock & { heading: string } => block.heading !== null)
    .filter((block) => normalizeTitle(block.title) !== normalizeTitle(NOTES_TITLE))
    .map((block) => ({ heading: block.heading, title: block.title, starting_content: block.body }))
}

function notesHeading(template: Pick<Template, "body">): string {
  const ownNotes = splitHeadingBlocks(template.body).find(
    (block) => block.heading !== null && normalizeTitle(block.title) === normalizeTitle(NOTES_TITLE),
  )
  if (ownNotes?.heading) {
    return ownNotes.heading
  }
  const firstHeading = templateSections(template)[0]?.heading ?? "## "
  const level = /^#+/.exec(firstHeading)?.[0] ?? "##"
  return `${level} ${NOTES_TITLE}`
}

export function isStructuredTemplate(template: Template | null | undefined): template is Template {
  return Boolean(template?.enforce_structure) && templateSections(template as Template).length > 0
}

/** Fields for a new task: every section starts with the template's content. */
export function initialStructuredDescription(template: Pick<Template, "body">): StructuredDescription {
  return {
    sections: templateSections(template).map((section) => section.starting_content),
    notes: "",
  }
}

/**
 * Reads a stored description back into the template's fields. Sections missing from the description
 * come back empty; content under headings the template no longer has moves to Notes.
 */
export function parseStructuredDescription(
  template: Pick<Template, "body">,
  description: string,
): StructuredDescription {
  const sections = templateSections(template)
  const contents = sections.map(() => "")
  const filled = sections.map(() => false)
  const noteParts: string[] = []
  for (const block of splitHeadingBlocks(description)) {
    if (block.heading === null) {
      if (block.body) {
        noteParts.push(block.body)
      }
      continue
    }
    if (normalizeTitle(block.title) === normalizeTitle(NOTES_TITLE)) {
      if (block.body) {
        noteParts.push(block.body)
      }
      continue
    }
    const sectionIndex = sections.findIndex(
      (section, index) =>
        !filled[index] && normalizeTitle(section.title) === normalizeTitle(block.title),
    )
    if (sectionIndex >= 0) {
      contents[sectionIndex] = block.body
      filled[sectionIndex] = true
    } else {
      noteParts.push(block.body ? `${block.heading}\n\n${block.body}` : block.heading)
    }
  }
  return { sections: contents, notes: noteParts.join("\n\n") }
}

/** A section counts as empty when blank or still exactly the template's starting content. */
export function isSectionEmpty(content: string, section: TemplateSection): boolean {
  const trimmed = content.trim()
  return trimmed.length === 0 || (section.starting_content.length > 0 && trimmed === section.starting_content.trim())
}

/** Writes the fields back as plain Markdown; with Allow Empty Headers, empty sections are left out. */
export function serializeStructuredDescription(
  template: Pick<Template, "body" | "allow_empty_headers">,
  value: StructuredDescription,
): string {
  const sections = templateSections(template)
  const parts: string[] = []
  sections.forEach((section, index) => {
    const content = (value.sections[index] ?? "").trim()
    if (template.allow_empty_headers && isSectionEmpty(content, section)) {
      return
    }
    parts.push(content ? `${section.heading}\n\n${content}` : section.heading)
  })
  const notes = value.notes.trim()
  if (notes) {
    parts.push(`${notesHeading(template)}\n\n${notes}`)
  }
  return parts.length > 0 ? `${parts.join("\n\n")}\n` : ""
}

/** True when a description strays from its template: unknown headings, or missing sections when empty ones must stay. */
export function isOffTemplate(template: Template, description: string): boolean {
  const sections = templateSections(template)
  const known = new Set([...sections.map((section) => normalizeTitle(section.title)), normalizeTitle(NOTES_TITLE)])
  const present = new Set<string>()
  for (const block of splitHeadingBlocks(description)) {
    if (block.heading === null) {
      continue
    }
    const title = normalizeTitle(block.title)
    if (!known.has(title)) {
      return true
    }
    present.add(title)
  }
  if (template.allow_empty_headers || description.trim().length === 0) {
    return false
  }
  return sections.some((section) => !present.has(normalizeTitle(section.title)))
}

/** The template a task names, project templates winning over global ones like the core does. */
export function findTemplate(
  templateId: string | null | undefined,
  globalTemplates: ReadonlyArray<Template>,
  projectTemplates: ReadonlyArray<Template>,
): Template | null {
  if (!templateId) {
    return null
  }
  const wanted = templateId.toLowerCase()
  return (
    projectTemplates.find((template) => template.id.toLowerCase() === wanted) ??
    globalTemplates.find((template) => template.id.toLowerCase() === wanted) ??
    null
  )
}

/** Matching template for a task type (`default_type` first, then `id`), project templates winning. */
export function findTemplateForTaskType(
  taskType: string,
  globalTemplates: ReadonlyArray<Template>,
  projectTemplates: ReadonlyArray<Template>,
): Template | null {
  const wanted = taskType.toLowerCase()
  const byDefaultType = (templates: ReadonlyArray<Template>) =>
    templates.find((template) => template.default_type?.toLowerCase() === wanted)
  const byId = (templates: ReadonlyArray<Template>) =>
    templates.find((template) => template.id.toLowerCase() === wanted)
  return (
    byDefaultType(projectTemplates) ??
    byDefaultType(globalTemplates) ??
    byId(projectTemplates) ??
    byId(globalTemplates) ??
    null
  )
}

/**
 * Resolves a task's active template, ignoring a stored template whose `default_type` conflicts
 * with `taskType` (e.g. a concern accidentally stamped with `feature`) and falling back to the
 * matching template for `taskType`.
 */
export function resolveTaskTemplate(
  taskType: string,
  templateId: string | null | undefined,
  globalTemplates: ReadonlyArray<Template>,
  projectTemplates: ReadonlyArray<Template>,
): Template | null {
  const stored = findTemplate(templateId, globalTemplates, projectTemplates)
  if (!stored) {
    return null
  }
  if (stored.default_type && stored.default_type.toLowerCase() !== taskType.toLowerCase()) {
    return findTemplateForTaskType(taskType, globalTemplates, projectTemplates)
  }
  return stored
}

/** With Allow Empty Headers, removes blank or untouched template sections and keeps everything else as written. */
export function dropEmptySections(template: Template, description: string): string {
  if (!isStructuredTemplate(template) || !template.allow_empty_headers) {
    return description
  }
  const sections = templateSections(template)
  const parts: string[] = []
  for (const block of splitHeadingBlocks(description)) {
    if (block.heading === null) {
      if (block.body) {
        parts.push(block.body)
      }
      continue
    }
    const section = sections.find(
      (candidate) => normalizeTitle(candidate.title) === normalizeTitle(block.title),
    )
    if (section && isSectionEmpty(block.body, section)) {
      continue
    }
    parts.push(block.body ? `${block.heading}\n\n${block.body}` : block.heading)
  }
  return parts.length > 0 ? `${parts.join("\n\n")}\n` : ""
}
