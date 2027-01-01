const STORAGE_KEY = "koma.templates.foldedSections"

export const TEMPLATE_SECTIONS = ["tasks", "synced", "checks"] as const
export type TemplateSectionId = (typeof TEMPLATE_SECTIONS)[number]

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
