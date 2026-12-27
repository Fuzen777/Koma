import { formatApiError } from "./api"
import type { TaskRecord } from "./bindings/TaskRecord"
import { buildPassComment } from "./ongoing"
import { useAddComment, useSettings } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"

/** Records a pass on an ongoing task as a dated comment; resolves to whether it was saved. */
export function useLogPass(record: TaskRecord) {
  const { data: settings } = useSettings()
  const addComment = useAddComment()
  const { pushToast } = useToast()

  const logPass = async (note = ""): Promise<boolean> => {
    try {
      await addComment.mutateAsync({
        idOrAlias: record.task.id,
        projectUid: record.project_uid,
        input: {
          author: settings?.comment_author_name.trim() || strings.taskDrawer.authorHuman,
          author_type: "human",
          body: buildPassComment(note),
        },
      })
      return true
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.ongoing.logPassFailedTitle,
        message: formatApiError(error),
      })
      return false
    }
  }

  return { logPass, isLogging: addComment.isPending }
}
