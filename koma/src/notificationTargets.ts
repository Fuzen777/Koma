import type { NotificationTarget } from "@fuzen/ui/core"
import { SETTINGS_TABS, type SettingsTab } from "./navigation"

export type NotificationRouteTarget =
  | { kind: "divergence"; projectUid: string }
  | { kind: "project"; projectUid: string; subprojectId?: string }
  | { kind: "task"; taskId: string; projectUid?: string }
  | { kind: "whats-new" }
  | { kind: "settings"; tab?: SettingsTab }

/** Builds a target that switches to a project and opens its Sync / Divergence modal. */
export function divergenceNotificationTarget(
  projectUid: string,
  projectName: string,
): NotificationTarget {
  return {
    id: `divergence:${projectUid}`,
    label: projectName,
  }
}

/** Builds a target that switches to a project (or one of its subprojects). */
export function projectNotificationTarget(
  projectUid: string,
  projectName: string,
  subprojectId?: string,
): NotificationTarget {
  const id = subprojectId ? `project:${projectUid}/${subprojectId}` : `project:${projectUid}`
  return { id, label: projectName }
}

/** Builds a target that switches to a task's project and opens the Task Drawer. */
export function taskNotificationTarget(
  taskId: string,
  label: string,
  projectUid?: string,
): NotificationTarget {
  const id = projectUid ? `task:${projectUid}/${taskId}` : `task:${taskId}`
  return { id, label }
}

/** Builds a target that opens the What's New dialog. */
export function whatsNewNotificationTarget(label: string): NotificationTarget {
  return { id: "whats-new", label }
}

/** Builds a target that opens one tab of Settings. */
export function settingsNotificationTarget(label: string, tab: SettingsTab): NotificationTarget {
  return { id: `settings:${tab}`, label }
}

/** Parses a stored or desktop `NotificationTarget` into a typed in-app route target. */
export function parseNotificationTarget(
  target: NotificationTarget | undefined | null,
): NotificationRouteTarget | null {
  const rawId = target?.id.trim()
  if (!rawId) {
    return null
  }
  if (rawId === "whats-new") {
    return { kind: "whats-new" }
  }
  if (rawId === "settings") {
    return { kind: "settings" }
  }
  if (rawId.startsWith("settings:")) {
    const tab = SETTINGS_TABS.find((entry) => entry === rawId.slice("settings:".length))
    return tab ? { kind: "settings", tab } : { kind: "settings" }
  }
  if (rawId.startsWith("divergence:")) {
    const projectUid = rawId.slice("divergence:".length).trim()
    return projectUid ? { kind: "divergence", projectUid } : null
  }
  if (rawId.startsWith("project:")) {
    const rest = rawId.slice("project:".length).trim()
    if (!rest) {
      return null
    }
    const slash = rest.indexOf("/")
    if (slash < 0) {
      return { kind: "project", projectUid: rest }
    }
    const projectUid = rest.slice(0, slash).trim()
    const subprojectId = rest.slice(slash + 1).trim()
    if (!projectUid) {
      return null
    }
    return subprojectId
      ? { kind: "project", projectUid, subprojectId }
      : { kind: "project", projectUid }
  }
  if (rawId.startsWith("task:")) {
    const rest = rawId.slice("task:".length).trim()
    if (!rest) {
      return null
    }
    const slash = rest.indexOf("/")
    if (slash < 0) {
      return { kind: "task", taskId: rest }
    }
    const projectUid = rest.slice(0, slash).trim()
    const taskId = rest.slice(slash + 1).trim()
    if (!taskId) {
      return null
    }
    return projectUid
      ? { kind: "task", projectUid, taskId }
      : { kind: "task", taskId }
  }
  return null
}
