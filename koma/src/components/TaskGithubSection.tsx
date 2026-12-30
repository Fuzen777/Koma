import { useState } from "react"
import { CircleDot, ExternalLink } from "lucide-react"
import { Button, SectionHeading } from "@fuzen/ui/react"
import { formatApiError, githubPublish, openExternalUrl } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useTaskFileMutation } from "../queries"
import { strings } from "../strings"
import { TASK_SECTION_IDS } from "../taskSections"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"
import { ExpandingIconButton } from "./ExpandingIconButton"
import { MarkdownBody } from "./MarkdownBody"

/**
 * Drawer section: the linked issue with Open on GitHub and its comments (read-only), or Publish
 * to GitHub when the project syncs issues. Publishing asks for a second click.
 */
export function TaskGithubSection({
  record,
  config,
}: {
  record: TaskRecord
  config: ProjectConfig | undefined
}) {
  const [confirming, setConfirming] = useState(false)
  const mutation = useTaskFileMutation()
  const { pushToast } = useToast()
  const link = record.task.github

  if (!link && !config?.github) {
    return null
  }

  const publish = () =>
    void mutation
      .mutateAsync({ run: () => githubPublish(record.task.id, record.project_uid) })
      .catch((error) =>
        pushToast({ tone: "error", title: strings.github.failedTitle, message: formatApiError(error) }),
      )
      .finally(() => setConfirming(false))

  return (
    <section id={TASK_SECTION_IDS.github} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <SectionHeading level={2} title={strings.github.commentsHeading} className="min-w-0 flex-1" />
        {link ? (
          <Button
            onClick={() => void openExternalUrl(link.url)}
            size="sm"
          >
            <CircleDot className="size-3.5" aria-hidden="true" />
            <span>#{link.number}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
            <span className="sr-only">{strings.github.openOnGithub}</span>
          </Button>
        ) : (
          <ExpandingIconButton
            actionId="publishToGithub"
            size="sm"
            tone={confirming ? "primary" : "default"}
            forceExpanded={confirming}
            disabled={mutation.isPending}
            label={
              confirming
                ? `${strings.github.confirmPublish} ${config?.github?.repo ?? ""}`
                : strings.github.publish
            }
            onClick={() => (confirming ? publish() : setConfirming(true))}
            onBlur={() => setConfirming(false)}
          />
        )}
      </div>
      {link ? (
        (record.task.github_comments ?? []).length === 0 ? (
          <p className="text-xs text-fg-muted">{strings.github.noComments}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {(record.task.github_comments ?? []).map((comment) => (
              <article
                key={comment.id}
                className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg">{comment.author}</span>
                  <span className="tabular-nums text-xs text-fg-muted">
                    {formatShortDate(comment.created_at)}
                  </span>
                </div>
                <MarkdownBody content={comment.body} />
              </article>
            ))}
          </div>
        )
      ) : null}
    </section>
  )
}
