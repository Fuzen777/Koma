import { useState } from "react"
import { Trash2 } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { strings } from "../strings"
import { projectSubprojects, SUBPROJECTS_SECTION_ID, subprojectIdFromName } from "../subprojects"
import { CommitTextInput } from "./CommitTextInput"
import { ExpandingIconButton } from "./ExpandingIconButton"

/** Project settings section listing subprojects: name, folder and agent description, all autosaved. */
export function SubprojectsEditor({
  config,
  onSave,
  onDeleteSubproject,
}: {
  config: ProjectConfig
  onSave: (subprojects: SubprojectDef[]) => void
  onDeleteSubproject: (subproject: SubprojectDef) => void
}) {
  const [newName, setNewName] = useState("")
  const subprojects = projectSubprojects(config)

  const patchAt = (index: number, changes: Partial<SubprojectDef>) =>
    onSave(subprojects.map((sub, i) => (i === index ? { ...sub, ...changes } : sub)))

  const handleAdd = () => {
    const name = newName.trim()
    if (!name) {
      return
    }
    onSave([...subprojects, { id: subprojectIdFromName(name, subprojects), name }])
    setNewName("")
  }

  return (
    <div id={SUBPROJECTS_SECTION_ID} className="flex scroll-mt-6 flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
        {strings.subprojects.heading}
      </h3>
      <p className="text-xs text-fg-muted">{strings.subprojects.hint}</p>

      {subprojects.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {subprojects.map((sub, idx) => (
            <div key={sub.id} className="grid grid-cols-[10rem_10rem_1fr_auto] items-center gap-1.5">
              <CommitTextInput
                aria-label={strings.subprojects.nameLabel}
                value={sub.name}
                allowEmpty={false}
                onCommit={(name) => patchAt(idx, { name })}
                className="h-7 rounded border border-line bg-input px-2.5 text-xs text-fg"
              />
              <CommitTextInput
                aria-label={strings.subprojects.folderPlaceholder}
                placeholder={strings.subprojects.folderPlaceholder}
                value={sub.folder ?? ""}
                onCommit={(folder) => patchAt(idx, { folder: folder || undefined })}
                className="h-7 rounded border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:font-sans placeholder:text-fg-muted"
              />
              <CommitTextInput
                aria-label={strings.subprojects.descriptionPlaceholder}
                placeholder={strings.subprojects.descriptionPlaceholder}
                value={sub.description ?? ""}
                onCommit={(description) => patchAt(idx, { description: description || undefined })}
                className="h-7 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
              />
              <button
                type="button"
                aria-label={`${strings.subprojects.delete} ${sub.name}`}
                title={strings.subprojects.delete}
                onClick={() => onDeleteSubproject(sub)}
                className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-danger"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && handleAdd()}
          placeholder={strings.subprojects.newPlaceholder}
          className="h-7 w-60 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
        />
        <ExpandingIconButton
          actionId="addItem"
          label={strings.subprojects.add}
          size="sm"
          disabled={!newName.trim()}
          onClick={handleAdd}
        />
      </div>
    </div>
  )
}
