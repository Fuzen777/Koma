import { compareVersions, parseChangelog, type ChangelogRelease } from "@fuzen/ui/core"
import type { ChangelogItem } from "./bindings/ChangelogItem"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ReleaseCluster } from "./bindings/ReleaseCluster"
import type { ReleaseKind } from "./bindings/ReleaseKind"
import type { TaskRecord } from "./bindings/TaskRecord"
import { matchesSubprojectFilter } from "./subprojects"

export type ChangelogRangeMode = "since-last-publish" | "since-version" | "since-date" | "all"

export interface ChangelogCategoryGroup {
  key: string
  heading: string
  tasks: TaskRecord[]
}

export interface ChangelogVersionGroup {
  version: string
  date: string | null
  categories: ChangelogCategoryGroup[]
  count: number
}

export function isIncludedInChangelog(record: TaskRecord): boolean {
  return record.task.include_in_changelog !== false
}

function isBreakingTask(record: TaskRecord): boolean {
  return record.task.labels.some((label) => label.toLowerCase() === "breaking-change")
}

export function changelogCategoryKey(record: TaskRecord): string {
  return isBreakingTask(record) ? "breaking-change" : record.task.type
}

export function changelogCategoryHeading(config: ProjectConfig, key: string): string {
  const lower = key.toLowerCase()
  if (lower === "feature") return "Features"
  if (lower === "improvement") return "Improved"
  if (lower === "bug") return "Fixed"
  if (lower === "breaking-change") return "Breaking"
  return config.types.find((t) => t.id.toLowerCase() === lower)?.label ?? key
}

function categoryRank(config: ProjectConfig, key: string): number {
  const lower = key.toLowerCase()
  if (lower === "feature") return 0
  if (lower === "improvement") return 1
  if (lower === "bug") return 2
  if (lower === "breaking-change") return 3
  const idx = config.types.findIndex((t) => t.id.toLowerCase() === lower)
  return 4 + (idx === -1 ? 999 : idx)
}

export interface GroupChangelogTasksOptions {
  tasks: ReadonlyArray<TaskRecord>
  config: ProjectConfig
  currentVersion: string | null
  lastPublishAt: string | null
  mode: "release-notes" | "dev-ledger"
  rangeMode: ChangelogRangeMode
  sinceVersion: string
  sinceDate: string
  search: string
  subprojectFilter: string | null
  includeReview: boolean
  showMissingEntry: boolean
}

/** Filters and groups tasks by version (newest first) and canonical `@fuzen/ui` category. */
export function groupChangelogTasks(options: GroupChangelogTasksOptions): ChangelogVersionGroup[] {
  const {
    tasks,
    config,
    currentVersion,
    lastPublishAt,
    mode,
    rangeMode,
    sinceVersion,
    sinceDate,
    search,
    subprojectFilter,
    includeReview,
    showMissingEntry,
  } = options
  const q = search.trim().toLowerCase()
  const vFilter = sinceVersion.trim()
  const dFilter = sinceDate.trim()
  const fallbackVersion = currentVersion?.trim() || "Unversioned"

  const filtered = tasks.filter((rec) => {
    if (mode === "dev-ledger") {
      if (rec.status_group !== "done") return false
    } else {
      const eligibleStatus =
        rec.status_group === "done" || (includeReview && rec.status_group === "review")
      if (!eligibleStatus) return false
      const hasEntry = (rec.task.changelog_entry ?? "").trim().length > 0
      if (!hasEntry && !showMissingEntry) return false
      if (!hasEntry && rec.status_group !== "done") return false
    }

    if (subprojectFilter && !matchesSubprojectFilter(rec.task.subproject, subprojectFilter)) {
      return false
    }

    if (q) {
      const hay = [
        rec.task.id,
        rec.task.title,
        rec.task.changelog_entry ?? "",
        rec.task.type,
        rec.task.subproject ?? "",
      ]
        .join(" ")
        .toLowerCase()
      if (!hay.includes(q)) return false
    }

    if (rec.status_group === "review") {
      return true
    }

    if (rangeMode === "since-last-publish" && lastPublishAt && mode === "release-notes") {
      return (rec.task.closed_at ?? "") > lastPublishAt
    }
    if (rangeMode === "since-version" && vFilter) {
      const doneVersion = rec.task.done_version?.trim()
      return Boolean(doneVersion) && compareVersions(doneVersion!, vFilter) > 0
    }
    if (rangeMode === "since-date" && dFilter) {
      const closedDate = (rec.task.closed_at ?? "").slice(0, 10)
      return closedDate >= dFilter.slice(0, 10)
    }
    return true
  })

  const byVersion = new Map<string, TaskRecord[]>()
  for (const rec of filtered) {
    const version =
      rec.status_group === "review"
        ? fallbackVersion
        : rec.task.done_version?.trim() || (mode === "dev-ledger" ? "Unversioned" : fallbackVersion)
    const list = byVersion.get(version) ?? []
    list.push(rec)
    byVersion.set(version, list)
  }

  const versions = [...byVersion.keys()].sort((a, b) => {
    if (a === "Unversioned" && b !== "Unversioned") return 1
    if (b === "Unversioned" && a !== "Unversioned") return -1
    if (currentVersion && a === currentVersion && b !== currentVersion) return -1
    if (currentVersion && b === currentVersion && a !== currentVersion) return 1
    return compareVersions(b, a)
  })

  return versions.map((version) => {
    const records = [...(byVersion.get(version) ?? [])].sort((a, b) => {
      const closedCompare = (b.task.closed_at ?? "").localeCompare(a.task.closed_at ?? "")
      return closedCompare !== 0 ? closedCompare : a.task.id.localeCompare(b.task.id)
    })
    const catMap = new Map<string, TaskRecord[]>()
    for (const rec of records) {
      const key = changelogCategoryKey(rec)
      const list = catMap.get(key) ?? []
      list.push(rec)
      catMap.set(key, list)
    }
    const categories: ChangelogCategoryGroup[] = [...catMap.entries()]
      .sort(([a], [b]) => categoryRank(config, a) - categoryRank(config, b))
      .map(([key, list]) => ({
        key,
        heading: changelogCategoryHeading(config, key),
        tasks: list,
      }))
    const date =
      records
        .map((r) => r.task.closed_at?.slice(0, 10) ?? null)
        .filter((d): d is string => Boolean(d))
        .sort()
        .at(-1) ?? null
    return {
      version,
      date,
      categories,
      count: records.length,
    }
  })
}

/** Builds a copyable agent prompt aligned with `/user-docs` and Koma's safe release MCP tools. */
export function buildRollupPrompt(params: {
  projectName: string
  projectPrefix: string
  targetVersion: string
  kind: ReleaseKind
  unreleasedTasks: ReadonlyArray<ChangelogItem>
  clusters: ReadonlyArray<ReleaseCluster>
  collapsiblePatchSections: ReadonlyArray<string>
}): string {
  const {
    projectName,
    projectPrefix,
    targetVersion,
    kind,
    unreleasedTasks,
    clusters,
    collapsiblePatchSections,
  } = params
  const lines: string[] = [
    `Prepare a curated user-facing ${kind} release rollup draft in Koma for ${projectName} (${projectPrefix}) targeting version ${targetVersion}.`,
    "",
    "1. Call `koma_release_workspace` to inspect the latest unreleased tasks, merge clusters, and any intermediate patch sections.",
    "2. Synthesize overlapping follow-up tasks and bugfix chains into clean final-state notes. Never mutate individual tasks' `changelog_entry` fields.",
    "3. Write the **section body only** (no `## X.Y.Z` heading) using `/user-docs` formatting:",
    "   - Plain English, user-visible outcomes only (no refactors, chores, code symbols, file paths, or ticket IDs unless a user must act on them).",
    "   - Bullet format: `- **Label** - Definition` (bold label, space, hyphen, space, definition — never `**Label**: definition`).",
    "   - Optional trailing `<!-- icon: <lucide-kebab-name> -->` comments attach inline What's New icons (hidden on GitHub Releases); preserve existing ones when merging.",
    "   - Canonical headings (omit empty ones): `### Features`, `### Improved`, `### Fixed`, `### Breaking`, `### Upgrading`, `### Known`.",
    "   - Leave markdown empty if the release is purely internal so What's New stays silent.",
    `4. Save the draft with \`koma_save_release_draft\` (version: "${targetVersion}", kind: "${kind}"). Do NOT publish yet — leave it for review in Koma's Changelog tab.`,
  ]

  if (unreleasedTasks.length > 0) {
    lines.push("", `Unreleased included tasks (${unreleasedTasks.length}):`)
    for (const item of unreleasedTasks) {
      const iconSuffix = item.icon ? ` [icon: ${item.icon}]` : ""
      lines.push(`- ${item.id} [${item.task_type}]${iconSuffix}: ${item.entry}`)
    }
  }
  if (clusters.length > 0) {
    lines.push("", "Suggested merge clusters:")
    for (const cluster of clusters) {
      lines.push(`- ${cluster.label} (${cluster.reason}): ${cluster.task_ids.join(", ")}`)
    }
  }
  if (collapsiblePatchSections.length > 0) {
    lines.push(
      "",
      `Intermediate patch sections that will collapse on publish: ${collapsiblePatchSections.join(", ")}`,
    )
  }
  return lines.join("\n")
}

/** Parses a section body into `@fuzen/ui` `ChangelogRelease[]` for live What's New previewing. */
export function buildPreviewReleases(
  version: string,
  body: string,
  date?: string | null,
): ChangelogRelease[] {
  const trimmedBody = body.trim()
  if (!trimmedBody) {
    return []
  }
  const safeVersion = version.trim() || "0.0.0"
  const safeDate = date?.slice(0, 10) || new Date().toISOString().slice(0, 10)
  const doc = `## ${safeVersion} - ${safeDate}\n\n${trimmedBody}\n`
  return parseChangelog(doc)
}

function normalizeVersionText(version: string): string {
  return version.trim().replace(/^[vV]/, "")
}

/** Parses `X.Y` or `X.Y.Z` (optional `v` prefix and prerelease suffix) into `[major, minor, patch]`. */
export function parseSemverTriple(version: string): [number, number, number] | null {
  const bare = normalizeVersionText(version).split(/[-+]/, 1)[0] ?? ""
  const parts = bare.split(".")
  if (parts.length < 2) {
    return null
  }
  const major = /^\d+$/.test(parts[0]) ? Number(parts[0]) : Number.NaN
  const minor = /^\d+$/.test(parts[1]) ? Number(parts[1]) : Number.NaN
  const patch =
    parts.length >= 3 ? (/^\d+$/.test(parts[2]) ? Number(parts[2]) : Number.NaN) : 0
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }
  return [major, minor, patch]
}

/** Whether `version` comes before its stable version, as `0.5.0-beta.1` does before `0.5.0`. */
function isPreRelease(version: string): boolean {
  return /^\d+(\.\d+)+-[a-z]/i.test(normalizeVersionText(version))
}

/** Infers `patch` / `minor` / `major` from a SemVer string (defaults to `patch`). */
export function classifyReleaseKind(version: string): ReleaseKind {
  const parsed = parseSemverTriple(version)
  if (!parsed) {
    return "patch"
  }
  const [, minor, patch] = parsed
  if (patch > 0) return "patch"
  if (minor > 0) return "minor"
  return "major"
}

/**
 * Computes the next standard SemVer version for `kind` from `version` (`X.Y.Z`). From a beta, that is the stable
 * version it leads to, unless `kind` is a bigger step.
 */
export function bumpSemver(version: string, kind: ReleaseKind): string | null {
  const parsed = parseSemverTriple(version)
  if (!parsed) {
    return null
  }
  const [major, minor, patch] = parsed
  const isEnough = kind === "patch" || (patch === 0 && (kind === "minor" || minor === 0))
  if (isPreRelease(version) && isEnough) {
    return `${major}.${minor}.${patch}`
  }
  switch (kind) {
    case "major":
      return `${major + 1}.0.0`
    case "minor":
      return `${major}.${minor + 1}.0`
    case "patch":
      return `${major}.${minor}.${patch + 1}`
  }
}

/** Picks the highest valid SemVer version from a list of candidate version strings. */
export function pickLatestSemver(
  versions: ReadonlyArray<string | null | undefined>,
): string | null {
  let best: string | null = null
  for (const raw of versions) {
    if (raw && parseSemverTriple(raw) && (!best || compareVersions(raw, best) > 0)) {
      best = normalizeVersionText(raw)
    }
  }
  return best
}

/**
 * Suggests the target release version without double-bumping when `currentVersion` is already
 * ahead of `latestPublished` for the chosen `kind`.
 */
export function suggestTargetVersion(
  currentVersion: string | null | undefined,
  latestPublished: string | null | undefined,
  kind: ReleaseKind,
): string | null {
  const cur = currentVersion?.trim()
  if (!cur) {
    return null
  }
  if (!parseSemverTriple(cur)) {
    return cur
  }
  const pub = latestPublished?.trim()
  if (!isPreRelease(cur) && pub && parseSemverTriple(pub) && compareVersions(cur, pub) > 0) {
    if (classifyReleaseKind(cur) === kind) {
      return normalizeVersionText(cur)
    }
    return bumpSemver(pub, kind)
  }
  return bumpSemver(cur, kind)
}
