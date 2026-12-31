import { BUILTIN_LABEL_ICONS } from "./labelIcons"

/** Width of an icon-only label in a card's header, and the gap that comes with it. */
const HEADER_ICON_SIZE = 14
export const HEADER_GAP = 6
/** Space kept between the ID and type on the left and the marks on the right. */
const HEADER_SIDES_GAP = 8

export interface CardLabels {
  /** Built-in labels the user set to icons. */
  icons: string[]
  /** Every other label, which keeps its text. */
  text: string[]
}

/** Splits a card's labels by the Icon-Only Labels setting. A label without an icon keeps its text. */
export function splitCardLabels(
  labels: ReadonlyArray<string>,
  iconOnlyLabels: ReadonlyArray<string> | undefined,
): CardLabels {
  const chosen = new Set((iconOnlyLabels ?? []).map((id) => id.toLowerCase()))
  const isIcon = (id: string) => chosen.has(id.toLowerCase()) && id.toLowerCase() in BUILTIN_LABEL_ICONS
  return {
    icons: labels.filter(isIcon),
    text: labels.filter((id) => !isIcon(id)),
  }
}

export interface CardHeaderWidths {
  header: number
  /** The ID and the type in full, even while the type is shortened. */
  left: number
  /** The marks on the right, without the icon-only labels. */
  right: number
}

/**
 * Whether the icon-only labels fit in the header without shortening the type. The widths don't
 * depend on where the icons are now, so a card never goes back and forth between the two.
 */
export function iconLabelsFit({ header, left, right }: CardHeaderWidths, iconCount: number): boolean {
  return left + HEADER_SIDES_GAP + iconCount * (HEADER_ICON_SIZE + HEADER_GAP) + right <= header
}

/** The Icon-Only Labels setting after switching one label, in the order the labels are listed. */
export function toggleIconOnlyLabel(
  current: ReadonlyArray<string> | undefined,
  labelId: string,
  iconOnly: boolean,
): string[] {
  return Object.keys(BUILTIN_LABEL_ICONS).filter((id) =>
    id === labelId ? iconOnly : (current ?? []).includes(id),
  )
}
