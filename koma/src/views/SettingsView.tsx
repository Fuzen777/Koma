import { useState, type ReactNode } from "react"
import { Sparkles } from "lucide-react"
import { playCompletionChime, playNotificationChime } from "@fuzen/ui/core"
import { useQueryClient } from "@tanstack/react-query"
import { DataLocationRow, WhatsNewAboutCard } from "@fuzen/ui/react"
import { formatApiError, moveDataLocation, openDataFolder, openExternalUrl, releasePageOf, sendTestNotification } from "../api"
import { clearPendingLearnedActions } from "../actionIcons"
import type { AppSettings } from "../bindings/AppSettings"
import type { DesktopNotificationMode } from "../bindings/DesktopNotificationMode"
import type { NotificationCorner } from "../bindings/NotificationCorner"
import { AgentsMdCard } from "../components/AgentsMdCard"
import { AppearanceControls } from "../components/AppearanceControls"
import { BackupSettingsCard } from "../components/BackupSettingsCard"
import { BundledSkillCard } from "../components/BundledSkillCard"
import { CliPathRow } from "../components/CliPathRow"
import { CommitTextInput } from "../components/CommitTextInput"
import { McpSetupCard } from "../components/McpSetupCard"
import { SettingsTabBar } from "../components/SettingsTabBar"
import { ShortcutsSettingsSection } from "../components/ShortcutsSettingsSection"
import type { SettingsTab } from "../navigation"
import type { OnboardingStep } from "../onboarding"
import { useAppMeta, useIsDevBuild, usePatchSettings, useSaveSettings, useSettings } from "../queries"
import { useKomaUpdater } from "../UpdaterContext"
import { KOMA_APP_ICON_SVG, KOMA_DEV_ICON_SVG } from "../whatsNew"
import { SIDEBAR_BADGE_GROUPS } from "../sidebarBadges"
import { strings } from "../strings"
import { MAX_CARD_TITLE_LINES, MIN_CARD_TITLE_LINES, clampCardTitleLines } from "../taskUtils"
import { useToast } from "../toast"

interface SettingNumberFieldProps {
  label: string
  hint: string
  value: number
  min: number
  max: number
  onCommit: (value: number) => void
}

/** Number preference that saves when the field loses focus or Enter is pressed. */
function SettingNumberField({
  label,
  hint,
  value,
  min,
  max,
  onCommit,
}: SettingNumberFieldProps) {
  const [draft, setDraft] = useState(String(value))
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(String(value))
  }

  const commit = () => {
    const parsed = Number(draft)
    const next = Number.isFinite(parsed)
      ? Math.min(max, Math.max(min, Math.round(parsed)))
      : value
    setDraft(String(next))
    if (next !== value) {
      onCommit(next)
    }
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit()
          }
        }}
        className="tabular-nums h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
      />
      <span className="text-[11px] text-fg-muted">{hint}</span>
    </label>
  )
}

interface SettingTextFieldProps {
  label: string
  hint: string
  value: string
  placeholder?: string
  onCommit: (value: string) => void
}

/** Text preference that saves, trimmed, when the field loses focus or Enter is pressed. */
function SettingTextField({ label, hint, value, placeholder, onCommit }: SettingTextFieldProps) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      <CommitTextInput
        value={value}
        placeholder={placeholder}
        onCommit={onCommit}
        className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
      />
      <span className="text-[11px] text-fg-muted">{hint}</span>
    </label>
  )
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      {children}
    </section>
  )
}

/** Saves a preference as soon as it changes; only failures are reported. */
function useSavePreference(settings: AppSettings) {
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  return async (patch: Partial<AppSettings>) => {
    try {
      await saveSettings.mutateAsync({ ...settings, ...patch })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.preferencesSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }
}

function GeneralTab({ settings }: { settings: AppSettings }) {
  const savePreference = useSavePreference(settings)
  const { data: devBuild = false } = useIsDevBuild()

  return (
    <>
      <SettingsSection title={strings.settings.boardHeading}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingNumberField
            label={strings.views.doneCutoffDaysLabel}
            hint={strings.settings.doneCutoffDaysHint}
            value={settings.done_board_days}
            min={0}
            max={3650}
            onCommit={(next) => void savePreference({ done_board_days: next })}
          />
          <SettingNumberField
            label={strings.views.doneCutoffLimitLabel}
            hint={strings.settings.doneCutoffLimitHint}
            value={settings.done_board_limit}
            min={1}
            max={500}
            onCommit={(next) => void savePreference({ done_board_limit: next })}
          />
        </div>
        <div className="flex flex-col gap-0.5">
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              checked={settings.hide_empty_triage_column ?? true}
              onChange={(event) =>
                void savePreference({ hide_empty_triage_column: event.target.checked })
              }
              className="size-3.5 rounded border-line accent-accent"
            />
            <span>{strings.settings.hideEmptyTriageLabel}</span>
          </label>
          <p className="text-[11px] text-fg-muted">{strings.settings.hideEmptyTriageHint}</p>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.startupAndTrayHeading}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={settings.tray_enabled}
                  onChange={(event) =>
                    void savePreference({ tray_enabled: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.settings.trayEnabledLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.settings.trayEnabledHint}</p>
            </div>
            <div
              className={`ml-6 flex flex-col gap-0.5 ${
                settings.tray_enabled ? "" : "opacity-50"
              }`}
            >
              <label
                className={`flex w-fit items-center gap-2 text-xs text-fg ${
                  settings.tray_enabled ? "cursor-pointer" : "cursor-not-allowed"
                }`}
              >
                <input
                  type="checkbox"
                  checked={settings.minimize_to_tray_on_close}
                  disabled={!settings.tray_enabled}
                  onChange={(event) =>
                    void savePreference({ minimize_to_tray_on_close: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.settings.minimizeToTrayLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.settings.minimizeToTrayHint}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={settings.start_with_windows}
                  onChange={(event) =>
                    void savePreference({ start_with_windows: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.settings.startWithWindowsLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.settings.startWithWindowsHint}</p>
              {devBuild ? (
                <p className="text-[11px] text-fg-muted">
                  {strings.settings.startWithWindowsDevHint}
                </p>
              ) : null}
            </div>
            <div
              className={`ml-6 flex flex-col gap-0.5 ${
                settings.start_with_windows ? "" : "opacity-50"
              }`}
            >
              <label
                className={`flex w-fit items-center gap-2 text-xs text-fg ${
                  settings.start_with_windows ? "cursor-pointer" : "cursor-not-allowed"
                }`}
              >
                <input
                  type="checkbox"
                  checked={settings.start_minimized_to_tray}
                  disabled={!settings.start_with_windows}
                  onChange={(event) =>
                    void savePreference({ start_minimized_to_tray: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.settings.startMinimizedToTrayLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">
                {strings.settings.startMinimizedToTrayHint}
              </p>
            </div>
          </div>
        </div>
      </SettingsSection>
    </>
  )
}

function AppearanceTab({ settings }: { settings: AppSettings }) {
  const savePreference = useSavePreference(settings)
  const { pushToast } = useToast()

  return (
    <>
      <SettingsSection title={strings.settings.themeAndBackdropHeading}>
        <AppearanceControls settings={settings} />
      </SettingsSection>

      <SettingsSection title={strings.settings.iconsHeading}>
        <div className="flex flex-col gap-0.5">
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              checked={settings.subproject_icons_from_names}
              onChange={(event) =>
                void savePreference({ subproject_icons_from_names: event.target.checked })
              }
              className="size-3.5 rounded border-line accent-accent"
            />
            <span>{strings.settings.subprojectIconsFromNamesLabel}</span>
          </label>
          <p className="text-[11px] text-fg-muted">
            {strings.settings.subprojectIconsFromNamesHint}
          </p>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.cardsAndButtonsHeading}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingNumberField
            label={strings.settings.cardTitleLinesLabel}
            hint={strings.settings.cardTitleLinesHint}
            value={clampCardTitleLines(settings.card_title_lines)}
            min={MIN_CARD_TITLE_LINES}
            max={MAX_CARD_TITLE_LINES}
            onCommit={(next) => void savePreference({ card_title_lines: next })}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={Boolean(settings.always_show_button_labels)}
                onChange={(event) =>
                  void savePreference({ always_show_button_labels: event.target.checked })
                }
                className="size-3.5 rounded border-line accent-accent"
              />
              <span>{strings.settings.alwaysShowButtonLabels}</span>
            </label>
            <p className="text-[11px] text-fg-muted">
              {strings.settings.alwaysShowButtonLabelsHint}
            </p>
          </div>

          <button
            type="button"
            disabled={(settings.learned_icon_actions ?? []).length === 0}
            title={strings.settings.resetLearnedIconsHint}
            onClick={() => {
              clearPendingLearnedActions()
              void savePreference({ learned_icon_actions: [] }).then(() => {
                pushToast({
                  tone: "info",
                  title: strings.settings.resetLearnedIconsToastTitle,
                })
              })
            }}
            className="inline-flex h-8 items-center rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
          >
            {strings.settings.resetLearnedIcons}
          </button>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.sidebarHeading}>
        <div>
          <h3 className="text-xs font-medium text-fg-secondary">{strings.settings.sidebarBadgesHeading}</h3>
          <p className="mt-1 text-[11px] text-fg-muted">{strings.settings.sidebarBadgesHint}</p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {SIDEBAR_BADGE_GROUPS.map((group) => {
              const chosen = settings.sidebar_badge_groups.includes(group)
              return (
                <label
                  key={group}
                  className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-secondary"
                >
                  <input
                    type="checkbox"
                    checked={chosen}
                    onChange={() =>
                      void savePreference({
                        sidebar_badge_groups: SIDEBAR_BADGE_GROUPS.filter((g) =>
                          g === group ? !chosen : settings.sidebar_badge_groups.includes(g),
                        ),
                      })
                    }
                  />
                  <span>{strings.projectsPage.groupCounts[group]}</span>
                </label>
              )
            })}
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={settings.sidebar_show_agent_ready_badge ?? true}
                onChange={(event) =>
                  void savePreference({ sidebar_show_agent_ready_badge: event.target.checked })
                }
              />
              <span>{strings.settings.sidebarAgentReadyBadgeLabel}</span>
            </label>
          </div>
        </div>
        <div>
          <h3 className="text-xs font-medium text-fg-secondary">{strings.settings.sidebarIconsHeading}</h3>
          <div className="mt-2 flex flex-col gap-0.5">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={settings.sidebar_round_file_icons ?? true}
                onChange={(event) =>
                  void savePreference({ sidebar_round_file_icons: event.target.checked })
                }
                className="size-3.5 rounded border-line accent-accent"
              />
              <span>{strings.settings.sidebarRoundFileIconsLabel}</span>
            </label>
            <p className="text-[11px] text-fg-muted">{strings.settings.sidebarRoundFileIconsHint}</p>
          </div>
        </div>
      </SettingsSection>
    </>
  )
}

function NotificationsTab({ settings }: { settings: AppSettings }) {
  const savePreference = useSavePreference(settings)

  return (
    <SettingsSection title={strings.notifications.heading}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-fg">{strings.notifications.desktopModeLabel}</span>
          <p className="text-[11px] text-fg-muted">{strings.notifications.desktopModeHint}</p>
          <div className="mt-1 inline-flex w-fit items-center gap-0.5 rounded-lg border border-line bg-input p-0.5">
            {(["custom", "native", "off"] as const satisfies readonly DesktopNotificationMode[]).map(
              (mode) => {
                const active = (settings.desktop_notification_mode ?? "custom") === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void savePreference({ desktop_notification_mode: mode })}
                    className={`h-6 rounded-md px-2.5 text-xs font-medium transition-colors ${
                      active ? "bg-active text-fg" : "text-fg-secondary hover:text-fg"
                    }`}
                  >
                    {strings.notifications.modes[mode]}
                  </button>
                )
              },
            )}
          </div>
        </div>

        {(settings.desktop_notification_mode ?? "custom") === "custom" ? (
          <div className="flex flex-col gap-2.5 border-t border-line pt-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-fg">{strings.notifications.cornerLabel}</span>
              <div className="mt-1 inline-flex w-fit items-center gap-0.5 rounded-lg border border-line bg-input p-0.5">
                {(["br", "tr", "bl", "tl"] as const satisfies readonly NotificationCorner[]).map(
                  (corner) => {
                    const active = (settings.notification_corner ?? "br") === corner
                    return (
                      <button
                        key={corner}
                        type="button"
                        aria-pressed={active}
                        onClick={() => void savePreference({ notification_corner: corner })}
                        className={`h-6 rounded-md px-2.5 text-xs font-medium transition-colors ${
                          active ? "bg-active text-fg" : "text-fg-secondary hover:text-fg"
                        }`}
                      >
                        {strings.notifications.corners[corner]}
                      </button>
                    )
                  },
                )}
              </div>
            </div>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={settings.notification_show_countdown ?? true}
                onChange={(event) =>
                  void savePreference({ notification_show_countdown: event.target.checked })
                }
                className="size-3.5 rounded border-line accent-accent"
              />
              <span>{strings.notifications.showCountdownLabel}</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={settings.notification_sound ?? false}
                  onChange={(event) =>
                    void savePreference({ notification_sound: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.notifications.soundLabel}</span>
              </label>
              <button
                type="button"
                onClick={() => playNotificationChime("info")}
                className="h-6 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                {strings.notifications.testSound}
              </button>
            </div>
            <div className="flex flex-col gap-0.5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={settings.notification_keep_history ?? true}
                  onChange={(event) =>
                    void savePreference({ notification_keep_history: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.notifications.keepHistoryLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.notifications.keepHistoryHint}</p>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.notifications.eventsHeading}
          </span>
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              checked={settings.notify_review_ready ?? true}
              onChange={(event) =>
                void savePreference({ notify_review_ready: event.target.checked })
              }
              className="size-3.5 rounded border-line accent-accent"
            />
            <span>{strings.notifications.reviewReadyLabel}</span>
          </label>
          <div className="flex flex-col gap-1.5">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={settings.notify_work_complete ?? true}
                onChange={(event) =>
                  void savePreference({ notify_work_complete: event.target.checked })
                }
                className="size-3.5 rounded border-line accent-accent"
              />
              <span>{strings.notifications.workCompleteLabel}</span>
            </label>
            <div className="flex flex-wrap items-center gap-3 pl-5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={settings.notify_work_complete_sound ?? true}
                  onChange={(event) =>
                    void savePreference({ notify_work_complete_sound: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.notifications.workCompleteSoundLabel}</span>
              </label>
              <button
                type="button"
                onClick={() => playCompletionChime()}
                className="h-6 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                {strings.notifications.testCompletionChime}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-line pt-3">
          <button
            type="button"
            onClick={() => void sendTestNotification()}
            className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
          >
            {strings.notifications.sendTest}
          </button>
        </div>
      </div>
    </SettingsSection>
  )
}

function SetupTab({
  settings,
  onOpenOnboarding,
}: {
  settings: AppSettings
  onOpenOnboarding: (step?: OnboardingStep) => void
}) {
  const savePreference = useSavePreference(settings)

  const { data: devBuild = false } = useIsDevBuild()
  return (
    <>
      <SettingsSection title={strings.settings.setupWizardHeading}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-secondary">{strings.settings.setupWizardHint}</p>
          <button
            type="button"
            onClick={() => onOpenOnboarding()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{strings.onboarding.runAgain}</span>
          </button>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.tasksAndCommentsHeading}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.settings.followUpTemplateLabel}
            </span>
            <select
              value={settings.follow_up_template ?? ""}
              onChange={(event) =>
                void savePreference({ follow_up_template: event.target.value || undefined })
              }
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              <option value="">{strings.settings.followUpUsesDefault}</option>
              {settings.global_templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-fg-muted">{strings.settings.followUpTemplateHint}</span>
          </label>
          <SettingTextField
            label={strings.settings.commentAuthorNameLabel}
            hint={strings.settings.commentAuthorNameHint}
            value={settings.comment_author_name}
            placeholder={strings.taskDrawer.authorHuman}
            onCommit={(next) => void savePreference({ comment_author_name: next })}
          />
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.agentSetupHeading}>
        <p className="-mt-3 text-xs text-fg-secondary">{strings.settings.agentSetupSubtitle}</p>
        {devBuild ? (
          <p className="text-xs text-fg-muted">{strings.settings.agentSetupDevHint}</p>
        ) : (
          <>
            <CliPathRow />
            <AgentsMdCard />
            <BundledSkillCard />
            <McpSetupCard />
          </>
        )}
      </SettingsSection>
    </>
  )
}

function AboutTab({
  settings,
  onOpenWhatsNew,
  hasUnseenWhatsNew,
}: {
  settings: AppSettings
  onOpenWhatsNew: () => void
  hasUnseenWhatsNew: boolean
}) {
  const queryClient = useQueryClient()
  const { data: meta } = useAppMeta()
  const { data: devBuild = false } = useIsDevBuild()
  const patchSettings = usePatchSettings()
  const {
    controller: updater,
    openOffer,
    safeApplyUpdate,
    safeRepairInstall,
    safeSwitchToPortable,
  } = useKomaUpdater()
  const [movingData, setMovingData] = useState(false)
  const [dataLocationError, setDataLocationError] = useState<string | null>(null)

  const handleMoveData = async (toLocal: boolean) => {
    setDataLocationError(null)
    setMovingData(true)
    try {
      await moveDataLocation(toLocal)
    } catch (error) {
      setDataLocationError(formatApiError(error))
      setMovingData(false)
    }
  }

  const handleOpenDataFolder = async () => {
    setDataLocationError(null)
    try {
      await openDataFolder()
    } catch (error) {
      setDataLocationError(formatApiError(error))
    }
  }

  const handleSwitchToPortable = async () => {
    await safeSwitchToPortable()
    await queryClient.invalidateQueries({ queryKey: ["appMeta"] })
  }

  if (!meta) {
    return null
  }

  return (
    <>
      <WhatsNewAboutCard
        appName={meta.name}
        appIcon={devBuild ? KOMA_DEV_ICON_SVG : KOMA_APP_ICON_SVG}
        version={meta.version}
        hasUnseen={hasUnseenWhatsNew}
        autoOpen={settings.whats_new_auto_open}
        onOpenWhatsNew={onOpenWhatsNew}
        onToggleAutoOpen={(nextValue) =>
          patchSettings.mutate({ whats_new_auto_open: nextValue })
        }
        updater={
          updater?.snapshot && !devBuild
            ? {
                snapshot: updater.snapshot,
                idleActivityDetail: strings.updater.idleActivityDetail,
                onCheckNow: () => void updater.checkNow(),
                onViewUpdate: openOffer,
                onDownloadAndInstall: () => void updater.download(),
                onCancelDownload: () => void updater.cancel(),
                onRestartToUpdate: () => void safeApplyUpdate(),
                onRetry: () => void updater.download(),
                onOpenReleasePage: () => {
                  const target = updater.snapshot?.targetVersion
                  if (target) void openExternalUrl(releasePageOf(target))
                },
                onSwitchToPortable: () => void handleSwitchToPortable(),
                onRepairInstallation: () => void safeRepairInstall(),
                onChangeMode: (mode) => void updater.setMode(mode),
              }
            : undefined
        }
      />
      <DataLocationRow
        state={{
          dataLocation: meta.dataLocation === "local" ? "local" : "appdata",
          canUseLocalData: meta.canUseLocalData,
          dataFolder: meta.dataFolder,
          otherDataFolder: meta.otherDataFolder,
          readOnlyReason: meta.readOnlyReason ?? null,
        }}
        busy={movingData}
        error={dataLocationError}
        openFolderLabel={strings.updater.openDataFolder}
        onOpenFolder={() => void handleOpenDataFolder()}
        onMoveData={(toLocal) => void handleMoveData(toLocal)}
      />
      <BackupSettingsCard />
    </>
  )
}

/** App-wide preferences. Everything about individual projects lives on the Projects page. */
export function SettingsView({
  activeTab,
  onSelectTab,
  onOpenOnboarding,
  onOpenWhatsNew,
  hasUnseenWhatsNew,
}: {
  activeTab: SettingsTab
  onSelectTab: (tab: SettingsTab) => void
  /** Opens the setup wizard, optionally at one step. */
  onOpenOnboarding: (step?: OnboardingStep) => void
  /** Opens the changelog history browser. */
  onOpenWhatsNew: () => void
  /** True when newer release notes have not been opened or dismissed yet. */
  hasUnseenWhatsNew: boolean
}) {
  const { data: settings } = useSettings()

  const renderTab = (settings: AppSettings) => {
    switch (activeTab) {
      case "general":
        return <GeneralTab settings={settings} />
      case "appearance":
        return <AppearanceTab settings={settings} />
      case "notifications":
        return <NotificationsTab settings={settings} />
      case "shortcuts":
        return <ShortcutsSettingsSection settings={settings} />
      case "setup":
        return <SetupTab settings={settings} onOpenOnboarding={onOpenOnboarding} />
      case "about":
        return (
          <AboutTab
            settings={settings}
            onOpenWhatsNew={onOpenWhatsNew}
            hasUnseenWhatsNew={hasUnseenWhatsNew}
          />
        )
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-col gap-3 px-6 pt-6">
        <h1 className="text-xl font-semibold text-fg">{strings.views.settingsTitle}</h1>
        <SettingsTabBar
          activeTab={activeTab}
          markedTabs={hasUnseenWhatsNew ? { about: strings.settings.unseenWhatsNew } : {}}
          onSelect={onSelectTab}
        />
      </div>
      <div
        key={activeTab}
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
        className="koma-scroll relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6 pt-5"
      >
        {settings ? renderTab(settings) : null}
      </div>
    </div>
  )
}
