import { useState } from "react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ReviewChoice } from "../bindings/ReviewChoice"
import { useApplyInheritanceReview, useInheritanceReview } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { projectNotificationTarget } from "../notificationTargets"

/**
 * The review that makes a project follow the global configuration (KOMA-061): every difference
 * between its lists and the global ones, each kept in the project or replaced by the global
 * version. Nothing is written until Follow Global Configuration is pressed.
 */
export function InheritanceReview({ project }: { project: ProjectSummary }) {
  const needsReview = project.inheritance === "needs_review"
  const [open, setOpen] = useState(needsReview)
  const [choices, setChoices] = useState<Record<string, ReviewChoice>>({})
  const { data: differences, isLoading } = useInheritanceReview(project.uid, open)
  const applyReview = useApplyInheritanceReview()
  const { pushToast } = useToast()

  const handleApply = async () => {
    try {
      await applyReview.mutateAsync({ projectUid: project.uid, choices })
      setOpen(false)
      pushToast({
        tone: "success",
        title: strings.inheritance.appliedTitle,
        message: project.name,
        target: projectNotificationTarget(project.uid, project.name),
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.inheritance.applyFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <section
      className={`flex flex-col gap-3 rounded-xl border p-4 ${
        needsReview ? "border-warning-border bg-warning-soft" : "border-line bg-surface"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="text-sm font-semibold text-fg">
            {needsReview ? strings.inheritance.needsReviewTitle : strings.inheritance.legacyTitle}
          </h3>
          <p className="mt-1 text-xs text-fg-secondary">
            {needsReview ? strings.inheritance.needsReviewBody : strings.inheritance.legacyBody}
          </p>
        </div>
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-8 items-center rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            {strings.inheritance.startReview}
          </button>
        ) : null}
      </div>

      {open ? (
        <>
          {isLoading || !differences ? null : differences.length === 0 ? (
            <p className="text-xs text-fg-secondary">{strings.inheritance.noDifferences}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {differences.map((diff) => {
                const choice = choices[diff.key] ?? "keep_in_project"
                return (
                  <li
                    key={diff.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="text-xs text-fg">
                        <span className="text-fg-muted">{strings.inheritance.kinds[diff.kind]}:</span>{" "}
                        {diff.project_label ?? diff.global_label}
                        {diff.difference === "changed" && diff.global_label ? (
                          <span className="text-fg-muted"> → {diff.global_label}</span>
                        ) : null}
                      </span>
                      <span className="text-[11px] text-fg-muted">
                        {strings.inheritance.differences[diff.difference]}
                      </span>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={diff.key}
                      className="flex items-center gap-3 text-xs text-fg-secondary"
                    >
                      {(["keep_in_project", "use_global"] as const).map((value) => (
                        <label key={value} className="inline-flex cursor-pointer items-center gap-1.5">
                          <input
                            type="radio"
                            name={`${project.uid}-${diff.key}`}
                            checked={choice === value}
                            onChange={() =>
                              setChoices((prev) => ({ ...prev, [diff.key]: value }))
                            }
                          />
                          <span>
                            {value === "keep_in_project"
                              ? strings.inheritance.keepInProject
                              : strings.inheritance.useGlobal}
                          </span>
                        </label>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-[11px] text-fg-muted">{strings.inheritance.orderNote}</p>
          <div className="flex justify-end gap-2">
            {!needsReview ? (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
              >
                {strings.inheritance.cancel}
              </button>
            ) : null}
            <button
              type="button"
              disabled={!differences || applyReview.isPending}
              onClick={() => void handleApply()}
              className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
            >
              {strings.inheritance.apply}
            </button>
          </div>
        </>
      ) : null}
    </section>
  )
}
