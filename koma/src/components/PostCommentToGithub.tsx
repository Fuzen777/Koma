import { CircleDot } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { formatApiError, githubPostComment } from "../api"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useTaskFileMutation } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

/** Per-comment action: a Koma comment reaches GitHub only through this click. */
export function PostCommentToGithub({
  record,
  commentId,
  posted,
}: {
  record: TaskRecord
  commentId: string
  posted: boolean
}) {
  const mutation = useTaskFileMutation()
  const { pushToast } = useToast()
  if (posted) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
        <CircleDot className="size-3" aria-hidden="true" />
        {strings.github.posted}
      </span>
    )
  }
  return (
    <Button
      disabled={mutation.isPending}
      onClick={() =>
        void mutation
          .mutateAsync({
            run: () => githubPostComment(record.task.id, record.project_uid, commentId),
          })
          .catch((error) =>
            pushToast({
              tone: "error",
              title: strings.github.failedTitle,
              message: formatApiError(error),
            }),
          )
      }
      variant="ghost"
      size="sm"
    >
      <CircleDot className="size-3" aria-hidden="true" />
      <span>{strings.github.postComment}</span>
    </Button>
  )
}
