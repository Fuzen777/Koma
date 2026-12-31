import { useId, useState, type ReactNode } from "react"
import { Sparkles } from "lucide-react"
import { playCompletionChime, playNotificationChime } from "@fuzen/ui/core"
import { useQueryClient } from "@tanstack/react-query"
import { Button, DataLocationRow, WhatsNewAboutCard, Select, ToggleSwitch, NumberStepper } from "@fuzen/ui/react"
import { formatApiError, moveDataLocation, openDataFolder, openExternalUrl, releasePageOf, sendTestNotification } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { DesktopNotificationMode } from "../bindings/DesktopNotificationMode"
import type { NotificationCorner } from "../bindings/NotificationCorner"
import { AgentsMdCard } from "../components/AgentsMdCard"
import { AppearanceControls } from "../components/AppearanceControls"
import { BackupSettingsCard } from "../components/BackupSettingsCard"
import { BundledSkillCard } from "../components/BundledSkillCard"
import { CliPathRow } from "../components/CliPathRow"
import { CommitTextInput } from "../components/CommitTextInput"
import { IconOnlyLabelsSetting } from "../components/IconOnlyLabelsSetting"
import { McpSetupCard } from "../components/McpSetupCard"
import { SegmentedControl } from "../components/SegmentedControl"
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

/** Number preference that saves on every step, or when a typed value is committed. */
function SettingNumberField({
  label,
  hint,
  value,
  min,
  max,
  onCommit,
}: SettingNumberFieldProps) {
  const id = useId()
  return (
    <div className="flex flex-col items-start gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-fg">
        {label}
      </label>
      <NumberStepper id={id} value={value} min={min} max={max} onChange={onCommit} />
      <span className="text-xs text-fg-secondary">{hint}</span>
    </div>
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

      />
      <span className="text-xs text-fg-muted">{hint}</span>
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
        <ToggleSwitch
          checked={settings.hide_empty_triage_column ?? true}
          label={strings.settings.hideEmptyTriageLabel}
          description={strings.settings.hideEmptyTriageHint}
          onChange={(checked) => void savePreference({ hide_empty_triage_column: checked })}
        />
      </SettingsSection>

      <SettingsSection title={strings.settings.startupAndTrayHeading}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <ToggleSwitch
              checked={settings.tray_enabled}
              label={strings.settings.trayEnabledLabel}
              description={strings.settings.trayEnabledHint}
              onChange={(checked) => void savePreference({ tray_enabled: checked })}
            />
            <div
              className={`ml-6 flex flex-col gap-0.5 ${
                settings.tray_enabled ? "" : "opacity-50"
              }`}
            >
              <ToggleSwitch
                checked={settings.minimize_to_tray_on_close}
                disabled={!settings.tray_enabled}
                label={strings.settings.minimizeToTrayLabel}
                onChange={(checked) => void savePreference({ minimize_to_tray_on_close: checked })}
              />
              <p className="text-xs text-fg-muted">{strings.settings.minimizeToTrayHint}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <ToggleSwitch
                checked={settings.start_with_windows}
                label={strings.settings.startWithWindowsLabel}
                description={strings.settings.startWithWindowsHint}
                onChange={(checked) => void savePreference({ start_with_windows: checked })}
              />{devBuild ? (
                <p className="text-xs text-fg-muted">
                  {strings.settings.startWithWindowsDevHint}
                </p>
              ) : null}
            </div>
            <div
              className={`ml-6 flex flex-col gap-0.5 ${
                settings.start_with_windows ? "" : "opacity-50"
              }`}
            >
              <ToggleSwitch
                checked={settings.start_minimized_to_tray}
                disabled={!settings.start_with_windows}
                label={strings.settings.startMinimizedToTrayLabel}
                onChange={(checked) => void savePreference({ start_minimized_to_tray: checked })}
              />
              <p className="text-xs text-fg-muted">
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
        <ToggleSwitch
          checked={settings.subproject_icons_from_names}
          label={strings.settings.subprojectIconsFromNamesLabel}
          description={strings.settings.subprojectIconsFromNamesHint}
          onChange={(checked) => void savePreference({ subproject_icons_from_names: checked })}
        />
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
        <IconOnlyLabelsSetting
          settings={settings}
          onChange={(next) => void savePreference({ icon_only_labels: next })}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleSwitch
            className="min-w-0 flex-1"
            checked={Boolean(settings.always_show_button_labels)}
            label={strings.settings.alwaysShowButtonLabels}
            description={strings.settings.alwaysShowButtonLabelsHint}
            onChange={(checked) => void savePreference({ always_show_button_labels: checked })}
          />

          <Button
            disabled={
              (settings.learned_icon_actions ?? []).length === 0 &&
              Object.keys(settings.icon_action_uses ?? {}).length === 0
            }
            tooltip={strings.settings.resetLearnedIconsHint}
            onClick={() => {
              void savePreference({ learned_icon_actions: [], icon_action_uses: {} }).then(() => {
                pushToast({
                  tone: "info",
                  title: strings.settings.resetLearnedIconsToastTitle,
                })
              })
            }}
          >
            {strings.settings.resetLearnedIcons}
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.sidebarHeading}>
        <div>
          <h3 className="text-xs font-medium text-fg-secondary">{strings.settings.sidebarBadgesHeading}</h3>
          <p className="mt-1 text-xs text-fg-muted">{strings.settings.sidebarBadgesHint}</p>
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
                    className="size-3.5 accent-accent-fill"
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
                className="size-3.5 accent-accent-fill"
              />
              <span>{strings.settings.sidebarAgentReadyBadgeLabel}</span>
            </label>
          </div>
        </div>
        <div>
          <h3 className="text-xs font-medium text-fg-secondary">{strings.settings.sidebarIconsHeading}</h3>
          <div className="mt-2 flex flex-col gap-0.5">
            <ToggleSwitch
              checked={settings.sidebar_round_file_icons ?? true}
              label={strings.settings.sidebarRoundFileIconsLabel}
              onChange={(checked) => void savePreference({ sidebar_round_file_icons: checked })}
            />
            <p className="text-xs text-fg-muted">{strings.settings.sidebarRoundFileIconsHint}</p>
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
          <p className="text-xs text-fg-muted">{strings.notifications.desktopModeHint}</p>
          <SegmentedControl
                className="mt-1"
                label={strings.notifications.desktopModeLabel}
                hideLabel
                options={(["custom", "native", "off"] as const satisfies readonly DesktopNotificationMode[]).map((value) => ({
                  value,
                  label: strings.notifications.modes[value],
                }))}
                value={settings.desktop_notification_mode ?? "custom"}
                onChange={(value) => void savePreference({ desktop_notification_mode: value })}
              />
        </div>

        {(settings.desktop_notification_mode ?? "custom") === "custom" ? (
          <div className="flex flex-col gap-2.5 border-t border-line pt-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-fg">{strings.notifications.cornerLabel}</span>
              <SegmentedControl
                className="mt-1"
                label={strings.notifications.cornerLabel}
                hideLabel
                options={(["br", "tr", "bl", "tl"] as const satisfies readonly NotificationCorner[]).map((value) => ({
                  value,
                  label: strings.notifications.corners[value],
                }))}
                value={settings.notification_corner ?? "br"}
                onChange={(value) => void savePreference({ notification_corner: value })}
              />
            </div>
            <ToggleSwitch
              checked={settings.notification_show_countdown ?? true}
              label={strings.notifications.showCountdownLabel}
              onChange={(checked) => void savePreference({ notification_show_countdown: checked })}
            />
            <div className="flex flex-wrap items-center gap-3">
              <ToggleSwitch
                className="min-w-0 flex-1"
                checked={settings.notification_sound ?? false}
                label={strings.notifications.soundLabel}
                onChange={(checked) => void savePreference({ notification_sound: checked })}
              />
              <Button
                onClick={() => playNotificationChime("info")}
                size="sm"
              >
                {strings.notifications.testSound}
              </Button>
            </div>
            <ToggleSwitch
              checked={settings.notification_keep_history ?? true}
              label={strings.notifications.keepHistoryLabel}
              description={strings.notifications.keepHistoryHint}
              onChange={(checked) => void savePreference({ notification_keep_history: checked })}
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.notifications.eventsHeading}
          </span>
          <ToggleSwitch
            checked={settings.notify_review_ready ?? true}
            label={strings.notifications.reviewReadyLabel}
            onChange={(checked) => void savePreference({ notify_review_ready: checked })}
          />
          <div className="flex flex-col gap-1.5">
            <ToggleSwitch
              checked={settings.notify_work_complete ?? true}
              label={strings.notifications.workCompleteLabel}
              onChange={(checked) => void savePreference({ notify_work_complete: checked })}
            />
            <div className="flex flex-wrap items-center gap-3 pl-5">
              <ToggleSwitch
                className="min-w-0 flex-1"
                checked={settings.notify_work_complete_sound ?? true}
                label={strings.notifications.workCompleteSoundLabel}
                onChange={(checked) => void savePreference({ notify_work_complete_sound: checked })}
              />
              <Button
                onClick={() => playCompletionChime()}
                size="sm"
              >
                {strings.notifications.testCompletionChime}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-line pt-3">
          <Button
            onClick={() => void sendTestNotification()}
            size="sm"
          >
            {strings.notifications.sendTest}
          </Button>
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
          <Button
            onClick={() => onOpenOnboarding()}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{strings.onboarding.runAgain}</span>
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection title={strings.settings.tasksAndCommentsHeading}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.settings.followUpTemplateLabel}
            </span>
            <Select
              value={settings.follow_up_template ?? ""}
              options={[
                { value: "", label: strings.settings.followUpUsesDefault },
                ...settings.global_templates.map((template) => ({ value: template.id, label: template.name })),
              ]}
              onChange={(next) =>
                void savePreference({ follow_up_template: next || undefined })}
            />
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
