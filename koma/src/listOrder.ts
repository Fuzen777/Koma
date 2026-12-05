/** Moves the item `activeId` to the position of `overId`, or returns null if nothing moves. */
export function moveItemById<Item extends { id: string }>(
  items: ReadonlyArray<Item>,
  activeId: string,
  overId: string,
): Item[] | null {
  const from = items.findIndex((item) => item.id === activeId)
  const to = items.findIndex((item) => item.id === overId)
  if (from === -1 || to === -1 || from === to) {
    return null
  }
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}
