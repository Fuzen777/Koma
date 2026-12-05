import { CircleDot } from "lucide-react"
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
      <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted">
        <CircleDot className="size-3" aria-hidden="true" />
        {strings.github.posted}
      </span>
    )
  }
  return (
    <button
      type="button"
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
      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
    >
      <CircleDot className="size-3" aria-hidden="true" />
      <span>{strings.github.postComment}</span>
    </button>
  )
}
