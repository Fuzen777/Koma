import { useEffect, useState } from "react"
import { useSimilarTasks } from "../queries"
import { SIMILAR_LOOKUP_DELAY_MS } from "../similarity"
import { strings } from "../strings"
import { SimilarTasksList } from "./SimilarTasksList"

/** Open tasks that look like the title being typed in New Task; never blocks creating. */
export function SimilarWhileTyping({
  title,
  projectUid,
}: {
  title: string
  projectUid: string | undefined
}) {
  const [settledTitle, setSettledTitle] = useState(title)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledTitle(title), SIMILAR_LOOKUP_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [title])

  const { data = [] } = useSimilarTasks({ title: settledTitle, project_uid: projectUid })
  const open = data.filter((item) => item.task.status_group !== "done")
  if (open.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-fg-muted">{strings.similarTasks.whileTypingHint}</span>
      <SimilarTasksList items={open} />
    </div>
  )
}
