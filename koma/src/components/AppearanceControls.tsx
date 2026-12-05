import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { BackdropMode } from "../bindings/BackdropMode"
import type { ThemeMode } from "../bindings/ThemeMode"
import { switchThemeMode } from "../colorScheme"
import { usePatchSettings, useSaveSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { SegmentedControl } from "./SegmentedControl"

const BACKDROP_MODES: readonly BackdropMode[] = ["mica", "acrylic", "off"]
const THEME_MODES: readonly ThemeMode[] = ["auto", "dark", "light"]

/** Theme and backdrop choices, shared by Settings and the setup wizard. Each saves at once. */
export function AppearanceControls({ settings }: { settings: AppSettings }) {
  const saveSettings = useSaveSettings()
  const patchTheme = usePatchSettings()
  const { pushToast } = useToast()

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
    </>
  )
}
