import { AlertTriangle, ExternalLink, X } from "lucide-react"
import type { ResolvedCheckReturn } from "../checkReturnComment"
import { strings } from "../strings"
import { TierIcon } from "./CheckBadges"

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
  const badgeClasses = isPartial
    ? "border-warning-border bg-warning-soft text-warning"
    : "border-danger-border bg-danger-soft text-danger"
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
            className={`inline-flex h-5 items-center rounded border px-1.5 text-[10px] leading-none font-medium ${badgeClasses}`}
          >
            {resultLabel}
          </span>
          {data.failedItems.length > 0 ? (
            <span className="tabular-nums inline-flex h-5 items-center rounded border border-line bg-input px-1.5 text-[10px] leading-none font-medium text-fg-secondary">
              {strings.checks.failedCountBadge(data.failedItems.length)}
            </span>
          ) : null}
          {canJump && data.checkId && onOpenCheck ? (
            <button
              type="button"
              onClick={() => onOpenCheck(data.checkId!)}
              data-tooltip={strings.checks.openCheckTooltip}
              className="koma-pressable inline-flex h-[22px] items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-accent-border hover:bg-input-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              <span>{strings.checks.openCheck}</span>
              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </div>

      {data.evidence ? (
        <p className="rounded-lg border border-line bg-input/60 px-2.5 py-1.5 text-xs leading-relaxed whitespace-pre-wrap text-fg-secondary select-text">
          {data.evidence}
        </p>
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
                    className={`mt-0.5 inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium ${
                      item.tier === "main" ? "text-accent" : "text-fg-muted"
                    }`}
                  >
                    <TierIcon tier={item.tier} className="size-3" />
                    <span>{tierLabel}</span>
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {item.header ? (
                      <span className="mr-1.5 inline-block rounded border border-line bg-input px-1 py-px text-[10px] leading-tight font-medium text-fg-muted align-baseline">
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
                  <p className="ml-5 text-[11px] italic text-fg-muted">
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
