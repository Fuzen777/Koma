const STORAGE_KEY = "koma.templates.foldedSections"
const LAST_TEMPLATE_KEY = "koma.templates.last"

export const TEMPLATE_SECTIONS = ["tasks", "synced", "checks", "projects"] as const
export type TemplateSectionId = (typeof TEMPLATE_SECTIONS)[number]

/** The template last open, to open the tab on it again. */
export interface LastTemplate {
  section: TemplateSectionId
  id: string
  /** Set for a task or check template of one project. */
  projectUid?: string
}

export function parseLastTemplate(raw: string | null): LastTemplate | null {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<LastTemplate> | null
    const section = TEMPLATE_SECTIONS.find((id) => id === saved?.section)
    return section && typeof saved?.id === "string"
      ? {
          section,
          id: saved.id,
          ...(typeof saved.projectUid === "string" ? { projectUid: saved.projectUid } : {}),
        }
      : null
  } catch {
    return null
  }
}

export function loadLastTemplate(): LastTemplate | null {
  return parseLastTemplate(localStorage.getItem(LAST_TEMPLATE_KEY))
}

export function saveLastTemplate(last: LastTemplate): void {
  localStorage.setItem(LAST_TEMPLATE_KEY, JSON.stringify(last))
}

/** The sections of the Templates list left folded, kept on this PC. */
export function parseFoldedSections(raw: string | null): TemplateSectionId[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]")
    return Array.isArray(saved) ? TEMPLATE_SECTIONS.filter((id) => saved.includes(id)) : []
  } catch {
    return []
  }
}

export function loadFoldedSections(): TemplateSectionId[] {
  return parseFoldedSections(localStorage.getItem(STORAGE_KEY))
}

export function saveFoldedSections(sections: ReadonlyArray<TemplateSectionId>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sections))
}
