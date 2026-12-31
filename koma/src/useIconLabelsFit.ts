import { useLayoutEffect, useState, type RefObject } from "react"
import { HEADER_GAP, iconLabelsFit } from "./cardLabels"

/** One observer for every card, since a board can hold hundreds of them. */
const measureByElement = new Map<Element, () => void>()
let sharedObserver: ResizeObserver | null = null

function observeWidth(element: Element, measure: () => void): () => void {
  sharedObserver ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      measureByElement.get(entry.target)?.()
    }
  })
  measureByElement.set(element, measure)
  sharedObserver.observe(element)
  return () => {
    measureByElement.delete(element)
    sharedObserver?.unobserve(element)
  }
}

/** Width of the ID and type side with the type's text in full. */
function fullLeftWidth(left: HTMLElement): number {
  let width = 0
  for (const child of left.children) {
    const element = child as HTMLElement
    const label = element.querySelector<HTMLElement>(".fui-badge-label")
    const hiddenText = label ? label.scrollWidth - label.clientWidth : 0
    width += element.offsetWidth + hiddenText
  }
  return width + HEADER_GAP * Math.max(0, left.children.length - 1)
}

/**
 * Whether a card's icon-only labels fit in its header. The header's first child is the ID and type
 * side, its last the marks, where the icons sit in one `data-label-icons` element.
 */
export function useIconLabelsFit(
  headerRef: RefObject<HTMLElement | null>,
  iconCount: number,
): boolean {
  const [fits, setFits] = useState(true)
  useLayoutEffect(() => {
    const header = headerRef.current
    const left = header?.firstElementChild as HTMLElement | null | undefined
    const right = header?.lastElementChild as HTMLElement | null | undefined
    if (!header || !left || !right || iconCount === 0) {
      return
    }
    const measure = () => {
      const icons = right.querySelector<HTMLElement>("[data-label-icons]")
      const iconsWidth = icons ? icons.offsetWidth + HEADER_GAP : 0
      setFits(
        iconLabelsFit(
          {
            header: header.clientWidth,
            left: fullLeftWidth(left),
            right: right.offsetWidth - iconsWidth,
          },
          iconCount,
        ),
      )
    }
    measure()
    const stops = [header, left, right].map((element) => observeWidth(element, measure))
    return () => stops.forEach((stop) => stop())
  }, [headerRef, iconCount])
  return fits
}
