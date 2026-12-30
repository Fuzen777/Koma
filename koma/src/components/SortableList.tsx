import type { ReactNode } from "react"
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { restrictToVerticalAxis } from "../dragModifiers"

interface SortableListProps {
  itemIds: string[]
  /** Keyboard dragging needs a dedicated handle; lists whose rows are plain buttons leave it off. */
  withKeyboard: boolean
  /** `grid` lets items move in both directions (Projects page tiles). Defaults to a vertical list. */
  layout?: "vertical" | "grid"
  /** The rows themselves are dragged: Space lifts one, which leaves Enter to select it. */
  wholeRow?: boolean
  onReorder: (activeUid: string, overUid: string) => void
  /** Turns dragging off, e.g. while the list follows a sort instead of the manual order. */
  disabled?: boolean
  children: ReactNode
}

/** Drag-to-reorder list shared by projects (sidebar, Projects page) and templates. */
export function SortableList({
  itemIds,
  withKeyboard,
  layout = "vertical",
  wholeRow = false,
  onReorder,
  disabled = false,
  children,
}: SortableListProps) {
  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
    keyboardCodes: {
      start: wholeRow ? ["Space"] : ["Space", "Enter"],
      cancel: ["Escape"],
      end: ["Space", "Enter", "Tab"],
    },
  })
  const sensors = useSensors(pointerSensor, withKeyboard ? keyboardSensor : null)

  const handleDragEnd = (event: DragEndEvent) => {
    if (event.over && event.active.id !== event.over.id) {
      onReorder(String(event.active.id), String(event.over.id))
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={layout === "vertical" ? [restrictToVerticalAxis] : []}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={itemIds}
        disabled={disabled}
        strategy={layout === "vertical" ? verticalListSortingStrategy : rectSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}
