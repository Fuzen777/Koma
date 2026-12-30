import { Link2 } from "lucide-react"
import { Button, SectionHeading } from "@fuzen/ui/react"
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
      <SectionHeading level={2} title={strings.similarTasks.heading} className="min-w-0 flex-1" />
      <SimilarTasksList
        items={data}
        renderAction={(item) => (
          <Button
            onClick={() => onLinkRelated(item.task.id)}
            className="shrink-0"
            size="sm"
          >
            <Link2 className="size-3" aria-hidden="true" />
            <span>{strings.similarTasks.linkAsRelated}</span>
          </Button>
        )}
      />
    </section>
  )
}
