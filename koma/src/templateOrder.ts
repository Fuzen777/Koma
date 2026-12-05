import type { Template } from "./bindings/Template"
import { moveItemById } from "./listOrder"

/**
 * Templates offered for a project, in the user's order: global templates first (a project
 * template with the same ID takes the global one's place), then project-only templates.
 * Matches `Engine::list_templates`, so F1–F12 in New Task follow the Templates page order.
 */
export function mergeTemplates(
  globalTemplates: ReadonlyArray<Template>,
  projectTemplates: ReadonlyArray<Template>,
): Template[] {
  const projectById = new Map(projectTemplates.map((tmpl) => [tmpl.id.toLowerCase(), tmpl]))
  const merged = globalTemplates.map((tmpl) => projectById.get(tmpl.id.toLowerCase()) ?? tmpl)
  const globalIds = new Set(globalTemplates.map((tmpl) => tmpl.id.toLowerCase()))
  for (const tmpl of projectTemplates) {
    if (!globalIds.has(tmpl.id.toLowerCase())) {
      merged.push(tmpl)
    }
  }
  return merged
}

/** Moves the template `activeId` to the position of `overId`, or returns null if nothing moves. */
export function moveTemplate(
  templates: ReadonlyArray<Template>,
  activeId: string,
  overId: string,
): Template[] | null {
  return moveItemById(templates, activeId, overId)
}
