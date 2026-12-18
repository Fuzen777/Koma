import { describe, expect, it } from "vitest"
import type { Template } from "./bindings/Template"
import {
  dropEmptySections,
  findTemplateForTaskType,
  initialStructuredDescription,
  isOffTemplate,
  isStructuredTemplate,
  parseStructuredDescription,
  resolveTaskTemplate,
  serializeStructuredDescription,
  templateSections,
} from "./templateStructure"

function structured(body: string, allowEmptyHeaders: boolean): Template {
  return {
    id: "bug",
    name: "Bug",
    title_prefix: null,
    default_type: null,
    default_status: null,
    default_priority: null,
    default_labels: [],
    body,
    enforce_structure: true,
    allow_empty_headers: allowEmptyHeaders,
  }
}

const BODY = "## Steps\n1. \n\n## Expected\n\n## Actual\n"

describe("templateStructure", () => {
  it("reads sections from headings, skipping Notes and fenced code", () => {
    const template = structured("## Steps\n```\n# code\n```\n## Notes\nx\n### Expected\n", false)
    expect(templateSections(template).map((section) => section.title)).toEqual(["Steps", "Expected"])
    expect(isStructuredTemplate(template)).toBe(true)
    expect(isStructuredTemplate({ ...template, enforce_structure: false })).toBe(false)
    expect(isStructuredTemplate(structured("No headings", false))).toBe(false)
  })

  it("starts new tasks with the template's content", () => {
    expect(initialStructuredDescription(structured(BODY, false))).toEqual({
      sections: ["1.", "", ""],
      notes: "",
    })
  })

  it("restores missing sections empty and moves unknown ones to Notes", () => {
    const parsed = parseStructuredDescription(
      structured(BODY, true),
      "Intro\n\n## Expected\nWorks\n\n## Old\nGone\n\n## Notes\nMore",
    )
    expect(parsed.sections).toEqual(["", "Works", ""])
    expect(parsed.notes).toBe("Intro\n\n## Old\n\nGone\n\nMore")
  })

  it("leaves out empty and untouched sections only with Allow Empty Headers", () => {
    const value = { sections: ["1.", "Works", ""], notes: "Extra" }
    expect(serializeStructuredDescription(structured(BODY, true), value)).toBe(
      "## Expected\n\nWorks\n\n## Notes\n\nExtra\n",
    )
    expect(serializeStructuredDescription(structured(BODY, false), value)).toBe(
      "## Steps\n\n1.\n\n## Expected\n\nWorks\n\n## Actual\n\n## Notes\n\nExtra\n",
    )
  })

  it("round-trips a serialized description", () => {
    const template = structured(BODY, true)
    const value = { sections: ["Open it", "", "Crash"], notes: "" }
    const markdown = serializeStructuredDescription(template, value)
    expect(parseStructuredDescription(template, markdown)).toEqual(value)
  })

  it("flags unknown headings, and missing sections when empty ones must stay", () => {
    expect(isOffTemplate(structured(BODY, true), "## Steps\nA\n\n## Extra\nB")).toBe(true)
    expect(isOffTemplate(structured(BODY, true), "## Steps\nA")).toBe(false)
    expect(isOffTemplate(structured(BODY, false), "## Steps\nA")).toBe(true)
    expect(isOffTemplate(structured(BODY, false), "")).toBe(false)
  })

  it("drops only empty template sections, like the core", () => {
    expect(
      dropEmptySections(structured(BODY, true), "## Steps\n1.\n\n## Actual\nCrash\n\n## Extra\nKept"),
    ).toBe("## Actual\n\nCrash\n\n## Extra\n\nKept\n")
    expect(dropEmptySections(structured(BODY, false), "## Steps\n1.")).toBe("## Steps\n1.")
  })

  it("matches templates by task type and ignores conflicting stored templates", () => {
    const globalFeature: Template = {
      ...structured("## Goal\n\n## Behavior\n", true),
      id: "feature",
      name: "Feature",
      default_type: "feature",
    }
    const globalConcern: Template = {
      ...structured("## Observation\n\n## Why It Matters\n\n## Trigger to Act\n", true),
      id: "concern",
      name: "Concern",
      default_type: "concern",
    }
    const projectConcern: Template = {
      ...globalConcern,
      id: "project-concern",
      name: "Project Concern",
    }

    expect(
      findTemplateForTaskType("concern", [globalFeature, globalConcern], [projectConcern])?.id,
    ).toBe("project-concern")
    expect(findTemplateForTaskType("concern", [globalFeature, globalConcern], [])?.id).toBe(
      "concern",
    )
    expect(findTemplateForTaskType("spike", [globalFeature, globalConcern], [])).toBeNull()

    expect(resolveTaskTemplate("concern", null, [globalFeature, globalConcern], [])).toBeNull()
    expect(
      resolveTaskTemplate("concern", "feature", [globalFeature, globalConcern], [])?.id,
    ).toBe("concern")
    expect(
      resolveTaskTemplate("feature", "feature", [globalFeature, globalConcern], [])?.id,
    ).toBe("feature")
  })
})
