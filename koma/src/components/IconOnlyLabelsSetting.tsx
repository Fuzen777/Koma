import { ToggleSwitch } from "@fuzen/ui/react"
import type { AppSettings } from "../bindings/AppSettings"
import { toggleIconOnlyLabel } from "../cardLabels"
import { BUILTIN_LABEL_ICONS } from "../labelIcons"
import { strings } from "../strings"
import { formatLabelName } from "../taskUtils"
import { resolveLabelColor } from "../taxonomyColors"
import { LabelIcon } from "./LabelIcon"

interface IconOnlyLabelsSettingProps {
  settings: AppSettings
  onChange: (next: string[]) => void
}

/** One switch per built-in label, for showing it as an icon in the header of task cards. */
export function IconOnlyLabelsSetting({ settings, onChange }: IconOnlyLabelsSettingProps) {
  return (
    <div>
      <h3 className="text-[13px] font-medium text-fg">{strings.settings.iconOnlyLabelsHeading}</h3>
      <p className="mt-1 text-xs text-fg-secondary">{strings.settings.iconOnlyLabelsHint}</p>
      <div className="mt-3 grid max-w-2xl grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-3">
        {Object.keys(BUILTIN_LABEL_ICONS).map((labelId) => (
          <ToggleSwitch
            key={labelId}
            className="flex-row-reverse"
            checked={(settings.icon_only_labels ?? []).includes(labelId)}
            label={
              <span className="inline-flex items-center gap-2">
                <span
                  style={{ color: resolveLabelColor(labelId) ?? undefined }}
                  className="inline-flex text-fg-secondary"
                >
                  <LabelIcon labelId={labelId} className="size-3.5" />
                </span>
                {settings.global_taxonomy.labels.find((label) => label.id === labelId)?.label ??
                  formatLabelName(undefined, labelId)}
              </span>
            }
            onChange={(checked) =>
              onChange(toggleIconOnlyLabel(settings.icon_only_labels, labelId, checked))
            }
          />
        ))}
      </div>
    </div>
  )
}
