import {
  Bot,
  CircleQuestionMark,
  Clock,
  Flag,
  GitBranch,
  Infinity as InfinityIcon,
  Layers,
  Palette,
  TriangleAlert,
  Undo2,
  Zap,
  type LucideIcon,
} from "lucide-react"

/** Icons of the built-in labels, by label ID. The user's own labels have none. */
export const BUILTIN_LABEL_ICONS: Readonly<Record<string, LucideIcon>> = {
  "quick-win": Zap,
  conditional: GitBranch,
  maybe: CircleQuestionMark,
  later: Clock,
  design: Palette,
  "agent-ready": Bot,
  "breaking-change": TriangleAlert,
  epic: Layers,
  milestone: Flag,
  ongoing: InfinityIcon,
  "sent-back": Undo2,
}
