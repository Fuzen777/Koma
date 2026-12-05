import { Link2 } from "lucide-react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useSimilarTasks } from "../queries"
import { strings } from "../strings"
import { SimilarTasksList } from "./SimilarTasksList"

/** Drawer section listing tasks that look like this one, each with one-click Link as Related. */
export function SimilarTasksSection({
  record,
  onLinkRelated,
}: {
  record: TaskRecord
  onLinkRelated: (taskId: string) => void
}) {
  const { data = [] } = useSimilarTasks({
    title: record.task.title,
    project_uid: record.project_uid,
    exclude_id: record.task.id,
  })
  if (data.length === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
        {strings.similarTasks.heading}
      </h2>
      <SimilarTasksList
        items={data}
        renderAction={(item) => (
          <button
            type="button"
            onClick={() => onLinkRelated(item.task.id)}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <Link2 className="size-3" aria-hidden="true" />
            <span>{strings.similarTasks.linkAsRelated}</span>
          </button>
        )}
      />
    </section>
  )
}
