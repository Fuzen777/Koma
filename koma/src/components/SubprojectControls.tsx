import { useMemo, useRef, useState } from "react"
import { ChevronDown, X } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { isFileIcon } from "../projectIcons"
import { strings } from "../strings"
import {
  SUBPROJECT_NONE,
  activeSubprojects,
  filterSubprojects,
  findActiveSubproject,
  findSubproject,
  type SubprojectFilterValue,
} from "../subprojects"
import { SubprojectIcon } from "./ProjectIcon"

/** Badge naming a task's subproject; renders nothing for tasks without one. */
export function SubprojectBadge({
  projectUid,
  config,
  subprojectId,
}: {
  projectUid?: string
  config: ProjectConfig | undefined
  subprojectId: string | null | undefined
}) {
  const subproject = findSubproject(config, subprojectId)
  if (!subprojectId) {
    return null
  }
  const name = subproject?.name ?? subprojectId
  const titleSuffix = subproject?.archived ? ` (${strings.subprojects.archivedSuffix})` : ""
  return (
    <span
      title={`${strings.subprojects.label}: ${name}${titleSuffix}`}
      className="inline-flex h-5 max-w-40 items-center gap-1 rounded border border-line bg-input px-1.5 text-[11px] font-medium text-fg-secondary"
    >
      <SubprojectIcon
        projectUid={projectUid}
        subproject={subproject}
        className={isFileIcon(subproject?.icon) ? "size-3" : "size-2.5"}
        muted
      />
      <span className="truncate">{name}</span>
    </span>
  )
}

export interface SubprojectSpecialOption {
  value: string | null
  label: string
  searchTerms?: string[]
}

interface ComboboxOption {
  key: string
  value: string | null
  label: string
  folder?: string | null
  subproject?: SubprojectDef
  isSpecial: boolean
}

function matchesSpecial(option: SubprojectSpecialOption, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return true
  }
  if (option.label.toLowerCase().includes(needle)) {
    return true
  }
  return option.searchTerms?.some((term) => term.toLowerCase().includes(needle)) ?? false
}

/**
 * Searchable subproject combobox following `TaskPicker`'s interaction conventions:
 * type to filter by name, ID, or folder; Arrow keys move; Enter selects; Escape closes;
 * clear button stays out of Tab order (`tabIndex={-1}`).
 */
export function SubprojectCombobox({
  projectUid,
  subprojects,
  value,
  onChange,
  ariaLabel,
  placeholder,
  leadingOptions = [],
  trailingOptions = [],
  clearable = true,
  clearValue = null,
  dropdownAlign = "left",
  className = "w-full",
  inputClassName = "h-8 rounded-lg border border-line bg-input text-xs text-fg",
  dropdownClassName = "min-w-full",
}: {
  projectUid?: string
  subprojects: ReadonlyArray<SubprojectDef>
  value: string | null
  onChange: (value: string | null) => void
  ariaLabel: string
  placeholder: string
  leadingOptions?: ReadonlyArray<SubprojectSpecialOption>
  trailingOptions?: ReadonlyArray<SubprojectSpecialOption>
  clearable?: boolean
  clearValue?: string | null
  dropdownAlign?: "left" | "right"
  className?: string
  inputClassName?: string
  dropdownClassName?: string
}) {
  const [query, setQuery] = useState("")
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const options = useMemo<ComboboxOption[]>(() => {
    if (!isOpen) {
      return []
    }
    const items: ComboboxOption[] = []
    for (const opt of leadingOptions) {
      if (matchesSpecial(opt, query)) {
        items.push({
          key: `special-lead:${opt.value ?? "__null__"}:${opt.label}`,
          value: opt.value,
          label: opt.label,
          isSpecial: true,
        })
      }
    }
    for (const sub of filterSubprojects(subprojects, query)) {
      items.push({
        key: `sub:${sub.id}`,
        value: sub.id,
        label: sub.name,
        folder: sub.folder,
        subproject: sub,
        isSpecial: false,
      })
    }
    for (const opt of trailingOptions) {
      if (matchesSpecial(opt, query)) {
        items.push({
          key: `special-trail:${opt.value ?? "__null__"}:${opt.label}`,
          value: opt.value,
          label: opt.label,
          isSpecial: true,
        })
      }
    }
    return items
  }, [isOpen, leadingOptions, trailingOptions, subprojects, query])

  const selectedLabel = useMemo(() => {
    const special = [...leadingOptions, ...trailingOptions].find((opt) => opt.value === value)
    if (special) {
      return special.value === clearValue ? "" : special.label
    }
    if (!value) {
      return ""
    }
    const needle = value.toLowerCase()
    return subprojects.find((sub) => sub.id.toLowerCase() === needle)?.name ?? value
  }, [leadingOptions, trailingOptions, subprojects, value, clearValue])

  const clampedHighlight = Math.min(highlightedIndex, Math.max(0, options.length - 1))
  const showClear = clearable && value !== clearValue

  const close = () => {
    setIsOpen(false)
    setQuery("")
    setHighlightedIndex(0)
  }

  const pick = (nextValue: string | null) => {
    onChange(nextValue)
    close()
    inputRef.current?.blur()
  }

  return (
    <div className={`relative ${className}`}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-autocomplete="list"
        value={isOpen ? query : selectedLabel}
        placeholder={isOpen ? strings.subprojects.searchPlaceholder : placeholder}
        onFocus={() => setIsOpen(true)}
        onBlur={close}
        onChange={(event) => {
          setIsOpen(true)
          setQuery(event.target.value)
          setHighlightedIndex(0)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setIsOpen(true)
            setHighlightedIndex((index) => Math.min(index + 1, Math.max(0, options.length - 1)))
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setHighlightedIndex((index) => Math.max(index - 1, 0))
          } else if (event.key === "Enter" && isOpen) {
            event.preventDefault()
            const match = options[clampedHighlight]
            if (match) {
              pick(match.value)
            }
          } else if (event.key === "Escape" && isOpen) {
            event.preventDefault()
            event.stopPropagation()
            close()
            inputRef.current?.blur()
          }
        }}
        className={`w-full truncate pl-2.5 placeholder:text-fg-muted ${
          showClear ? "pr-12" : "pr-7"
        } ${inputClassName}`}
      />
      <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center gap-1 text-fg-muted">
        {showClear ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={strings.subprojects.clearSelection}
            title={strings.subprojects.clearSelection}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange(clearValue)}
            className="pointer-events-auto rounded p-0.5 hover:bg-input-hover hover:text-fg"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        ) : null}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </div>

      {isOpen ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`koma-scroll absolute z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line-strong bg-bg/95 p-1 shadow-xl backdrop-blur-md ${
            dropdownAlign === "right" ? "right-0" : "left-0"
          } ${dropdownClassName}`}
        >
          {options.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-fg-muted">{strings.subprojects.noMatches}</p>
          ) : (
            options.map((option, index) => {
              const isSelected =
                option.value === value ||
                (option.value !== null &&
                  value !== null &&
                  option.value.toLowerCase() === value.toLowerCase())
              const isHighlighted = index === clampedHighlight
              return (
                <button
                  key={option.key}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onClick={() => {
                    onChange(option.value)
                    close()
                    if (document.activeElement instanceof HTMLElement) {
                      document.activeElement.blur()
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isHighlighted ? "bg-active text-fg" : "text-fg-secondary hover:bg-input"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {!option.isSpecial ? (
                      <SubprojectIcon
                        projectUid={projectUid}
                        subproject={option.subproject}
                        className="size-3.5"
                        muted
                      />
                    ) : null}
                    <span className="flex min-w-0 flex-col">
                      <span
                        className={`truncate ${
                          isSelected ? "font-medium text-fg" : option.isSpecial ? "text-fg-secondary" : "text-fg"
                        }`}
                      >
                        {option.label}
                      </span>
                      {option.folder ? (
                        <span className="truncate font-mono text-[10px] text-fg-muted">
                          {option.folder}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {isSelected ? (
                    <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                  ) : null}
                </button>
              )
            })
          )}
        </div>
      ) : null}
    </div>
  )
}

const NO_SUBPROJECT_OPTION: SubprojectSpecialOption = {
  value: null,
  label: strings.subprojects.noSubproject,
  searchTerms: ["none", "no subproject"],
}

const FILTER_LEADING_OPTIONS: ReadonlyArray<SubprojectSpecialOption> = [
  { value: null, label: strings.subprojects.allSubprojects, searchTerms: ["all"] },
]

const FILTER_TRAILING_OPTIONS: ReadonlyArray<SubprojectSpecialOption> = [
  { value: SUBPROJECT_NONE, label: strings.subprojects.noSubproject, searchTerms: ["none", "no subproject"] },
]

/** Board, List, and Changelog searchable subproject filter; hidden for projects without subprojects. */
export function SubprojectFilterSelect({
  projectUid,
  config,
  value,
  onChange,
}: {
  projectUid?: string
  config: ProjectConfig
  value: SubprojectFilterValue
  onChange: (value: SubprojectFilterValue) => void
}) {
  const subprojects = activeSubprojects(config)
  if (subprojects.length === 0) {
    return null
  }
  return (
    <SubprojectCombobox
      projectUid={projectUid}
      subprojects={subprojects}
      value={value}
      onChange={onChange}
      ariaLabel={strings.subprojects.label}
      placeholder={strings.subprojects.allSubprojects}
      leadingOptions={FILTER_LEADING_OPTIONS}
      trailingOptions={FILTER_TRAILING_OPTIONS}
      clearable
      clearValue={null}
      className="w-44"
      dropdownClassName="w-64 min-w-full"
      inputClassName="h-8 rounded-lg border border-line bg-input text-xs text-fg-secondary"
    />
  )
}

/** Searchable picker for a task's or template's subproject, or none. */
export function SubprojectSelect({
  projectUid,
  config,
  value,
  onChange,
  ariaLabel,
  className,
  preserveArchivedCurrent = false,
}: {
  projectUid?: string
  config: ProjectConfig | undefined
  value: string | null | undefined
  onChange: (value: string | null) => void
  ariaLabel: string
  className?: string
  preserveArchivedCurrent?: boolean
}) {
  const active = activeSubprojects(config)
  const matchedArchived = preserveArchivedCurrent ? findSubproject(config, value) : undefined
  const showArchivedCurrent = Boolean(matchedArchived?.archived)
  const subprojects = showArchivedCurrent && matchedArchived
    ? [
        ...active,
        {
          ...matchedArchived,
          name: `${matchedArchived.name} (${strings.subprojects.archivedSuffix})`,
        },
      ]
    : active
  const current = showArchivedCurrent && matchedArchived
    ? matchedArchived.id
    : (findActiveSubproject(config, value)?.id ?? null)
  return (
    <SubprojectCombobox
      projectUid={projectUid}
      subprojects={subprojects}
      value={current}
      onChange={onChange}
      ariaLabel={ariaLabel}
      placeholder={strings.subprojects.noSubproject}
      leadingOptions={[NO_SUBPROJECT_OPTION]}
      clearable
      clearValue={null}
      className={className ?? "w-full"}
    />
  )
}
