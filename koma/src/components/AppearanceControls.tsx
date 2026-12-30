import { BACKDROP_PER_THEME_NOTE } from "@fuzen/ui/core"
import { BackdropPicker, useBackdropChoice } from "@fuzen/ui/tauri/react"
import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { ThemeMode } from "../bindings/ThemeMode"
import { setThemeMode, useEffectiveTheme } from "../colorScheme"
import { usePatchSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { SegmentedControl } from "./SegmentedControl"

const THEME_MODES: readonly ThemeMode[] = ["auto", "dark", "light"]

/** Theme and window transparency, shared by Settings and the setup wizard. Each saves at once. */
export function AppearanceControls({ settings }: { settings: AppSettings }) {
  const patchTheme = usePatchSettings()
  const { pushToast } = useToast()
  const [backdrop, saveBackdrop] = useBackdropChoice(useEffectiveTheme())

  return (
    <>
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
          setThemeMode(mode)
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
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-medium text-fg">{strings.settings.backdrop}</span>
        <span className="text-xs text-fg-secondary">{strings.settings.backdropHint}</span>
        <span className="text-xs text-fg-secondary">{BACKDROP_PER_THEME_NOTE}</span>
      </div>
      <BackdropPicker {...backdrop} ariaLabel={strings.settings.backdrop} onChange={saveBackdrop} />
    </div>
    </>
  )
}
