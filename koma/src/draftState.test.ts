import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { Template } from "./bindings/Template"
import {
  PRIORITY_STEPS,
  applyTemplateToNewTaskDraft,
  buildInitialNewTaskDraft,
  clampPriority,
  createDrawerDescriptionState,
  evaluateTemplateSwitch,
  nextPriorityFromKey,
  reconcileExternalDescription,
  resolveConflictLoadExternal,
  resolveConflictOverwriteMine,
  stepTabIndex,
} from "./draftState"

const tabIndexSources = import.meta.glob<string>(
  [
    "./components/PrioritySlider.tsx",
    "./components/TaskPicker.tsx",
    "./components/NewTaskModal.tsx",
    "./components/LinkedTaskRow.tsx",
  ],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
)

const SAMPLE_TEMPLATES: Template[] = [
  {
    id: "bug-report",
    name: "Bug Report",
    title_prefix: "[Bug] ",
    default_type: "bug",
    default_status: "triage",
    default_priority: 8,
    default_labels: ["quick-win"],
    body: "## Repro\n1. Step",
  },
  {
    id: "feature-spec",
    name: "Feature Spec",
    title_prefix: null,
    default_type: "feature",
    default_status: "pending",
    default_priority: 6,
    default_labels: [],
    body: "## Proposal\n- Detail",
  },
]

const SAMPLE_PROJECT: ProjectSummary = {
  uid: "proj-koto",
  path: "C:\\Kotodama",
  name: "Kotodama",
  prefix: "KOTO",
  next_id: 2,
  is_pinned: false,
  is_archived: false,
  subproject_counts: [],
  last_activity: null,
  open_last_activity: null,
  triage_last_activity: null,
  pending_last_activity: null,
  active_last_activity: null,
  review_last_activity: null,
  inheritance: "legacy",
  last_branch: "main",
  open_count: 1,
  review_count: 0,
  triage_count: 1,
  pending_count: 0,
  active_count: 0,
  agent_ready_count: 0,
  agent_unready_count: 0,
  divergence_count: 0,
  config: {
    schema_version: 1,
    name: "Kotodama",
    prefix: "KOTO",
    next_id: 2,
    default_template: "bug-report",
    types: [
      { id: "bug", label: "Bug" },
      { id: "feature", label: "Feature" },
    ],
    statuses: [
      { id: "triage", label: "Triage", group: "triage", visible_on_board: true, order: 0 },
      { id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 1 },
    ],
    labels: [],
    templates: [],
  },
}

describe("draftState", () => {
  it("falls back to the global default template only when the project has none", () => {
    const noDefault = {
      ...SAMPLE_PROJECT,
      config: { ...SAMPLE_PROJECT.config, default_template: null },
    }
    const globalDraft = buildInitialNewTaskDraft(noDefault, SAMPLE_TEMPLATES, null, "feature-spec")
    expect(globalDraft.templateId).toBe("feature-spec")
    const ownDraft = buildInitialNewTaskDraft(SAMPLE_PROJECT, SAMPLE_TEMPLATES, null, "feature-spec")
    expect(ownDraft.templateId).toBe("bug-report")
  })

  it("exposes 1-10 stepped priority values and clamps out-of-range numbers", () => {
    expect(PRIORITY_STEPS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(clampPriority(0)).toBe(1)
    expect(clampPriority(15)).toBe(10)
    expect(clampPriority(7.4)).toBe(7)
  })

  it("protects dirty NewTaskModal description when switching templates", () => {
    const initial = buildInitialNewTaskDraft(SAMPLE_PROJECT, SAMPLE_TEMPLATES)
    expect(initial.templateId).toBe("bug-report")
    expect(initial.priority).toBe(8)
    expect(initial.description).toBe("## Repro\n1. Step")

    // Switching while description still matches untouched template body applies immediately
    const cleanSwitch = evaluateTemplateSwitch(initial, SAMPLE_TEMPLATES[1])
    expect(cleanSwitch.kind).toBe("apply")

    // Once edited by hand, switching triggers confirmation before overwriting
    const edited = { ...initial, description: "My custom crash notes" }
    const dirtySwitch = evaluateTemplateSwitch(edited, SAMPLE_TEMPLATES[1])
    expect(dirtySwitch).toEqual({ kind: "confirm", pendingTemplateId: "feature-spec" })

    const forced = evaluateTemplateSwitch(edited, SAMPLE_TEMPLATES[1], true)
    expect(forced.kind).toBe("apply")
    if (forced.kind === "apply") {
      expect(forced.nextDraft.description).toBe("## Proposal\n- Detail")
    }
  })

  it("keeps edited text without asking when the next template has an empty description", () => {
    const initial = buildInitialNewTaskDraft(SAMPLE_PROJECT, SAMPLE_TEMPLATES)
    const edited = { ...initial, description: "My custom crash notes" }
    const emptyBodyTemplate: Template = { ...SAMPLE_TEMPLATES[1], id: "blank", body: "  " }

    const decision = evaluateTemplateSwitch(edited, emptyBodyTemplate)
    expect(decision.kind).toBe("apply")
    if (decision.kind === "apply") {
      expect(decision.nextDraft.description).toBe("My custom crash notes")
      expect(decision.nextDraft.templateId).toBe("blank")
      expect(decision.nextDraft.taskType).toBe("feature")
    }

    const noTemplate = evaluateTemplateSwitch(edited, null)
    expect(noTemplate.kind).toBe("apply")
    if (noTemplate.kind === "apply") {
      expect(noTemplate.nextDraft.description).toBe("My custom crash notes")
    }
  })

  it("preserves user draft on focus-safe TaskDrawer conflict when external watcher updates description", () => {
    let state = createDrawerDescriptionState("Initial text")
    state = { ...state, isFocused: true, localText: "Human typing mid-sentence" }

    const conflicted = reconcileExternalDescription(state, "Agent added verification summary")
    expect(conflicted.localText).toBe("Human typing mid-sentence")
    expect(conflicted.externalConflict).toBe("Agent added verification summary")

    const keptMine = resolveConflictOverwriteMine(conflicted)
    expect(keptMine.localText).toBe("Human typing mid-sentence")
    expect(keptMine.externalConflict).toBeNull()

    const loadedExternal = resolveConflictLoadExternal(conflicted)
    expect(loadedExternal.localText).toBe("Agent added verification summary")
    expect(loadedExternal.savedText).toBe("Agent added verification summary")
    expect(loadedExternal.externalConflict).toBeNull()
  })

  it("matches preferredTypeId to a template on initial open while keeping explicit templates first", () => {
    const projectBugTemplate: Template = {
      id: "proj-bug",
      name: "Project Bug",
      title_prefix: null,
      default_type: "bug",
      default_status: null,
      default_priority: 7,
      default_labels: [],
      body: "## Project Bug",
    }
    const mergedTemplates = [...SAMPLE_TEMPLATES, projectBugTemplate]
    const withProjectTemplate = {
      ...SAMPLE_PROJECT,
      config: {
        ...SAMPLE_PROJECT.config,
        default_template: null,
        templates: [projectBugTemplate],
      },
    }

    const fromBugColumn = buildInitialNewTaskDraft(
      withProjectTemplate,
      mergedTemplates,
      null,
      "feature-spec",
      null,
      "bug",
    )
    expect(fromBugColumn.templateId).toBe("proj-bug")

    const withExplicitFollowUp = buildInitialNewTaskDraft(
      withProjectTemplate,
      mergedTemplates,
      "feature-spec",
      null,
      null,
      "bug",
    )
    expect(withExplicitFollowUp.templateId).toBe("feature-spec")
  })

  it("syncs Type on template switch unless manually overridden and leaves Type intact when default_type is unset", () => {
    const blankTemplate: Template = {
      id: "blank",
      name: "Blank",
      title_prefix: null,
      default_type: null,
      default_status: null,
      default_priority: null,
      default_labels: [],
      body: "",
    }
    const initial = buildInitialNewTaskDraft(
      SAMPLE_PROJECT,
      SAMPLE_TEMPLATES,
      null,
      null,
      null,
      "bug",
    )
    expect(initial.taskType).toBe("bug")

    // Switching template without manual type override updates taskType.
    const autoSwitched = evaluateTemplateSwitch(initial, SAMPLE_TEMPLATES[1], false, false)
    expect(autoSwitched.kind).toBe("apply")
    if (autoSwitched.kind === "apply") {
      expect(autoSwitched.nextDraft.taskType).toBe("feature")

      // Switching to a template without default_type keeps the current taskType.
      const unsetSwitched = evaluateTemplateSwitch(autoSwitched.nextDraft, blankTemplate, false, false)
      expect(unsetSwitched.kind).toBe("apply")
      if (unsetSwitched.kind === "apply") {
        expect(unsetSwitched.nextDraft.taskType).toBe("feature")
      }
    }

    // Once user manually sets Type, switching template preserves that choice.
    const manualChoice = { ...initial, taskType: "task" }
    const keptManual = evaluateTemplateSwitch(manualChoice, SAMPLE_TEMPLATES[1], false, true)
    expect(keptManual.kind).toBe("apply")
    if (keptManual.kind === "apply") {
      expect(keptManual.nextDraft.taskType).toBe("task")
    }
  })

  it("preserves active folder or manual subproject across template switches", () => {
    const templateWithSubproject: Template = {
      ...SAMPLE_TEMPLATES[1],
      id: "desktop-feature",
      default_subproject: "desktop",
    }
    const base = buildInitialNewTaskDraft(SAMPLE_PROJECT, SAMPLE_TEMPLATES)

    // Without preserveSubproject, switching adopts the target template's default_subproject.
    const adopted = applyTemplateToNewTaskDraft(base, templateWithSubproject, true, false, false)
    expect(adopted.subproject).toBe("desktop")

    // With preserveSubproject (folder override or manual pick), switching keeps the draft subproject.
    const inAndroidFolder = { ...base, subproject: "android" }
    const preservedDirect = applyTemplateToNewTaskDraft(
      inAndroidFolder,
      templateWithSubproject,
      true,
      false,
      true,
    )
    expect(preservedDirect.subproject).toBe("android")

    const preservedSwitch = evaluateTemplateSwitch(
      inAndroidFolder,
      templateWithSubproject,
      false,
      false,
      true,
    )
    expect(preservedSwitch.kind).toBe("apply")
    if (preservedSwitch.kind === "apply") {
      expect(preservedSwitch.nextDraft.subproject).toBe("android")
    }
  })

  it("uses roving tabIndex and clamped arrow stepping on PrioritySlider and excludes inline helpers from Tab", () => {
    const tabStops = PRIORITY_STEPS.map((step) => stepTabIndex(step, 5))
    expect(tabStops.filter((tabIndex) => tabIndex === 0)).toHaveLength(1)
    expect(tabStops[4]).toBe(0)
    expect(tabStops.filter((tabIndex) => tabIndex === -1)).toHaveLength(9)

    expect(nextPriorityFromKey("ArrowLeft", 1)).toBe(1)
    expect(nextPriorityFromKey("ArrowDown", 5)).toBe(4)
    expect(nextPriorityFromKey("ArrowRight", 5)).toBe(6)
    expect(nextPriorityFromKey("ArrowUp", 10)).toBe(10)
    expect(nextPriorityFromKey("Tab", 5)).toBeNull()

    const sliderSource = tabIndexSources["./components/PrioritySlider.tsx"] ?? ""
    expect(sliderSource).toContain("tabIndex={stepTabIndex(step, safeValue)}")
    expect(sliderSource).toContain("buttonRefs.current[next - 1]?.focus()")

    const pickerSource = tabIndexSources["./components/TaskPicker.tsx"] ?? ""
    expect(pickerSource).toMatch(/aria-label=\{strings\.taskPicker\.clear\}[\s\S]*?tabIndex=\{-1\}|tabIndex=\{-1\}[\s\S]*?aria-label=\{strings\.taskPicker\.clear\}/)
    expect(pickerSource).toMatch(/tabIndex=\{-1\}[\s\S]*?aria-pressed=\{showAllProjects\}/)

    const modalSource = tabIndexSources["./components/NewTaskModal.tsx"] ?? ""
    expect(modalSource).toMatch(/tabIndex=\{-1\}[\s\S]*?blockerId/)
    expect(modalSource).toMatch(/tabIndex=\{-1\}[\s\S]*?relatedId/)

    const linkedRowSource = tabIndexSources["./components/LinkedTaskRow.tsx"] ?? ""
    expect(linkedRowSource).toMatch(/tabIndex=\{-1\}[\s\S]*?strings\.actions\.dismiss/)
  })
})
