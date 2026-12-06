import { useState } from "react"
import { Plus } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { strings } from "../strings"
import { projectSubprojects, SUBPROJECTS_SECTION_ID, subprojectIdFromName } from "../subprojects"
import { CommitTextInput } from "./CommitTextInput"

/** Project settings section listing subprojects: name, folder and agent description, all autosaved. */
export function SubprojectsEditor({
  config,
  usageCount,
  onSave,
  renderDelete,
}: {
  config: ProjectConfig
  usageCount: (subprojectId: string) => number
  onSave: (subprojects: SubprojectDef[]) => void
  renderDelete: (subproject: SubprojectDef, usage: number, onDelete: () => void) => React.ReactNode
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
              {renderDelete(sub, usageCount(sub.id), () =>
                onSave(subprojects.filter((_, i) => i !== idx)),
              )}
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
        <button
          type="button"
          disabled={!newName.trim()}
          onClick={handleAdd}
          className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
        >
          <Plus className="size-3" aria-hidden="true" />
          <span>{strings.subprojects.add}</span>
        </button>
      </div>
    </div>
  )
}
