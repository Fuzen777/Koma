import { describe, expect, it } from "vitest"
import type { TaskRecord } from "./bindings/TaskRecord"
import { findTaskRecord } from "./taskHover"

/**
 * Drift guard for DESIGN.md's Task References rule: every task reference renders through
 * `TaskReference` / `TaskId` (components/TaskReference.tsx), which carries the hover card.
 */
const sources = import.meta.glob<string>("./**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
})

const SHARED_MODULE = "./components/TaskReference.tsx"
const HOVER_CARD_MODULE = "./components/HoverPreviewCard.tsx"
/** Renders `@ID` mentions from Markdown HTML, so it reaches the hover card by delegation. */
const MENTION_DELEGATE = "./components/MarkdownBody.tsx"

/**
 * A JSX text expression that prints a task ID, e.g. `{record.task.id}` or `{blockerId}`.
 * Attribute values (`key={task.id}`) and template parts (`${task.id}`) are not matched.
 */
const RAW_TASK_ID =
  /(?<![=$\w])\{\s*[\w.?!]*?\b(?:task\.id|task_id|taskId|blockerId|relatedId|parentId|mention\.id|link\.id|preview\.id)\s*\}/g

function offenders(predicate: (path: string, source: string) => string[]): string[] {
  return Object.entries(sources).flatMap(([path, source]) => predicate(path, source))
}

describe("task reference drift guard", () => {
  it("scans the app's components and views", () => {
    expect(Object.keys(sources)).toContain(SHARED_MODULE)
    expect(Object.keys(sources).length).toBeGreaterThan(20)
  })

  it("prints task IDs only through TaskId", () => {
    const found = offenders((path, source) => {
      if (path === SHARED_MODULE || path === HOVER_CARD_MODULE) {
        return []
      }
      return source
        .split(/\r?\n/)
        .flatMap((line, index) =>
          [...line.matchAll(RAW_TASK_ID)].map((match) => `${path}:${index + 1} ${match[0]}`),
        )
    })
    expect(found, "Render task IDs with <TaskId> inside a <TaskReference>").toEqual([])
  })

  it("keeps the hover card inside the shared component", () => {
    const found = offenders((path, source) =>
      path !== SHARED_MODULE && /\bHoverPreviewCard\b/.test(source) && path !== HOVER_CARD_MODULE
        ? [path]
        : [],
    )
    expect(found, "Use TaskReference instead of mounting HoverPreviewCard").toEqual([])
  })

  it("limits low-level hover access to the shared component and the mention delegate", () => {
    const found = offenders((path, source) =>
      path !== SHARED_MODULE && path !== MENTION_DELEGATE && /\buseTaskHover\(/.test(source)
        ? [path]
        : [],
    )
    expect(found, "Use TaskReference instead of useTaskHover").toEqual([])
  })

  it("flags the patterns it is meant to catch", () => {
    const sample = [
      "<span>{rec.task.id}</span>",
      "<span>{blockerId}</span>",
      "<b>{item.record.task.id}</b>",
      '<li key={rec.task.id} aria-label={`${blockerId}`}>',
    ].join("\n")
    expect([...sample.matchAll(RAW_TASK_ID)].map((match) => match[0])).toEqual([
      "{rec.task.id}",
      "{blockerId}",
      "{item.record.task.id}",
    ])
  })
})

function makeRecord(id: string, projectUid: string, aliases: string[] = []): TaskRecord {
  return {
    project_uid: projectUid,
    task: { id, aliases },
  } as unknown as TaskRecord
}

describe("findTaskRecord", () => {
  const tasks = [
    makeRecord("KOMA-1", "p1", ["OLD-7"]),
    makeRecord("KOMA-2", "p1"),
    makeRecord("KOMA-2", "p2"),
  ]

  it("matches IDs and aliases without regard to case", () => {
    expect(findTaskRecord(tasks, "koma-1")?.task.id).toBe("KOMA-1")
    expect(findTaskRecord(tasks, " old-7 ")?.task.id).toBe("KOMA-1")
  })

  it("prefers the given project and falls back to the first match", () => {
    expect(findTaskRecord(tasks, "KOMA-2", "p2")?.project_uid).toBe("p2")
    expect(findTaskRecord(tasks, "KOMA-2", "p9")?.project_uid).toBe("p1")
  })

  it("returns null for unknown or empty IDs", () => {
    expect(findTaskRecord(tasks, "KOMA-99")).toBeNull()
    expect(findTaskRecord(tasks, "  ")).toBeNull()
  })
})

describe("referenced task chip truncation", () => {
  it("keeps TaskDrawer mention chips single-line with unbroken IDs and truncated titles", () => {
    const drawerSource = sources["./components/TaskDrawer.tsx"] ?? ""
    expect(drawerSource).toMatch(
      /mentions\.map\(\(mention\) => \([\s\S]*?max-w-full min-w-0[\s\S]*?shrink-0 whitespace-nowrap[\s\S]*?min-w-0 truncate/,
    )

    const modalSource = sources["./components/NewTaskModal.tsx"] ?? ""
    expect(modalSource).toMatch(/taskId=\{blockerId\}[\s\S]*?whitespace-nowrap/)
    expect(modalSource).toMatch(/taskId=\{relatedId\}[\s\S]*?whitespace-nowrap/)
  })
})
