import { useEffect, useState } from "react"
import { Check, ClipboardCopy } from "lucide-react"
import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { BackdropMode } from "../bindings/BackdropMode"
import type { ThemeMode } from "../bindings/ThemeMode"
import { switchThemeMode } from "../colorScheme"
import { CommitTextInput } from "../components/CommitTextInput"
import type { CustomBoardColumn } from "../bindings/CustomBoardColumn"
import { customLayoutOptions } from "../boardMath"
import { CustomLayoutEditor } from "../components/CustomLayoutEditor"
import { SegmentedControl } from "../components/SegmentedControl"
import { useAppMeta, usePatchSettings, useProjects, useSaveSettings, useSettings } from "../queries"
import {
  NEW_TASK_SHORTCUT_OPTIONS,
  normalizeNewTaskShortcut,
  type NewTaskShortcutId,
} from "../shortcuts"
import { SIDEBAR_BADGE_GROUPS } from "../sidebarBadges"
import { strings } from "../strings"
import { MAX_CARD_TITLE_LINES, MIN_CARD_TITLE_LINES, clampCardTitleLines } from "../taskUtils"
import { useToast } from "../toast"

const BACKDROP_MODES: readonly BackdropMode[] = ["mica", "acrylic", "off"]
const THEME_MODES: readonly ThemeMode[] = ["auto", "dark", "light"]

const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      koma: {
        command: "koma",
        args: ["mcp"],
      },
    },
  },
  null,
  2,
)

const AGENTS_SNIPPET = [
  "## Issue Tracking (Koma)",
  "",
  "- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.",
  "- Use the `koma` MCP server (`koma mcp`) for structured updates and comments.",
  "- Log implementation notes with `koma_add_comment` (`author_type: \"agent\"`) instead of overwriting descriptions.",
  "- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.",
].join("\n")

function CopyableCodeBlock({ title, content }: { title: string; content: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const handleCopy = () => {
    void navigator.clipboard?.writeText(content).then(() => setCopied(true))
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-fg-secondary">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="size-3.5" aria-hidden="true" />
          )}
          <span>
            {copied ? strings.settings.copiedSnippet : strings.settings.copySnippet}
          </span>
        </button>
      </div>
      <pre className="koma-scroll overflow-x-auto font-mono text-[11px] leading-relaxed text-fg-secondary">
        {content}
      </pre>
    </div>
  )
}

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

function PreferencesCard({ settings }: { settings: AppSettings }) {
  const newTaskShortcut = normalizeNewTaskShortcut(settings.new_task_shortcut)
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  // Preferences save as soon as they change; only failures are reported.
  const savePreference = async (patch: Partial<AppSettings>) => {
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

  return (
    <section className="rounded-xl border border-line bg-card p-5">
      <h2 className="text-sm font-semibold text-fg">{strings.settings.preferencesHeading}</h2>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
        <SettingNumberField
          label={strings.settings.cardTitleLinesLabel}
          hint={strings.settings.cardTitleLinesHint}
          value={clampCardTitleLines(settings.card_title_lines)}
          min={MIN_CARD_TITLE_LINES}
          max={MAX_CARD_TITLE_LINES}
          onCommit={(next) => void savePreference({ card_title_lines: next })}
        />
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

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.settings.sidebarBadgesHeading}
        </h3>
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
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.settings.shortcutsHeading}
        </h3>
        <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-xs">
            <span className="text-fg-secondary">
              {strings.settings.commandPaletteShortcutLabel}
            </span>
            <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg">
              {strings.settings.commandPaletteShortcutValue}
            </kbd>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-xs">
            <span className="text-fg-secondary">
              {strings.settings.filterViewShortcutLabel}
            </span>
            <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg">
              {strings.settings.filterViewShortcutValue}
            </kbd>
          </div>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs">
              <span className="text-fg-secondary">
                {strings.settings.newTaskShortcutLabel}
              </span>
              <select
                aria-label={strings.settings.newTaskShortcutLabel}
                value={newTaskShortcut}
                onChange={(event) =>
                  void savePreference({
                    new_task_shortcut: event.target.value as NewTaskShortcutId,
                  })
                }
                className="h-6 rounded border border-line bg-input px-1.5 font-mono text-[11px] text-fg"
              >
                {NEW_TASK_SHORTCUT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </label>
        </div>
        <p className="mt-2 text-[11px] text-fg-muted">
          {strings.settings.newTaskShortcutHint}
        </p>
      </div>
    </section>
  )
}

/** The global Custom board layout, offering every tracked project's statuses and types. */
function CustomBoardCard({ settings }: { settings: AppSettings }) {
  const { data: projects = [] } = useProjects()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const options = customLayoutOptions(projects.map((project) => project.config))

  const saveLayout = (layout: CustomBoardColumn[]) =>
    patchSettings.mutate(
      { board_custom_layout: layout },
      {
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.customLayout.saveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
      <div>
        <h2 className="text-sm font-semibold text-fg">{strings.customLayout.heading}</h2>
        <p className="mt-1 text-xs text-fg-secondary">{strings.customLayout.globalHint}</p>
      </div>
      <CustomLayoutEditor
        layout={settings.board_custom_layout ?? []}
        statuses={options.statuses}
        types={options.types}
        onChange={saveLayout}
      />
    </section>
  )
}

/** App-wide preferences. Everything about individual projects lives on the Projects page. */
export function SettingsView() {
  const { data: meta } = useAppMeta()
  const { data: settings } = useSettings()
  const saveSettings = useSaveSettings()
  const patchTheme = usePatchSettings()
  const { pushToast } = useToast()

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg">{strings.views.settingsTitle}</h1>
          <p className="mt-1 text-sm text-fg-secondary">{strings.views.settingsSubtitle}</p>
        </div>
        {meta ? (
          <span className="rounded border border-line bg-input px-2.5 py-1 font-mono text-xs text-fg-muted">
            {meta.name} {meta.version}
          </span>
        ) : null}
      </div>

      {settings && (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
          <h2 className="text-sm font-semibold text-fg">{strings.settings.appearance}</h2>
          <div className="text-sm">
            <SegmentedControl
              className="flex-wrap justify-between"
              label={strings.theme.settingLabel}
              options={THEME_MODES.map((mode) => ({
                value: mode,
                label: strings.theme.modes[mode],
              }))}
              value={settings.theme ?? "auto"}
              onChange={(mode) => {
                switchThemeMode(mode)
                patchTheme.mutate(
                  { theme: mode },
                  {
                    onError: (error) =>
                      pushToast({
                        tone: "error",
                        title: strings.settings.preferencesSaveFailedTitle,
                        message: formatApiError(error),
                      }),
                  },
                )
              }}
            />
          </div>
          <div className="text-sm">
            <SegmentedControl
              className="flex-wrap justify-between"
              label={strings.settings.backdrop}
              options={BACKDROP_MODES.map((mode) => ({
                value: mode,
                label: strings.settings.backdropModes[mode],
              }))}
              value={settings.backdrop}
              disabled={saveSettings.isPending}
              onChange={(mode) =>
                saveSettings.mutate(
                  { ...settings, backdrop: mode },
                  {
                    onError: (error) =>
                      pushToast({
                        tone: "error",
                        title: strings.settings.preferencesSaveFailedTitle,
                        message: formatApiError(error),
                      }),
                  },
                )
              }
            />
          </div>
        </section>
      )}

      {settings ? (
        <PreferencesCard settings={settings} />
      ) : null}

      {settings ? <CustomBoardCard settings={settings} /> : null}

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold text-fg">
            {strings.settings.agentSetupHeading}
          </h2>
          <p className="mt-0.5 text-xs text-fg-secondary">
            {strings.settings.agentSetupSubtitle}
          </p>
        </div>

        <CopyableCodeBlock
          title={strings.settings.mcpConfigHeading}
          content={MCP_CONFIG_SNIPPET}
        />
        <CopyableCodeBlock
          title={strings.settings.agentsSnippetHeading}
          content={AGENTS_SNIPPET}
        />
      </section>
    </div>
  )
}
