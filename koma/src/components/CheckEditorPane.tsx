import { useState, type FormEvent } from "react"
import { Button, Input, StatusMessage } from "@fuzen/ui/react"
import { createCheck, formatApiError, updateCheck } from "../api"
import type { Check } from "../bindings/Check"
import type { CheckSections } from "../bindings/CheckSections"
import type { CheckTemplate } from "../bindings/CheckTemplate"
import { useCheckActions } from "../checkActions"
import {
  convertLegacyCheckToSections,
  hasStructuredItems,
  normalizeCheckSections,
} from "../checkStructure"
import { useCheckMutation, useCheckTemplates, useTasks } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CheckItemsView } from "./CheckDetailsBody"
import { CheckSectionsEditor } from "./CheckSectionsEditor"
import { MarkdownEditor } from "./MarkdownEditor"

function createInitialSections(check?: Check): CheckSections {
  if (check && hasStructuredItems(check.sections) && check.sections) {
    return structuredClone(check.sections)
  }
  if (check) {
    return convertLegacyCheckToSections(check).sections
  }
  return {
    main: [{ items: [{ id: "m-1", text: "" }] }],
    sub: [],
  }
}

interface CheckEditorPaneProps {
  projectUid: string
  mode: "create" | "edit"
  check?: Check
  onSaved: (saved: Check) => void
  onCancel?: () => void
}

/** Edits a check, or shows what it follows when it was made from a check template. */
export function CheckEditorPane(props: CheckEditorPaneProps) {
  const { projectUid, check } = props
  const templates = useCheckTemplates(projectUid)
  const template = check?.template
    ? templates.find((candidate) => candidate.id === check.template)
    : undefined
  return check && template ? (
    <FollowedCheckPane projectUid={projectUid} check={check} template={template} />
  ) : (
    <CheckForm {...props} />
  )
}

/** A check that follows a template: read-only until unlinked from it. */
function FollowedCheckPane({
  projectUid,
  check,
  template,
}: {
  projectUid: string
  check: Check
  template: CheckTemplate
}) {
  const mutation = useCheckMutation()
  const checkActions = useCheckActions()
  const { pushToast } = useToast()

  const unlink = () =>
    void mutation
      .mutateAsync({ run: () => updateCheck(projectUid, check.id, { unlink_template: true }) })
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.checks.failedTitle,
          message: formatApiError(error),
        }),
      )

  return (
    <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <StatusMessage
        tone="neutral"
        message={strings.checks.followsTemplate(template.name)}
        detail={strings.checks.followsTemplateDetail}
        detailMono={false}
        secondaryAction={{ label: strings.checks.unlinkTemplate, onClick: unlink }}
        primaryAction={
          checkActions
            ? {
                label: strings.checks.editTemplate,
                onClick: () => checkActions.editCheckTemplate(template.id),
              }
            : undefined
        }
      />
      {check.sections ? <CheckItemsView sections={check.sections} /> : null}
    </div>
  )
}

/** Structured Create / Edit form for a check's name, items and shared expected result. */
function CheckForm({
  projectUid,
  mode,
  check,
  onSaved,
  onCancel,
}: CheckEditorPaneProps) {
  const mutation = useCheckMutation()
  const { data: tasks = [] } = useTasks({ include_archived: true })
  const { pushToast } = useToast()
  const isLegacy = mode === "edit" && Boolean(check && !hasStructuredItems(check.sections))
  const [title, setTitle] = useState(check?.title ?? "")
  const [sections, setSections] = useState<CheckSections>(() => createInitialSections(check))
  const [sharedExpected, setSharedExpected] = useState(() => {
    if (!check) {
      return ""
    }
    if (hasStructuredItems(check.sections)) {
      return check.expected
    }
    return convertLegacyCheckToSections(check).remainingExpected
  })
  const [convertedBannerDismissed, setConvertedBannerDismissed] = useState(false)

  const normalizedPreview = normalizeCheckSections(sections)
  const hasAnyItem =
    normalizedPreview.main.some((g) => g.items.length > 0) ||
    normalizedPreview.sub.some((g) => g.items.length > 0)
  const canSave = title.trim().length > 0 && hasAnyItem && !mutation.isPending

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSave) {
      return
    }
    try {
      const normalized = normalizeCheckSections(sections)
      const saved =
        mode === "create"
          ? await mutation.mutateAsync({
              run: () =>
                createCheck(projectUid, {
                  title: title.trim(),
                  sections: normalized,
                  expected: sharedExpected.trim() || undefined,
                }),
            })
          : await mutation.mutateAsync({
              run: () =>
                updateCheck(projectUid, check!.id, {
                  title: title.trim(),
                  sections: normalized,
                  expected: sharedExpected.trim(),
                }),
            })
      if (isLegacy) {
        pushToast({
          tone: "success",
          title: strings.checks.convertedTitle,
          message: strings.checks.convertedBody,
        })
      }
      onSaved(saved as Check)
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.checks.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {isLegacy && !convertedBannerDismissed ? (
          <StatusMessage
            tone="warning"
            message={strings.checks.legacyEditorBanner}
            onDismiss={() => setConvertedBannerDismissed(true)}
          />
        ) : null}

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-muted">{strings.checks.titleLabel}</span>
          <Input
            autoFocus={mode === "create"}
            required
            placeholder={strings.checks.titlePlaceholder}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <CheckSectionsEditor sections={sections} onChange={setSections} />

        {sharedExpected.trim() || check?.expected.trim() ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-muted">
              {strings.checks.expectedLabel}
            </span>
            <MarkdownEditor
              toolbar="selection"
              ariaLabel={strings.checks.expectedLabel}
              rows={2}
              value={sharedExpected}
              onChange={setSharedExpected}
              allTasks={tasks}
              currentProjectUid={projectUid}
            />
          </div>
        ) : null}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3">
        {!hasAnyItem ? (
          <span className="text-xs text-warning">{strings.checks.editorNeedsItemHint}</span>
        ) : (
          <span />
        )}
        <div className="ml-auto flex items-center gap-2">
          {onCancel ? (
            <Button
              onClick={onCancel}
              variant="ghost"
            >
              {strings.actions.cancel}
            </Button>
          ) : null}
          <Button
            type="submit"
            disabled={!canSave}
            variant="primary"
          >
            {mode === "create" ? strings.checks.createCheck : strings.checks.saveCheck}
          </Button>
        </div>
      </footer>
    </form>
  )
}
