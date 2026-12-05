import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { CustomBoardColumn } from "../bindings/CustomBoardColumn"
import { customLayoutOptions } from "../boardMath"
import { usePatchSettings, useProjects } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CustomLayoutEditor } from "./CustomLayoutEditor"

/** The global Custom board layout, offering every tracked project's statuses and types. */
export function CustomBoardCard({ settings }: { settings: AppSettings }) {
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
