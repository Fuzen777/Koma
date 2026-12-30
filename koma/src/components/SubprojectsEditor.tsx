import { useRef, useState } from "react"
import { Archive, ArchiveRestore, Trash2 } from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { isFileIcon } from "../projectIcons"
import { useProjectFileIcon } from "../queries"
import { strings } from "../strings"
import {
  activeSubprojects,
  archivedSubprojects,
  projectSubprojects,
  SUBPROJECTS_SECTION_ID,
  subprojectIdFromName,
} from "../subprojects"
import { CommitTextInput } from "./CommitTextInput"
import { ExpandingIconButton } from "./ExpandingIconButton"
import { IconPicker } from "./IconPicker"
import { SubprojectIcon } from "./ProjectIcon"

function SubprojectIconTrigger({
  projectUid,
  projectPath,
  subproject,
  onPick,
}: {
  projectUid: string
  projectPath: string
  subproject: SubprojectDef
  onPick: (icon: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const { data: resolved } = useProjectFileIcon(
    projectUid,
    isFileIcon(subproject.icon) ? subproject.icon : null,
  )
  const isMissing = Boolean(isFileIcon(subproject.icon) && resolved && !resolved.exists)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-label={`${strings.subprojects.chooseIcon}: ${subproject.name}`}
        data-tooltip={isMissing ? strings.projectIdentity.missingFileIcon : strings.subprojects.chooseIcon}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex size-7 items-center justify-center rounded border bg-input transition-colors hover:border-accent ${
          isMissing ? "border-warning-border" : "border-line"
        }`}
      >
        <SubprojectIcon projectUid={projectUid} subproject={subproject} className="size-3.5" muted />
      </button>
      {open ? (
        <IconPicker
          mode="project"
          selected={subproject.icon}
          anchorRef={triggerRef}
          fileIconContext={{
            projectUid,
            projectPath,
            subprojectId: subproject.id,
            subprojectFolder: subproject.folder ?? null,
          }}
          onPick={(icon) => {
            setOpen(false)
            onPick(icon)
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

/** Project settings section listing active and archived subprojects: icon, name, folder, and agent description, all autosaved. */
export function SubprojectsEditor({
  projectUid,
  projectPath,
  config,
  onSave,
  onSetSubprojectArchived,
  onDeleteSubproject,
}: {
  projectUid: string
  projectPath: string
  config: ProjectConfig
  onSave: (subprojects: SubprojectDef[]) => void
  onSetSubprojectArchived: (subproject: SubprojectDef, archived: boolean) => void
  onDeleteSubproject: (subproject: SubprojectDef) => void
}) {
  const [newName, setNewName] = useState("")
  const allSubprojects = projectSubprojects(config)
  const active = activeSubprojects(config)
  const archived = archivedSubprojects(config)

  const patchById = (id: string, changes: Partial<SubprojectDef>) =>
    onSave(
      allSubprojects.map((sub) =>
        sub.id.toLowerCase() === id.toLowerCase() ? { ...sub, ...changes } : sub,
      ),
    )

  const handleAdd = () => {
    const name = newName.trim()
    if (!name) {
      return
    }
    onSave([...allSubprojects, { id: subprojectIdFromName(name, allSubprojects), name }])
    setNewName("")
  }

  return (
    <div id={SUBPROJECTS_SECTION_ID} className="flex scroll-mt-6 flex-col gap-2">
      <h3 className="text-xs font-semibold text-fg-secondary">
        {strings.subprojects.heading}
      </h3>
      <p className="text-xs text-fg-muted">{strings.subprojects.hint}</p>

      {active.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {active.map((sub) => (
            <div
              key={sub.id}
              className="grid grid-cols-[auto_10rem_10rem_1fr_auto_auto] items-center gap-1.5"
            >
              <SubprojectIconTrigger
                projectUid={projectUid}
                projectPath={projectPath}
                subproject={sub}
                onPick={(icon) => patchById(sub.id, { icon: icon ?? undefined })}
              />
              <CommitTextInput
                aria-label={strings.subprojects.nameLabel}
                value={sub.name}
                allowEmpty={false}
                onCommit={(name) => patchById(sub.id, { name })}
                size="sm"
              />
              <CommitTextInput
                aria-label={strings.subprojects.folderPlaceholder}
                placeholder={strings.subprojects.folderPlaceholder}
                value={sub.folder ?? ""}
                onCommit={(folder) => patchById(sub.id, { folder: folder || undefined })}
                size="sm" className="font-mono"
              />
              <CommitTextInput
                aria-label={strings.subprojects.descriptionPlaceholder}
                placeholder={strings.subprojects.descriptionPlaceholder}
                value={sub.description ?? ""}
                onCommit={(description) =>
                  patchById(sub.id, { description: description || undefined })
                }
                size="sm"
              />
              <Button
                aria-label={`${strings.subprojects.archive} ${sub.name}`}
                tooltip={strings.subprojects.archive}
                onClick={() => onSetSubprojectArchived(sub, true)}
                variant="ghost"
                size="icon-sm"
              >
                <Archive className="size-3" aria-hidden="true" />
              </Button>
              <Button
                aria-label={`${strings.subprojects.delete} ${sub.name}`}
                tooltip={strings.subprojects.delete}
                onClick={() => onDeleteSubproject(sub)}
                variant="ghost"
                size="icon-sm"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-1.5">
        <Input
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && handleAdd()}
          placeholder={strings.subprojects.newPlaceholder}
          size="sm" wrapperClassName="w-60"
        />
        <ExpandingIconButton
          actionId="addItem"
          label={strings.subprojects.add}
          size="sm"
          disabled={!newName.trim()}
          onClick={handleAdd}
        />
      </div>

      {archived.length > 0 ? (
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex flex-col gap-0.5">
            <h4 className="text-xs font-semibold text-fg-muted">
              {strings.subprojects.archivedHeading}
            </h4>
            <p className="text-xs text-fg-muted">{strings.subprojects.archivedHint}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            {archived.map((sub) => (
              <div
                key={sub.id}
                className="grid grid-cols-[auto_10rem_10rem_1fr_auto_auto] items-center gap-1.5 rounded-lg border border-dashed border-line bg-card/50 px-2.5 py-1.5"
              >
                <SubprojectIcon
                  projectUid={projectUid}
                  subproject={sub}
                  className="size-3.5"
                  muted
                />
                <span className="truncate text-xs font-medium text-fg-secondary">{sub.name}</span>
                <span className="truncate font-mono text-xs text-fg-muted">
                  {sub.folder ?? ""}
                </span>
                <span className="truncate text-xs text-fg-muted">{sub.description ?? ""}</span>
                <Button
                  aria-label={`${strings.subprojects.unarchive} ${sub.name}`}
                  onClick={() => onSetSubprojectArchived(sub, false)}
                  size="sm"
                >
                  <ArchiveRestore className="size-3" aria-hidden="true" />
                  <span>{strings.subprojects.unarchive}</span>
                </Button>
                <Button
                  aria-label={`${strings.subprojects.delete} ${sub.name}`}
                  tooltip={strings.subprojects.delete}
                  onClick={() => onDeleteSubproject(sub)}
                  variant="ghost"
                  size="icon-sm"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
