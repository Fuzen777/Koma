import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  FileText,
  X,
} from "lucide-react"
import { formatApiError, updateCheck } from "../api"
import type { CheckItemStatus } from "../bindings/CheckItemStatus"
import type { CheckResult } from "../bindings/CheckResult"
import type { CheckSummary } from "../bindings/CheckSummary"
import type { CheckTier } from "../bindings/CheckTier"
import {
  EMPTY_CHECK_DRAFT,
  changeCheckDraft,
  checkDraftKey,
  clearCheckDraft,
  isCheckStarted,
  isDraftOutdated,
  useCheckDrafts,
} from "../checkDrafts"
import type { CheckRunMove, OtherOutstandingChecks } from "../checkRunActions"
import {
  buildLastHumanItemHints,
  buildRunItemInputs,
  computeCheckCoverage,
  convertLegacyCheckToSections,
  getEffectiveSections,
  latestAgentRun,
} from "../checkStructure"
import { useCheckMutation } from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"
import { AgentResultIconPill, TierIcon, UntestedCountPill } from "./CheckBadges"
import { CheckRunForm } from "./CheckRunForm"
import { MarkdownBody } from "./MarkdownBody"

/**
 * Interactive structured check runner shared by Option B's Split Inbox right pane and
 * `RunCheckModal`. Supports tri-state item outcomes (`Passed` / `Failed` / `Untested`),
 * power-user RMB-to-fail on any row, inline failure notes, collapsible `Sub` edge cases,
 * legacy v1 auto-checklist + 1-click conversion, and live dual-tier progress strips.
 */
export function CheckRunnerPane({
  projectUid,
  summary,
  gatedTaskIds,
  otherOutstanding,
  reviewSince = [],
  onBusyChange,
  onFollowUpOpenChange,
  onCancel,
  onDone,
  onRecorded,
}: {
  projectUid: string
  summary: CheckSummary
  gatedTaskIds: ReadonlyArray<string>
  otherOutstanding?: OtherOutstandingChecks
  /** When each gated task last entered Review, to tell ticks made before the latest work. */
  reviewSince?: ReadonlyArray<string | null | undefined>
  onBusyChange?: (busy: boolean) => void
  onFollowUpOpenChange?: (open: boolean) => void
  onCancel?: () => void
  onDone?: () => void
  onRecorded?: (move: CheckRunMove) => void
}) {
  const { check } = summary
  const { sections, isLegacy } = useMemo(() => getEffectiveSections(check), [check])
  const lastHints = useMemo(() => buildLastHumanItemHints(check), [check])
  const agentRun = useMemo(() => latestAgentRun(check), [check])
  const mutation = useCheckMutation()
  const { pushToast } = useToast()

  const draftKey = checkDraftKey(projectUid, check.id)
  const draft = useCheckDrafts()[draftKey] ?? EMPTY_CHECK_DRAFT
  const { states: itemStates, notes: itemNotes, resultOverride } = draft
  const outdated = isCheckStarted(draft, sections) && isDraftOutdated(draft, reviewSince)
  const [subExpanded, setSubExpanded] = useState(false)
  const [converting, setConverting] = useState(false)
  const focusNoteIdRef = useRef<string | null>(null)
  const noteInputRefs = useRef<Map<string, HTMLInputElement>>(new Map())

  useEffect(() => {
    const id = focusNoteIdRef.current
    if (!id) {
      return
    }
    focusNoteIdRef.current = null
    noteInputRefs.current.get(id)?.focus()
  }, [itemStates])

  const coverage = useMemo(
    () => computeCheckCoverage(sections, itemStates),
    [sections, itemStates],
  )
  const effectiveResult = resultOverride ?? coverage.derivedResult
  const itemResults = useMemo(
    () => buildRunItemInputs(sections, itemStates, itemNotes, false),
    [sections, itemStates, itemNotes],
  )

  const setItemStatus = (itemId: string, next: CheckItemStatus) => {
    if (next === "failed") {
      focusNoteIdRef.current = itemId
    }
    changeCheckDraft(draftKey, (prev) => ({
      ...prev,
      states: { ...prev.states, [itemId]: next },
      resultOverride: null,
    }))
  }

  const togglePass = (itemId: string) => {
    const current = itemStates[itemId] ?? "untested"
    setItemStatus(itemId, current === "passed" ? "untested" : "passed")
  }

  const toggleFail = (itemId: string) => {
    const current = itemStates[itemId] ?? "untested"
    setItemStatus(itemId, current === "failed" ? "untested" : "failed")
  }

  const passAllInTier = (tier: CheckTier) => {
    changeCheckDraft(draftKey, (prev) => {
      const next = { ...prev.states }
      for (const group of sections[tier]) {
        for (const item of group.items) {
          if ((next[item.id] ?? "untested") === "untested") {
            next[item.id] = "passed"
          }
        }
      }
      return { ...prev, states: next, resultOverride: null }
    })
  }

  const resetTicks = () => clearCheckDraft(draftKey)

  const handleConvertLegacy = async () => {
    setConverting(true)
    try {
      const converted = convertLegacyCheckToSections(check)
      await mutation.mutateAsync({
        run: () =>
          updateCheck(projectUid, check.id, {
            sections: converted.sections,
            expected: converted.remainingExpected,
          }),
      })
      resetTicks()
      pushToast({
        tone: "success",
        title: strings.checks.convertedTitle,
        message: strings.checks.convertedBody,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.checks.failedTitle,
        message: formatApiError(error),
      })
    } finally {
      setConverting(false)
    }
  }

  const handleRowContextMenu = (
    event: React.MouseEvent<HTMLLIElement>,
    itemId: string,
  ) => {
    const target = event.target as HTMLElement | null
    if (target?.closest("input, textarea, [contenteditable='true']")) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    toggleFail(itemId)
  }

  const renderTier = (tier: CheckTier) => {
    const groups = sections[tier]
    const tierStats = tier === "main" ? coverage.main : coverage.sub
    if (tierStats.total === 0) {
      return null
    }
    const isMain = tier === "main"
    const expanded = isMain ? true : subExpanded
    const pillClass =
      tierStats.failed > 0
        ? "border-danger-border bg-danger-soft text-danger"
        : tierStats.passed === tierStats.total
          ? "border-success-border bg-success-soft text-success"
          : isMain
            ? "border-accent-border bg-accent-soft text-accent"
            : "border-line bg-input text-fg-secondary"

    return (
      <section
        className={`overflow-hidden rounded-lg border ${
          isMain ? "border-line-strong bg-card" : "border-line bg-surface"
        }`}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${
            expanded ? "border-b border-line" : ""
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {isMain ? (
              <>
                <span className="text-accent">
                  {isLegacy ? (
                    <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <TierIcon tier="main" className="size-3.5" />
                  )}
                </span>
                <span className="text-xs font-semibold text-fg">
                  {isLegacy ? strings.checks.legacyStepsHeading : strings.checks.mainTierHeading}
                </span>
              </>
            ) : (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setSubExpanded((prev) => !prev)}
                className="flex items-center gap-1.5 text-xs font-medium text-fg-secondary transition-colors hover:text-fg"
              >
                {expanded ? (
                  <ChevronDown className="size-3.5 text-fg-muted" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-3.5 text-fg-muted" aria-hidden="true" />
                )}
                <TierIcon tier="sub" className="size-3.5 text-fg-muted" />
                <span>{strings.checks.subTierHeading}</span>
              </button>
            )}
            <span
              className={`tabular-nums inline-flex h-5 items-center rounded border px-1.5 text-[11px] leading-none font-medium ${pillClass}`}
            >
              {tierStats.passed}/{tierStats.total}
            </span>
            {tierStats.failed > 0 ? (
              <span className="tabular-nums inline-flex h-5 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] leading-none font-medium text-danger">
                <X className="size-2.5 shrink-0" aria-hidden="true" />
                <span>{tierStats.failed}</span>
              </span>
            ) : null}
            {!isMain && !expanded ? (
              <span className="text-[11px] text-fg-muted">{strings.checks.subOptionalHint}</span>
            ) : null}
          </div>

          {expanded && tierStats.passed < tierStats.total ? (
            <button
              type="button"
              onClick={() => passAllInTier(tier)}
              className="koma-pressable inline-flex h-6 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <Check className="size-3 shrink-0" aria-hidden="true" />
              <span>{isMain ? strings.checks.passAllMain : strings.checks.passAllSub}</span>
            </button>
          ) : null}
        </div>

        {expanded ? (
          <div className="flex flex-col gap-2.5 p-2">
            {groups.map((group, groupIndex) => (
              <div key={`${tier}-g-${groupIndex}`} className="flex flex-col gap-1">
                {group.header ? (
                  <div className="px-2 pt-0.5 text-[11px] font-semibold tracking-wider text-fg-muted uppercase">
                    {group.header}
                  </div>
                ) : null}
                <ul className="flex flex-col gap-1">
                  {group.items.map((item) => {
                    const status = itemStates[item.id] ?? "untested"
                    const hint = lastHints.get(item.id)
                    const rowClass =
                      status === "failed"
                        ? "border-danger-border bg-danger-soft"
                        : "border-transparent hover:bg-input"
                    const boxClass =
                      status === "passed"
                        ? "border-success bg-success-soft text-success"
                        : status === "failed"
                          ? "border-danger bg-danger-soft text-danger"
                          : "border-line-strong bg-transparent text-transparent"

                    return (
                      <li
                        key={item.id}
                        onContextMenu={(event) => handleRowContextMenu(event, item.id)}
                        className={`rounded-lg border px-2 py-1.5 transition-colors ${rowClass}`}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            aria-label={`${strings.checks.passed}: ${item.text}`}
                            aria-pressed={status === "passed"}
                            onClick={() => togglePass(item.id)}
                            className={`koma-pressable mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${boxClass}`}
                          >
                            {status === "passed" ? (
                              <Check className="size-3" aria-hidden="true" />
                            ) : status === "failed" ? (
                              <X className="size-3" aria-hidden="true" />
                            ) : null}
                          </button>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => togglePass(item.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault()
                                togglePass(item.id)
                              }
                            }}
                            className="min-w-0 flex-1 cursor-pointer select-text"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-xs leading-snug">
                              <span
                                className={
                                  status === "passed"
                                    ? "text-fg/75 line-through"
                                    : "text-fg"
                                }
                              >
                                {item.text}
                              </span>
                              {hint === "failed" ? (
                                <span
                                  data-tooltip={strings.checks.lastRunFailedTooltip}
                                  className="inline-flex items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] leading-none font-medium text-danger"
                                >
                                  <X className="size-2.5 shrink-0" aria-hidden="true" />
                                  <span>{strings.checks.lastRunHint}</span>
                                </span>
                              ) : hint === "untested" ? (
                                <span
                                  data-tooltip={strings.checks.lastRunUntestedTooltip}
                                  className="inline-flex items-center gap-1 rounded bg-input px-1.5 py-0.5 text-[10px] leading-none font-medium text-fg-muted"
                                >
                                  <CircleDashed className="size-2.5 shrink-0" aria-hidden="true" />
                                  <span>{strings.checks.lastRunHint}</span>
                                </span>
                              ) : null}
                            </div>
                            {item.expected ? (
                              <div className="mt-0.5 text-[11px] leading-snug text-fg-secondary">
                                <span className="font-medium text-fg-muted">
                                  {strings.checks.expectPrefix}
                                </span>{" "}
                                {item.expected}
                              </div>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            aria-pressed={status === "failed"}
                            onClick={() => toggleFail(item.id)}
                            className={`koma-pressable inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors ${
                              status === "failed"
                                ? "border-danger bg-danger-fill text-on-danger"
                                : "border-line bg-input text-fg-muted hover:border-line-strong hover:text-fg"
                            }`}
                          >
                            <X className="size-2.5 shrink-0" aria-hidden="true" />
                            <span>
                              {status === "failed"
                                ? strings.checks.failed
                                : strings.checks.failButton}
                            </span>
                          </button>
                        </div>

                        {status === "failed" ? (
                          <div className="mt-1.5 pl-6">
                            <input
                              ref={(el) => {
                                if (el) {
                                  noteInputRefs.current.set(item.id, el)
                                } else {
                                  noteInputRefs.current.delete(item.id)
                                }
                              }}
                              type="text"
                              value={itemNotes[item.id] ?? ""}
                              onChange={(event) => {
                                const value = event.target.value
                                changeCheckDraft(draftKey, (prev) => ({
                                  ...prev,
                                  notes: { ...prev.notes, [item.id]: value },
                                }))
                              }}
                              placeholder={strings.checks.failNotePlaceholder}
                              aria-label={strings.checks.failNotePlaceholder}
                              className="w-full rounded-md border border-danger-border bg-bg px-2 py-1 text-xs text-fg placeholder:text-fg-muted"
                            />
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    )
  }

  const pctMain =
    coverage.main.total > 0 ? Math.round((coverage.main.passed / coverage.main.total) * 100) : 0
  const pctSub =
    coverage.sub.total > 0 ? Math.round((coverage.sub.passed / coverage.sub.total) * 100) : 0
  const mainBarColor =
    coverage.main.failed > 0
      ? "bg-danger"
      : coverage.allMainPassed
        ? "bg-success"
        : "bg-accent-fill"
  const subBarColor = coverage.sub.failed > 0 ? "bg-danger" : "bg-fg-secondary"

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Live dual-tier icon progress strip */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-4 py-2">
        <div
          data-tooltip={strings.checks.mainTierHeading}
          className="flex min-w-[120px] flex-1 items-center gap-2"
        >
          <span className={coverage.allMainPassed ? "text-success" : "text-accent"}>
            {isLegacy ? (
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <TierIcon tier="main" className="size-3.5" />
            )}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-input">
            <div
              className={`h-full rounded-full transition-all duration-150 ${mainBarColor}`}
              style={{ width: `${pctMain}%` }}
            />
          </div>
          <span
            className={`tabular-nums text-[11px] font-medium ${
              coverage.allMainPassed ? "text-success" : "text-fg-secondary"
            }`}
          >
            {coverage.main.passed}/{coverage.main.total}
          </span>
        </div>

        {coverage.sub.total > 0 ? (
          <div
            data-tooltip={strings.checks.subTierHeading}
            className="flex min-w-[120px] flex-1 items-center gap-2"
          >
            <span className={coverage.sub.failed > 0 ? "text-danger" : "text-fg-muted"}>
              <TierIcon tier="sub" className="size-3.5" />
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-input">
              <div
                className={`h-full rounded-full transition-all duration-150 ${subBarColor}`}
                style={{ width: `${pctSub}%` }}
              />
            </div>
            <span className="tabular-nums text-[11px] text-fg-muted">
              {coverage.sub.passed}/{coverage.sub.total}
            </span>
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          {coverage.untested > 0 ? (
            <UntestedCountPill
              count={coverage.untested}
              tooltip={strings.checks.untestedItemsCountTooltip(coverage.untested)}
            />
          ) : null}
          {agentRun ? (
            <AgentResultIconPill
              result={agentRun.result}
              author={agentRun.author}
              date={formatShortDate(agentRun.ran_at)}
            />
          ) : null}
          <span className="hidden text-[11px] text-fg-muted sm:inline">
            {strings.checks.rmbHint}
          </span>
        </div>
      </div>

      {/* Scrollable Runner Body */}
      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {isLegacy ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-border bg-accent-soft px-3 py-2 text-xs text-accent">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{strings.checks.legacyBanner}</span>
            </span>
            <button
              type="button"
              disabled={converting}
              onClick={() => void handleConvertLegacy()}
              className="koma-pressable h-6 rounded-md bg-accent-fill px-2.5 text-[11px] font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
            >
              {strings.checks.convertToStructured}
            </button>
          </div>
        ) : null}

        {outdated ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-fg"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span>{strings.checks.outdatedTicks}</span>
            </span>
            <button
              type="button"
              onClick={resetTicks}
              className="koma-pressable h-6 rounded-md border border-warning-border px-2.5 text-[11px] font-medium text-warning transition-colors hover:text-fg"
            >
              {strings.checks.resetTicks}
            </button>
          </div>
        ) : null}

        {renderTier("main")}
        {renderTier("sub")}

        {check.expected.trim() ? (
          <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-3 py-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.checks.expectedLabel}
            </span>
            <MarkdownBody content={check.expected} className="text-xs text-fg-secondary" />
          </div>
        ) : null}

        {agentRun ? (
          <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <AgentResultIconPill
                result={agentRun.result}
                author={agentRun.author}
                date={formatShortDate(agentRun.ran_at)}
              />
              <span className="font-medium text-fg">{agentRun.author}</span>
              <span className="tabular-nums text-[11px] text-fg-muted">
                {formatShortDate(agentRun.ran_at)}
              </span>
            </div>
            {agentRun.evidence ? (
              <p className="text-xs leading-relaxed text-fg-secondary select-text">
                {agentRun.evidence}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Sticky Footer */}
      <footer className="shrink-0 border-t border-line bg-surface px-4 py-3">
        <CheckRunForm
          variant="footer"
          projectUid={projectUid}
          checkId={check.id}
          checkTitle={check.title}
          linkedTaskIds={check.tasks}
          gatedTaskIds={gatedTaskIds}
          otherOutstanding={otherOutstanding}
          controlledResult={effectiveResult}
          onResultChange={(next: CheckResult) =>
            changeCheckDraft(draftKey, (prev) => ({ ...prev, resultOverride: next }))
          }
          evidence={draft.evidence}
          onEvidenceChange={(next) =>
            changeCheckDraft(draftKey, (prev) => ({ ...prev, evidence: next }))
          }
          isResultOverride={resultOverride !== null}
          untestedCount={coverage.untested}
          itemResults={itemResults}
          onResetTicks={resetTicks}
          onBusyChange={onBusyChange}
          onFollowUpOpenChange={onFollowUpOpenChange}
          onCancel={onCancel}
          onDone={onDone}
          onRecorded={(move) => {
            resetTicks()
            onRecorded?.(move)
          }}
        />
      </footer>
    </div>
  )
}
