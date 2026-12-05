import { useState } from "react"
import type { CheckResult } from "../bindings/CheckResult"
import { recordCheckRun, formatApiError } from "../api"
import { useCheckMutation, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { SegmentedControl } from "./SegmentedControl"

/** Records a human run of a check: result and evidence. */
export function CheckRunForm({
  projectUid,
  checkId,
  onDone,
}: {
  projectUid: string
  checkId: string
  onDone: () => void
}) {
  const [result, setResult] = useState<CheckResult>("passed")
  const [evidence, setEvidence] = useState("")
  const mutation = useCheckMutation()
  const { data: settings } = useSettings()
  const { pushToast } = useToast()

  const save = async () => {
    try {
      await mutation.mutateAsync({
        run: () =>
          recordCheckRun(projectUid, checkId, {
            result,
            evidence,
            author: settings?.comment_author_name ?? "",
            author_type: "human",
          }),
      })
      onDone()
    } catch (error) {
      pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
      <SegmentedControl
        label={strings.checks.resultLabel}
        hideLabel
        options={[
          { value: "passed", label: strings.checks.passed },
          { value: "partial", label: strings.checks.partial },
          { value: "failed", label: strings.checks.failed },
        ]}
        value={result}
        onChange={setResult}
      />
      <textarea
        rows={2}
        aria-label={strings.checks.evidenceLabel}
        placeholder={strings.checks.evidencePlaceholder}
        value={evidence}
        onChange={(event) => setEvidence(event.target.value)}
        className="resize-y rounded-lg border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-muted"
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="h-7 rounded px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
        >
          {strings.actions.cancel}
        </button>
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => void save()}
          className="h-7 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
        >
          {strings.checks.recordRun}
        </button>
      </div>
    </div>
  )
}

/** Small colored result word for a run. */
export function CheckResultBadge({ result }: { result: CheckResult | null | undefined }) {
  if (!result) {
    return <span className="text-xs text-fg-muted">{strings.checks.neverRun}</span>
  }
  const tone =
    result === "passed" ? "text-success" : result === "failed" ? "text-danger" : "text-warning"
  const label =
    result === "passed"
      ? strings.checks.passed
      : result === "failed"
        ? strings.checks.failed
        : strings.checks.partial
  return <span className={`text-xs font-medium ${tone}`}>{label}</span>
}
