import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { LabelDef } from "./bindings/LabelDef"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ProjectOverrides } from "./bindings/ProjectOverrides"
import type { StatusDef } from "./bindings/StatusDef"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaxonomyKind } from "./bindings/TaxonomyKind"
import type { TypeDef } from "./bindings/TypeDef"
import { moveItemById } from "./listOrder"
import { QUICK_WIN_LABEL } from "./taskUtils"

/**
 * Rows for the shared statuses/types/labels editor, and the edits it can make, for its three uses:
 * a legacy project (owns full lists), a project following the global configuration (only its own
 * additions, hidden items and On Board choices), and the global configuration itself (KOMA-061).
 */

export type TaxonomyTier = "builtin" | "global" | "project"

export interface TaxonomyRow {
  kind: TaxonomyKind
  id: string
  label: string
  color?: string
  ephemeral?: boolean
  group?: StatusGroup
  visibleOnBoard?: boolean
  /** Where the item comes from; undefined for a legacy project, whose lists are all its own. */
  tier?: TaxonomyTier
  canRename: boolean
  canChangeGroup: boolean
  canEditColor: boolean
  canDelete: boolean
  canHide: boolean
  canDrag: boolean
}

export type TaxonomyRows = Record<TaxonomyKind, TaxonomyRow[]>

export const TAXONOMY_KINDS: ReadonlyArray<TaxonomyKind> = ["status", "type", "label"]

export const STATUS_GROUPS: ReadonlyArray<StatusGroup> = [
  "triage",
  "pending",
  "active",
  "review",
  "done",
  "parked",
]

type AnyDef = StatusDef | TypeDef | LabelDef

const LIST_KEY = { status: "statuses", type: "types", label: "labels" } as const
const ADDED_KEY = { status: "added_statuses", type: "added_types", label: "added_labels" } as const
const HIDDEN_KEY = {
  status: "hidden_statuses",
  type: "hidden_types",
  label: "hidden_labels",
} as const

export const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const includesId = (list: ReadonlyArray<string> | undefined, id: string) =>
  (list ?? []).some((x) => sameId(x, id))
const kindKey = (kind: TaxonomyKind, id: string) => `${kind}:${id.toLowerCase()}`

export function slugifyId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `item-${Date.now()}`
  )
}

function listOf(source: { statuses: StatusDef[]; types: TypeDef[]; labels: LabelDef[] }, kind: TaxonomyKind): AnyDef[] {
  return source[LIST_KEY[kind]]
}

function toRow(kind: TaxonomyKind, def: AnyDef, flags: Omit<TaxonomyRow, "kind" | "id" | "label" | "color" | "ephemeral">): TaxonomyRow {
  const status = kind === "status" ? (def as StatusDef) : null
  const labelDef = kind === "label" ? (def as LabelDef) : null
  return {
    kind,
    id: def.id,
    label: def.label,
    color: def.color,
    ephemeral: labelDef?.ephemeral ? true : undefined,
    group: status?.group,
    visibleOnBoard: status?.visible_on_board,
    ...flags,
  }
}

function isBuiltin(builtin: GlobalTaxonomy, kind: TaxonomyKind, id: string): boolean {
  return listOf(builtin, kind).some((def) => sameId(def.id, id))
}

function isHiddenBuiltin(global: GlobalTaxonomy, kind: TaxonomyKind, id: string): boolean {
  return global.hidden_builtins.some((key) => key.toLowerCase() === kindKey(kind, id))
}

/** What projects inherit: the global lists without hidden built-ins. */
export function effectiveGlobal(global: GlobalTaxonomy, kind: TaxonomyKind): AnyDef[] {
  return listOf(global, kind).filter((def) => !isHiddenBuiltin(global, kind, def.id))
}

function emptyRows(): TaxonomyRows {
  return { status: [], type: [], label: [] }
}

// ---------------------------------------------------------------- legacy project

export function legacyRows(config: ProjectConfig, builtin?: GlobalTaxonomy): TaxonomyRows {
  const rows = emptyRows()
  for (const kind of TAXONOMY_KINDS) {
    const list = listOf(config, kind)
    rows[kind] = list.map((def) =>
      toRow(kind, def, {
        canRename: true,
        canChangeGroup: true,
        canEditColor: !builtin || !isBuiltin(builtin, kind, def.id),
        canDelete:
          !(kind === "label" && sameId(def.id, QUICK_WIN_LABEL)) &&
          (kind === "label" || list.length > 1),
        canHide: false,
        canDrag: true,
      }),
    )
  }
  return rows
}

// ---------------------------------------------------------------- following project

function overridesOf(config: ProjectConfig): ProjectOverrides {
  return (
    config.overrides ?? {
      generated: "",
      global_fingerprint: "",
    }
  )
}

function ownIds(config: ProjectConfig, kind: TaxonomyKind): string[] {
  return (overridesOf(config)[ADDED_KEY[kind]] ?? []).map((def: AnyDef) => def.id)
}

export function followingRows(
  config: ProjectConfig,
  global: GlobalTaxonomy,
  builtin: GlobalTaxonomy,
): { rows: TaxonomyRows; hidden: TaxonomyRows } {
  const rows = emptyRows()
  const hidden = emptyRows()
  const overrides = overridesOf(config)
  for (const kind of TAXONOMY_KINDS) {
    const own = ownIds(config, kind)
    rows[kind] = listOf(config, kind).map((def) => {
      const isOwn = includesId(own, def.id)
      return toRow(kind, def, {
        tier: isOwn ? "project" : isBuiltin(builtin, kind, def.id) ? "builtin" : "global",
        canRename: isOwn,
        canChangeGroup: isOwn,
        canEditColor: isOwn && !isBuiltin(builtin, kind, def.id),
        canDelete: isOwn,
        canHide: !isOwn,
        canDrag: isOwn,
      })
    })
    hidden[kind] = effectiveGlobal(global, kind)
      .filter((def) => includesId(overrides[HIDDEN_KEY[kind]], def.id))
      .map((def) =>
        toRow(kind, def, {
          tier: isBuiltin(builtin, kind, def.id) ? "builtin" : "global",
          canRename: false,
          canChangeGroup: false,
          canEditColor: false,
          canDelete: false,
          canHide: false,
          canDrag: false,
        }),
      )
  }
  return { rows, hidden }
}

function withOverrides(config: ProjectConfig, change: (o: ProjectOverrides) => ProjectOverrides): ProjectConfig {
  return { ...config, overrides: change({ ...overridesOf(config) }) }
}

/** A new item ID not used by the project, the global configuration or its hidden items. */
export function uniqueId(label: string, taken: ReadonlyArray<string>): string | null {
  const id = slugifyId(label)
  return taken.some((t) => sameId(t, id)) ? null : id
}

export const followingEdits = {
  add(config: ProjectConfig, global: GlobalTaxonomy, kind: TaxonomyKind, label: string, group?: StatusGroup): ProjectConfig | null {
    const taken = [...listOf(config, kind), ...listOf(global, kind)].map((def) => def.id)
    const id = uniqueId(label, taken)
    if (!id) {
      return null
    }
    const list = listOf(config, kind)
    const def: AnyDef =
      kind === "status"
        ? { id, label, group: group ?? "pending", visible_on_board: group !== "parked", order: 0 }
        : { id, label }
    return withOverrides(config, (o) => ({
      ...o,
      [ADDED_KEY[kind]]: [...(o[ADDED_KEY[kind]] ?? []), def],
      after: { ...(o.after ?? {}), [kindKey(kind, id)]: list[list.length - 1]?.id ?? "" },
    }))
  },

  update(config: ProjectConfig, kind: TaxonomyKind, id: string, change: Partial<StatusDef & LabelDef>): ProjectConfig {
    return withOverrides(config, (o) => ({
      ...o,
      [ADDED_KEY[kind]]: (o[ADDED_KEY[kind]] ?? []).map((def: AnyDef) =>
        sameId(def.id, id) ? { ...def, ...change } : def,
      ),
    }))
  },

  remove(config: ProjectConfig, kind: TaxonomyKind, id: string): ProjectConfig {
    return withOverrides(config, (o) => {
      const after = { ...(o.after ?? {}) }
      delete after[kindKey(kind, id)]
      return {
        ...o,
        [ADDED_KEY[kind]]: (o[ADDED_KEY[kind]] ?? []).filter((def: AnyDef) => !sameId(def.id, id)),
        after,
      }
    })
  },

  setHidden(config: ProjectConfig, kind: TaxonomyKind, id: string, hide: boolean): ProjectConfig {
    return withOverrides(config, (o) => {
      const current = (o[HIDDEN_KEY[kind]] ?? []).filter((x) => !sameId(x, id))
      const board = { ...(o.board ?? {}) }
      if (hide && kind === "status") {
        delete board[id]
      }
      return { ...o, [HIDDEN_KEY[kind]]: hide ? [...current, id] : current, board }
    })
  },

  setBoard(config: ProjectConfig, id: string, visible: boolean): ProjectConfig {
    if (includesId(ownIds(config, "status"), id)) {
      return followingEdits.update(config, "status", id, { visible_on_board: visible })
    }
    return withOverrides(config, (o) => ({ ...o, board: { ...(o.board ?? {}), [id]: visible } }))
  },

  /** Moves one of the project's own items; it is then anchored after the item now before it. */
  move(config: ProjectConfig, kind: TaxonomyKind, activeId: string, overId: string): ProjectConfig | null {
    const moved = moveItemById(listOf(config, kind), activeId, overId)
    if (!moved) {
      return null
    }
    const index = moved.findIndex((def) => sameId(def.id, activeId))
    const anchor = index > 0 ? moved[index - 1].id : ""
    return withOverrides(config, (o) => ({
      ...o,
      after: { ...(o.after ?? {}), [kindKey(kind, activeId)]: anchor },
    }))
  },
}

// ---------------------------------------------------------------- global configuration

export function globalRows(
  global: GlobalTaxonomy,
  builtin: GlobalTaxonomy,
): { rows: TaxonomyRows; hidden: TaxonomyRows } {
  const rows = emptyRows()
  const hidden = emptyRows()
  for (const kind of TAXONOMY_KINDS) {
    for (const def of listOf(global, kind)) {
      const isBuilt = isBuiltin(builtin, kind, def.id)
      const row = toRow(kind, def, {
        tier: isBuilt ? "builtin" : "global",
        canRename: !isBuilt,
        canChangeGroup: !isBuilt,
        canEditColor: !isBuilt,
        canDelete: !isBuilt,
        canHide: isBuilt,
        canDrag: true,
      })
      if (isHiddenBuiltin(global, kind, def.id)) {
        hidden[kind].push({ ...row, canHide: false, canDrag: false })
      } else {
        rows[kind].push(row)
      }
    }
  }
  return { rows, hidden }
}

function setGlobalList(global: GlobalTaxonomy, kind: TaxonomyKind, list: AnyDef[]): GlobalTaxonomy {
  return { ...global, [LIST_KEY[kind]]: list }
}

export const globalEdits = {
  add(global: GlobalTaxonomy, kind: TaxonomyKind, label: string, group?: StatusGroup): GlobalTaxonomy | null {
    const id = uniqueId(label, listOf(global, kind).map((def) => def.id))
    if (!id) {
      return null
    }
    const def: AnyDef =
      kind === "status"
        ? { id, label, group: group ?? "pending", visible_on_board: group !== "parked", order: 0 }
        : { id, label }
    return renumber(setGlobalList(global, kind, [...listOf(global, kind), def]))
  },

  update(global: GlobalTaxonomy, kind: TaxonomyKind, id: string, change: Partial<StatusDef & LabelDef>): GlobalTaxonomy {
    return setGlobalList(
      global,
      kind,
      listOf(global, kind).map((def) => (sameId(def.id, id) ? { ...def, ...change } : def)),
    )
  },

  remove(global: GlobalTaxonomy, kind: TaxonomyKind, id: string): GlobalTaxonomy {
    return renumber(setGlobalList(global, kind, listOf(global, kind).filter((def) => !sameId(def.id, id))))
  },

  setHidden(global: GlobalTaxonomy, kind: TaxonomyKind, id: string, hide: boolean): GlobalTaxonomy {
    const key = kindKey(kind, id)
    const rest = global.hidden_builtins.filter((k) => k.toLowerCase() !== key)
    return { ...global, hidden_builtins: hide ? [...rest, key] : rest }
  },

  move(global: GlobalTaxonomy, kind: TaxonomyKind, activeId: string, overId: string): GlobalTaxonomy | null {
    const moved = moveItemById(listOf(global, kind), activeId, overId)
    return moved ? renumber(setGlobalList(global, kind, moved)) : null
  },
}

function renumber(global: GlobalTaxonomy): GlobalTaxonomy {
  return { ...global, statuses: global.statuses.map((s, order) => ({ ...s, order })) }
}

// ---------------------------------------------------------------- legacy edits

function setConfigList(config: ProjectConfig, kind: TaxonomyKind, list: AnyDef[]): ProjectConfig {
  return { ...config, [LIST_KEY[kind]]: list }
}

export const legacyEdits = {
  add(config: ProjectConfig, kind: TaxonomyKind, label: string, group?: StatusGroup): ProjectConfig | null {
    const id = uniqueId(label, listOf(config, kind).map((def) => def.id))
    if (!id) {
      return null
    }
    const list = listOf(config, kind)
    const def: AnyDef =
      kind === "status"
        ? { id, label, group: group ?? "pending", visible_on_board: group !== "parked", order: list.length }
        : { id, label }
    return setConfigList(config, kind, [...list, def])
  },

  update(config: ProjectConfig, kind: TaxonomyKind, id: string, change: Partial<StatusDef & LabelDef>): ProjectConfig {
    return setConfigList(
      config,
      kind,
      listOf(config, kind).map((def) => (sameId(def.id, id) ? { ...def, ...change } : def)),
    )
  },

  remove(config: ProjectConfig, kind: TaxonomyKind, id: string): ProjectConfig {
    return setConfigList(config, kind, listOf(config, kind).filter((def) => !sameId(def.id, id)))
  },

  move(config: ProjectConfig, kind: TaxonomyKind, activeId: string, overId: string): ProjectConfig | null {
    const moved = moveItemById(listOf(config, kind), activeId, overId)
    return moved ? setConfigList(config, kind, moved) : null
  },
}

/** Stand-in while settings load; nothing is inherited from it. */
export const EMPTY_TAXONOMY: GlobalTaxonomy = {
  statuses: [],
  types: [],
  labels: [],
  hidden_builtins: [],
}
