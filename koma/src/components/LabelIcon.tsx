import { BUILTIN_LABEL_ICONS } from "../labelIcons"

/** A built-in label's icon; nothing for the user's own labels. */
export function LabelIcon({
  labelId,
  className = "size-3",
}: {
  labelId: string
  className?: string
}) {
  const Icon = BUILTIN_LABEL_ICONS[labelId.toLowerCase()]
  return Icon ? <Icon className={`shrink-0 ${className}`} aria-hidden="true" /> : null
}
