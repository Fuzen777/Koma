import { AlertTriangle, ExternalLink, X } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { ResolvedCheckReturn } from "../checkReturnComment"
import { strings } from "../strings"
import { TierIcon } from "./CheckBadges"
import { MarkdownBody } from "./MarkdownBody"

/**
 * Option A structured card for `Sent Back by Check` comments in the Task Drawer.
 * Outer comment card chrome stays neutral; status tint lives strictly on the check banner
 * and per-item failure note callouts.
 */
export function CheckReturnCommentCard({
  data,
  onOpenCheck,
}: {
  data: ResolvedCheckReturn
  onOpenCheck?: (checkId: string) => void
}) {
  const isPartial = data.result === "partial"
  const isFailed = data.result === "failed"
  const resultLabel = isPartial
    ? strings.checks.partial
    : isFailed
      ? strings.checks.failed
      : strings.checks.passed
  const bannerClasses = isPartial
    ? "border-warning-border bg-warning-soft/55"
    : "border-danger-border bg-danger-soft/55"
  const toneText = isPartial ? "text-warning" : "text-danger"
  const noteClasses = isPartial
    ? "border-warning bg-warning-soft/55"
    : "border-danger bg-danger-soft/55"
  const canJump = Boolean(data.checkId && onOpenCheck)

  return (
    <div className="flex flex-col gap-2">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${bannerClasses}`}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
          {isPartial ? (
            <AlertTriangle className={`size-3.5 shrink-0 ${toneText}`} aria-hidden="true" />
          ) : (
            <X className={`size-3.5 shrink-0 ${toneText}`} aria-hidden="true" />
          )}
          <span className="break-words">{data.checkTitle}</span>
        </span>

        <span className="flex flex-wrap items-center gap-1.5">
          <span
            data-tone={isPartial ? "warning" : "error"}
            className="fui-badge"
          >
            {resultLabel}
          </span>
          {data.failedItems.length > 0 ? (
            <span data-tone="neutral" className="fui-badge tabular-nums">
              {strings.checks.failedCountBadge(data.failedItems.length)}
            </span>
          ) : null}
          {canJump && data.checkId && onOpenCheck ? (
            <Button
              onClick={() => onOpenCheck(data.checkId!)}
              tooltip={strings.checks.openCheckTooltip}
              size="sm"
            >
              <span>{strings.checks.openCheck}</span>
              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
            </Button>
          ) : null}
        </span>
      </div>

      {data.evidence ? (
        <MarkdownBody
          content={data.evidence}
          compact
          className="rounded-lg border border-line bg-input/60 px-2.5 py-1.5 text-xs text-fg-secondary"
        />
      ) : null}

      {data.failedItems.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {data.failedItems.map((item, index) => {
            const tierLabel =
              item.tier === "main" ? strings.checks.mainTier : strings.checks.subTier
            const tierTip =
              item.tier === "main"
                ? strings.checks.itemTierMainTooltip
                : strings.checks.itemTierSubTooltip
            return (
              <li
                key={`${data.checkTitle}:${index}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-bg/70 p-2"
              >
                <div className="flex items-start gap-1.5 text-xs leading-snug text-fg-secondary">
                  <X className={`mt-0.5 size-3 shrink-0 ${toneText}`} aria-hidden="true" />
                  <span
                    data-tooltip={tierTip}
                    className={`mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium ${
                      item.tier === "main" ? "text-accent" : "text-fg-muted"
                    }`}
                  >
                    <TierIcon tier={item.tier} className="size-3" />
                    <span>{tierLabel}</span>
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {item.header ? (
                      <span data-tone="neutral" className="fui-badge mr-1.5">
                        {item.header}
                      </span>
                    ) : null}
                    {item.text}
                  </span>
                </div>

                {item.note ? (
                  <p
                    className={`ml-5 rounded-r border-l-2 px-2 py-1 text-[12.5px] leading-snug whitespace-pre-wrap text-fg select-text ${noteClasses}`}
                  >
                    {item.note}
                  </p>
                ) : (
                  <p className="ml-5 text-xs italic text-fg-muted">
                    {strings.checks.noFailureNote}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
