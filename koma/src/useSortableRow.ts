import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"

/** Sortable wiring for one row: spread `rowProps` on the row and `handleProps` on its grip. */
export function useSortableRow(itemId: string, disabled = false) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: itemId,
    disabled,
  })
  return {
    isDragging,
    rowProps: {
      ref: setNodeRef,
      style: {
        transform: CSS.Translate.toString(transform),
        transition,
        zIndex: isDragging ? 1 : undefined,
      },
    },
    handleProps: { ...attributes, ...listeners },
  }
}
