import {
  Archive,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CircleCheck,
  Eye,
  FilterX,
  ListOrdered,
  Paperclip,
  Play,
  Plus,
  RotateCcw,
  SendHorizontal,
  Upload,
  Zap,
  type LucideIcon,
} from "lucide-react"

/**
 * Single action-to-icon registry across Koma (KOMA-045): one action keeps one icon everywhere.
 */
export const ACTION_ICONS = {
  quickWin: Zap,
  readyFirst: CircleCheck,
  showConcerns: Eye,
  editCustomRules: ListOrdered,
  clearFilters: FilterX,
  sendBack: RotateCcw,
  markDone: Check,
  parkTask: Archive,
  sendToReview: SendHorizontal,
  moveToPending: ArrowRight,
  startWork: Play,
  addItem: Plus,
  moveToProject: ArrowRightLeft,
  attachFile: Paperclip,
  publishToGithub: Upload,
} as const satisfies Record<string, LucideIcon>

export type ActionIconId = keyof typeof ACTION_ICONS

export function isActionLabelExpanded({
  actionId,
  learnedActions,
  alwaysShowLabels,
  hoveredOrFocused,
  forceExpanded = false,
}: {
  actionId: ActionIconId
  learnedActions: ReadonlyArray<string> | undefined
  alwaysShowLabels: boolean | undefined
  hoveredOrFocused: boolean
  forceExpanded?: boolean
}): boolean {
  if (forceExpanded || alwaysShowLabels || hoveredOrFocused) {
    return true
  }
  return !(learnedActions ?? []).includes(actionId)
}

export function nextLearnedIconActions(
  learnedActions: ReadonlyArray<string> | undefined,
  actionId: ActionIconId,
): string[] | null {
  const current = learnedActions ?? []
  if (current.includes(actionId)) {
    return null
  }
  return [...current, actionId]
}

const pendingLearnedActions = new Set<string>()

/** Clears the local in-flight cache when the user clicks Reset Learned Icons in Settings. */
export function clearPendingLearnedActions(): void {
  pendingLearnedActions.clear()
}

/**
 * Claims `actionId` as learned for this session if not already saved or queued, returning the
 * merged list to persist or `null` if nothing changed.
 */
export function claimPendingLearnedAction(
  learnedActions: ReadonlyArray<string> | undefined,
  actionId: ActionIconId,
): string[] | null {
  const current = learnedActions ?? []
  if (current.includes(actionId) || pendingLearnedActions.has(actionId)) {
    return null
  }
  pendingLearnedActions.add(actionId)
  return [...current, ...pendingLearnedActions].filter(
    (id, index, arr) => arr.indexOf(id) === index,
  )
}
