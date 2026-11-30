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
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { restrictToVerticalAxis } from "../dragModifiers"

interface SortableProjectListProps {
  projectUids: string[]
  /** Keyboard dragging needs a dedicated handle; lists whose rows are plain buttons leave it off. */
  withKeyboard: boolean
  onReorder: (activeUid: string, overUid: string) => void
  children: ReactNode
}

/** Vertical drag-to-reorder list shared by the sidebar and Settings → Tracked Projects. */
export function SortableProjectList({
  projectUids,
  withKeyboard,
  onReorder,
  children,
}: SortableProjectListProps) {
  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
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
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={projectUids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}
