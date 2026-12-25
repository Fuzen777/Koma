import { useState } from "react"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { Template } from "../bindings/Template"
import { strings } from "../strings"
import {
  parseStructuredDescription,
  serializeStructuredDescription,
  templateSections,
  type StructuredDescription,
} from "../templateStructure"
import { MarkdownEditor } from "./MarkdownEditor"

interface StructuredDescriptionEditorProps {
  template: Template
  /** The description as stored Markdown; edits come back the same way. */
  value: string
  onChange: (nextValue: string) => void
  allTasks: ReadonlyArray<TaskRecord>
  currentProjectUid?: string | null
  onOpenTask?: (idOrAlias: string) => void
  onFocus?: () => void
  onBlur?: () => void
  onSubmitShortcut?: () => void
}

interface EditorState {
  fields: StructuredDescription
  /** Markdown last read or written, so incoming values that match it are not parsed again. */
  syncedValue: string
  templateBody: string
}

function readState(template: Template, value: string): EditorState {
  return {
    fields: parseStructuredDescription(template, value),
    syncedValue: value,
    templateBody: template.body,
  }
}

/** Fills a structured template like a form: one box per template heading, plus free Notes at the end. */
export function StructuredDescriptionEditor({
  template,
  value,
  onChange,
  allTasks,
  currentProjectUid = null,
  onOpenTask,
  onFocus,
  onBlur,
  onSubmitShortcut,
}: StructuredDescriptionEditorProps) {
  const [state, setState] = useState<EditorState>(() => readState(template, value))
  let current = state
  if (value !== state.syncedValue || template.body !== state.templateBody) {
    // Adopt values written elsewhere (template switch, external edit) during render.
    current = readState(template, value)
    setState(current)
  }
  const sections = templateSections(template)

  const updateFields = (nextFields: StructuredDescription) => {
    const nextValue = serializeStructuredDescription(template, nextFields)
    setState({ fields: nextFields, syncedValue: nextValue, templateBody: template.body })
    onChange(nextValue)
  }

  return (
    <div className="flex flex-col gap-3">
      {sections.map((section, index) => (
        <div key={`${index}-${section.title}`} className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{section.title}</span>
          <MarkdownEditor
            value={current.fields.sections[index] ?? ""}
            onChange={(nextContent) =>
              updateFields({
                ...current.fields,
                sections: current.fields.sections.map((content, sectionIndex) =>
                  sectionIndex === index ? nextContent : content,
                ),
              })
            }
            onFocus={onFocus}
            onBlur={onBlur}
            onSubmitShortcut={onSubmitShortcut}
            allTasks={allTasks}
            currentProjectUid={currentProjectUid}
            onOpenTask={onOpenTask}
            rows={3}
            ariaLabel={section.title}
          />
        </div>
      ))}
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.structuredDescription.notesLabel}
        </span>
        <MarkdownEditor
          value={current.fields.notes}
          onChange={(nextNotes) => updateFields({ ...current.fields, notes: nextNotes })}
          onFocus={onFocus}
          onBlur={onBlur}
          onSubmitShortcut={onSubmitShortcut}
          allTasks={allTasks}
          currentProjectUid={currentProjectUid}
          onOpenTask={onOpenTask}
          rows={3}
          ariaLabel={strings.structuredDescription.notesLabel}
          placeholder={strings.structuredDescription.notesPlaceholder}
        />
      </div>
    </div>
  )
}
