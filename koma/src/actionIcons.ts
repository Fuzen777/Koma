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
import { LEARNED_LABEL_USES } from "@fuzen/ui/core"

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

/** Clicks counted for an action. One learned by a hover, before clicks were counted, stays learned. */
export function actionUses(
  actionId: ActionIconId,
  uses: Readonly<Record<string, number | undefined>> | undefined,
  learnedActions: ReadonlyArray<string> | undefined,
): number {
  return learnedActions?.includes(actionId) ? LEARNED_LABEL_USES : (uses?.[actionId] ?? 0)
}
