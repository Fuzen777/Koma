import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { Compartment, EditorState, Prec, Transaction } from "@codemirror/state"
import { EditorView, keymap, placeholder as cmPlaceholder } from "@codemirror/view"
import { GFM } from "@lezer/markdown"
import {
  Bold,
  CheckSquare,
  Code,
  FileCode2,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  MessageSquareQuote,
  Quote,
  Shapes,
  Strikethrough,
  Table2,
} from "lucide-react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { openExternalUrl } from "../api"
import {
  getChangelogLineIcon,
  insertCalloutTemplate,
  insertChangelogCategory,
  insertChangelogEntry,
  insertCodeBlock,
  insertLink,
  insertTableTemplate,
  normalizeExternalHref,
  setChangelogLineIcon,
  toggleInlineWrap,
  toggleLinePrefix,
  type TextTransformResult,
} from "../markdownEditing"
import {
  detectActiveMentionQuery,
  insertMentionAtRange,
  partitionMentionCandidates,
  type ActiveMentionMatch,
} from "../mentionAutocomplete"
import { strings } from "../strings"
import { IconPicker } from "./IconPicker"
import { MarkdownMentionScope } from "./MarkdownBody"
import { TaskCandidateRow } from "./TaskCandidateRow"
import { livePreviewField } from "./livePreviewExtension"

interface MarkdownEditorProps {
  value: string
  onChange: (nextValue: string) => void
  allTasks?: ReadonlyArray<TaskRecord>
  currentProjectUid?: string | null
  onOpenTask?: (idOrAlias: string) => void
  placeholder?: string
  rows?: number
  /** When true, grows with document height with no max-height cap (used in Task Drawer). */
  autoHeight?: boolean
  /** Toolbar and behavior preset; `"changelog"` uses a slim toolbar and disables `@` mentions. */
  preset?: "default" | "changelog"
  /** Explicitly disables `@` task-mention autocomplete (defaults to `true` for `"changelog"`). */
  disableMentions?: boolean
  /** Optional CSS min-height override (e.g. `"clamp(180px, 28vh, 300px)"`). */
  minHeight?: string
  /** Optional CSS max-height override (e.g. `"60vh"`). */
  maxHeight?: string
  ariaLabel?: string
  disabled?: boolean
  showToolbar?: boolean
  onFocus?: () => void
  onBlur?: () => void
  onSubmitShortcut?: () => void
  className?: string
}

const LINE_HEIGHT_PX = 22
const VERTICAL_PADDING_PX = 20

const editorTheme = EditorView.theme({
  "&": {
    minHeight: "var(--koma-editor-min-height)",
    fontSize: "13px",
    fontFamily: "var(--font-sans)",
    color: "var(--color-fg)",
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    minHeight: "var(--koma-editor-min-height)",
    fontFamily: "var(--font-sans)",
    cursor: "inherit",
  },
  ".cm-content": {
    minHeight: "var(--koma-editor-min-height)",
    boxSizing: "border-box",
    padding: "10px 12px",
    lineHeight: "1.6",
    caretColor: "var(--color-accent)",
    fontFamily: "var(--font-sans)",
    cursor: "inherit",
  },
  ".cm-line": {
    padding: "0",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "var(--color-accent-soft) !important",
  },
  ".cm-placeholder": {
    color: "var(--color-fg-muted)",
  },
})

const TOOLBAR_ITEMS = [
  {
    id: "bold",
    label: strings.markdown.toolbar.bold,
    hint: `${strings.markdown.toolbar.bold} (Ctrl+B)`,
    icon: Bold,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "**"),
  },
  {
    id: "italic",
    label: strings.markdown.toolbar.italic,
    hint: `${strings.markdown.toolbar.italic} (Ctrl+I)`,
    icon: Italic,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "*"),
  },
  {
    id: "strike",
    label: strings.markdown.toolbar.strikethrough,
    hint: strings.markdown.toolbar.strikethrough,
    icon: Strikethrough,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "~~"),
  },
  {
    id: "heading",
    label: strings.markdown.toolbar.heading,
    hint: strings.markdown.toolbar.heading,
    icon: Heading2,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "## "),
  },
  {
    id: "code",
    label: strings.markdown.toolbar.code,
    hint: `${strings.markdown.toolbar.code} (Ctrl+E)`,
    icon: Code,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "`"),
  },
  {
    id: "codeblock",
    label: strings.markdown.toolbar.codeBlock,
    hint: strings.markdown.toolbar.codeBlock,
    icon: FileCode2,
    transform: insertCodeBlock,
  },
  {
    id: "bullet",
    label: strings.markdown.toolbar.bulletList,
    hint: strings.markdown.toolbar.bulletList,
    icon: List,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "- "),
  },
  {
    id: "checklist",
    label: strings.markdown.toolbar.checklist,
    hint: strings.markdown.toolbar.checklist,
    icon: CheckSquare,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "- [ ] "),
  },
  {
    id: "quote",
    label: strings.markdown.toolbar.quote,
    hint: strings.markdown.toolbar.quote,
    icon: Quote,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "> "),
  },
  {
    id: "link",
    label: strings.markdown.toolbar.link,
    hint: strings.markdown.toolbar.link,
    icon: Link2,
    transform: insertLink,
  },
  {
    id: "table",
    label: strings.markdown.toolbar.table,
    hint: strings.markdown.toolbar.table,
    icon: Table2,
    transform: insertTableTemplate,
  },
  {
    id: "callout",
    label: strings.markdown.toolbar.callout,
    hint: strings.markdown.toolbar.callout,
    icon: MessageSquareQuote,
    transform: (t: string, f: number, to: number) => insertCalloutTemplate(t, f, to, "note"),
  },
] as const

const CHANGELOG_TOOLBAR_ITEMS = [
  {
    id: "heading3",
    label: strings.markdown.toolbar.heading3,
    hint: strings.markdown.toolbar.heading3,
    icon: Heading3,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "### "),
  },
  {
    id: "bold",
    label: strings.markdown.toolbar.bold,
    hint: `${strings.markdown.toolbar.bold} (Ctrl+B)`,
    icon: Bold,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "**"),
  },
  {
    id: "italic",
    label: strings.markdown.toolbar.italic,
    hint: `${strings.markdown.toolbar.italic} (Ctrl+I)`,
    icon: Italic,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "*"),
  },
  {
    id: "code",
    label: strings.markdown.toolbar.code,
    hint: `${strings.markdown.toolbar.code} (Ctrl+E)`,
    icon: Code,
    transform: (t: string, f: number, to: number) => toggleInlineWrap(t, f, to, "`"),
  },
  {
    id: "bullet",
    label: strings.markdown.toolbar.bulletList,
    hint: strings.markdown.toolbar.bulletList,
    icon: List,
    transform: (t: string, f: number, to: number) => toggleLinePrefix(t, f, to, "- "),
  },
  {
    id: "link",
    label: strings.markdown.toolbar.link,
    hint: strings.markdown.toolbar.link,
    icon: Link2,
    transform: insertLink,
  },
] as const

const CHANGELOG_CATEGORY_BUTTONS = [
  { id: "features", label: strings.markdown.toolbar.categoryFeatures, heading: "Features" },
  { id: "improved", label: strings.markdown.toolbar.categoryImproved, heading: "Improved" },
  { id: "fixed", label: strings.markdown.toolbar.categoryFixed, heading: "Fixed" },
] as const

export function MarkdownEditor({
  value,
  onChange,
  allTasks = [],
  currentProjectUid = null,
  onOpenTask,
  placeholder = "",
  rows = 5,
  autoHeight = false,
  preset = "default",
  disableMentions,
  minHeight,
  maxHeight,
  ariaLabel,
  disabled = false,
  showToolbar = true,
  onFocus,
  onBlur,
  onSubmitShortcut,
  className = "",
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const initialConfigRef = useRef({ value, disabled, placeholder, ariaLabel })
  const [focused, setFocused] = useState(false)
  const [caretIndex, setCaretIndex] = useState(0)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const [dismissedStartIndex, setDismissedStartIndex] = useState<number | null>(null)

  const editableCompartment = useMemo(() => new Compartment(), [])
  const placeholderCompartment = useMemo(() => new Compartment(), [])
  const ariaCompartment = useMemo(() => new Compartment(), [])

  const onChangeRef = useRef(onChange)
  const onFocusRef = useRef(onFocus)
  const onBlurRef = useRef(onBlur)
  const onSubmitRef = useRef(onSubmitShortcut)
  const candidatesRef = useRef<TaskRecord[]>([])
  const clampedHighlightRef = useRef(0)
  const activeMatchRef = useRef<ActiveMentionMatch | null>(null)
  const isPopupOpenRef = useRef(false)
  const lastOpenedLinkAtRef = useRef(0)
  const iconButtonRef = useRef<HTMLButtonElement | null>(null)
  const [iconPickerOpen, setIconPickerOpen] = useState(false)

  useEffect(() => {
    onChangeRef.current = onChange
    onFocusRef.current = onFocus
    onBlurRef.current = onBlur
    onSubmitRef.current = onSubmitShortcut
  }, [onChange, onFocus, onBlur, onSubmitShortcut])

  const mentionsEnabled = !disableMentions && preset !== "changelog" && allTasks.length > 0
  const activeMatch = useMemo(
    () => (mentionsEnabled ? detectActiveMentionQuery(value, caretIndex) : null),
    [mentionsEnabled, value, caretIndex],
  )
  const isPopupOpen =
    activeMatch !== null && activeMatch.startIndex !== dismissedStartIndex

  const partitioned = useMemo(
    () =>
      isPopupOpen
        ? partitionMentionCandidates(allTasks, activeMatch.query, currentProjectUid)
        : { currentProject: [], otherProjects: [], all: [] },
    [isPopupOpen, allTasks, activeMatch, currentProjectUid],
  )
  const candidates = partitioned.all
  const clampedHighlight =
    candidates.length > 0 ? Math.min(highlightedIndex, candidates.length - 1) : 0

  useEffect(() => {
    activeMatchRef.current = activeMatch
    isPopupOpenRef.current = isPopupOpen
    candidatesRef.current = candidates
    clampedHighlightRef.current = clampedHighlight
  }, [activeMatch, isPopupOpen, candidates, clampedHighlight])

  const applyTransform = useCallback(
    (transform: (text: string, from: number, to: number) => TextTransformResult) => {
      const view = viewRef.current
      if (!view || disabled) {
        return
      }
      const docText = view.state.doc.toString()
      const sel = view.state.selection.main
      const result = transform(docText, sel.from, sel.to)
      view.dispatch({
        changes: { from: 0, to: docText.length, insert: result.text },
        selection: { anchor: result.from, head: result.to },
        scrollIntoView: true,
      })
      view.focus()
    },
    [disabled],
  )

  const selectCandidate = useCallback((record: TaskRecord) => {
    const match = activeMatchRef.current
    const view = viewRef.current
    if (!match || !view) {
      return
    }
    const docText = view.state.doc.toString()
    const { text, nextCaret } = insertMentionAtRange(
      docText,
      match.startIndex,
      match.endIndex,
      record.task.id,
    )
    setDismissedStartIndex(null)
    setHighlightedIndex(0)
    setCaretIndex(nextCaret)
    view.dispatch({
      changes: { from: 0, to: docText.length, insert: text },
      selection: { anchor: nextCaret },
      scrollIntoView: true,
    })
    view.focus()
  }, [])

  const selectCandidateRef = useRef(selectCandidate)
  const applyTransformRef = useRef(applyTransform)
  useEffect(() => {
    selectCandidateRef.current = selectCandidate
    applyTransformRef.current = applyTransform
  }, [selectCandidate, applyTransform])

  useEffect(() => {
    const parent = hostRef.current
    if (!parent) {
      return
    }

    const initial = initialConfigRef.current
    const state = EditorState.create({
      doc: initial.value,
      extensions: [
        // Give custom submit/shortcut/mention handlers priority over defaultKeymap (e.g. Mod-Enter).
        Prec.highest(
          EditorView.domEventHandlers({
            mousedown(event) {
              if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) {
                return false
              }
              const target = event.target as HTMLElement | null
              const link = target?.closest<HTMLElement>("a[href], [data-href]")
              if (!link) {
                return false
              }
              const rawHref = link.getAttribute("href") ?? link.getAttribute("data-href")
              const normalized = rawHref ? normalizeExternalHref(rawHref) : null
              if (!normalized) {
                return false
              }
              event.preventDefault()
              event.stopPropagation()
              lastOpenedLinkAtRef.current = Date.now()
              void openExternalUrl(normalized)
              return true
            },
            click(event) {
              const target = event.target as HTMLElement | null
              if (
                Date.now() - lastOpenedLinkAtRef.current < 1000 &&
                target?.closest("a[href], [data-href]")
              ) {
                lastOpenedLinkAtRef.current = 0
                event.preventDefault()
                event.stopPropagation()
                return true
              }
              return false
            },
            keydown(event) {
              // Mention autocomplete controls when popup is open.
              if (isPopupOpenRef.current && candidatesRef.current.length > 0) {
                const list = candidatesRef.current
                const currentIdx = clampedHighlightRef.current
                if (event.key === "ArrowDown") {
                  event.preventDefault()
                  setHighlightedIndex((currentIdx + 1) % list.length)
                  return true
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault()
                  setHighlightedIndex((currentIdx - 1 + list.length) % list.length)
                  return true
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault()
                  selectCandidateRef.current(list[currentIdx])
                  return true
                }
                if (event.key === "Escape") {
                  event.preventDefault()
                  event.stopPropagation()
                  const match = activeMatchRef.current
                  if (match) {
                    setDismissedStartIndex(match.startIndex)
                  }
                  return true
                }
              }

              // Guard Ctrl chords for BÉPO azerty-ctrl using physical VK codes while skipping AltGr/Meta.
              if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
                if (event.code === "Enter" || event.code === "NumpadEnter") {
                  if (onSubmitRef.current) {
                    event.preventDefault()
                    event.stopPropagation()
                    onSubmitRef.current()
                    return true
                  }
                } else if (event.code === "KeyB") {
                  event.preventDefault()
                  applyTransformRef.current((t, f, to) => toggleInlineWrap(t, f, to, "**"))
                  return true
                } else if (event.code === "KeyI") {
                  event.preventDefault()
                  applyTransformRef.current((t, f, to) => toggleInlineWrap(t, f, to, "*"))
                  return true
                } else if (event.code === "KeyE") {
                  event.preventDefault()
                  applyTransformRef.current((t, f, to) => toggleInlineWrap(t, f, to, "`"))
                  return true
                }
              }
              return false
            },
          }),
        ),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ base: markdownLanguage, extensions: GFM }),
        EditorView.lineWrapping,
        editorTheme,
        livePreviewField,
        editableCompartment.of(EditorView.editable.of(!initial.disabled)),
        placeholderCompartment.of(initial.placeholder ? cmPlaceholder(initial.placeholder) : []),
        ariaCompartment.of(
          initial.ariaLabel
            ? EditorView.contentAttributes.of({ "aria-label": initial.ariaLabel })
            : [],
        ),
        EditorView.updateListener.of((update) => {
          if (update.focusChanged) {
            setFocused(update.view.hasFocus)
            if (update.view.hasFocus) {
              onFocusRef.current?.()
            } else {
              onBlurRef.current?.()
            }
          }
          if (update.docChanged) {
            const nextDoc = update.state.doc.toString()
            setDismissedStartIndex(null)
            setHighlightedIndex(0)
            setCaretIndex(update.state.selection.main.head)
            onChangeRef.current(nextDoc)
          } else if (update.selectionSet) {
            setCaretIndex(update.state.selection.main.head)
          }
        }),
      ],
    })

    const view = new EditorView({ state, parent })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [ariaCompartment, editableCompartment, placeholderCompartment])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    const current = view.state.doc.toString()
    if (value !== current) {
      const head = Math.min(view.state.selection.main.head, value.length)
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        selection: { anchor: head },
        annotations: Transaction.addToHistory.of(false),
      })
    }
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    view.dispatch({
      effects: [
        editableCompartment.reconfigure(EditorView.editable.of(!disabled)),
        placeholderCompartment.reconfigure(placeholder ? cmPlaceholder(placeholder) : []),
        ariaCompartment.reconfigure(
          ariaLabel ? EditorView.contentAttributes.of({ "aria-label": ariaLabel }) : [],
        ),
      ],
    })
  }, [disabled, placeholder, ariaLabel, editableCompartment, placeholderCompartment, ariaCompartment])

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }
    const setModHeld = (held: boolean) => {
      host.classList.toggle("koma-cm-mod-held", held)
    }
    const handleKey = (event: KeyboardEvent) => {
      setModHeld(event.ctrlKey || event.metaKey)
    }
    const handlePointer = (event: globalThis.MouseEvent) => {
      setModHeld(event.ctrlKey || event.metaKey)
    }
    const handleWindowBlur = () => {
      setModHeld(false)
    }
    window.addEventListener("keydown", handleKey)
    window.addEventListener("keyup", handleKey)
    window.addEventListener("blur", handleWindowBlur)
    host.addEventListener("mouseenter", handlePointer)
    host.addEventListener("mousemove", handlePointer)
    return () => {
      window.removeEventListener("keydown", handleKey)
      window.removeEventListener("keyup", handleKey)
      window.removeEventListener("blur", handleWindowBlur)
      host.removeEventListener("mouseenter", handlePointer)
      host.removeEventListener("mousemove", handlePointer)
    }
  }, [])

  const minHeightPx = Math.max(56, rows * LINE_HEIGHT_PX + VERTICAL_PADDING_PX)
  const resolvedMinHeight = minHeight ?? `${minHeightPx}px`
  const resolvedMaxHeight = autoHeight
    ? undefined
    : maxHeight ?? (focused ? "45vh" : `${minHeightPx + 18}px`)
  const scrollerStyle = {
    minHeight: resolvedMinHeight,
    ...(resolvedMaxHeight ? { maxHeight: resolvedMaxHeight } : {}),
    ["--koma-editor-min-height" as string]: resolvedMinHeight,
  } as CSSProperties
  const activeToolbarItems = preset === "changelog" ? CHANGELOG_TOOLBAR_ITEMS : TOOLBAR_ITEMS

  return (
    <div className={`relative ${className}`}>
      <div
        className={`overflow-hidden rounded-lg border bg-input transition-colors ${
          focused ? "border-line-strong" : "border-line"
        } ${disabled ? "opacity-55" : ""}`}
      >
        {showToolbar && !disabled ? (
          <div
            role="toolbar"
            aria-label={strings.markdown.toolbarLabel}
            className="flex flex-wrap items-center gap-0.5 border-b border-line bg-card/60 px-1.5 py-1"
          >
            {activeToolbarItems.map((btn) => {
              const Icon = btn.icon
              return (
                <button
                  key={btn.id}
                  type="button"
                  tabIndex={-1}
                  title={btn.hint}
                  aria-label={btn.label}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyTransform(btn.transform)}
                  className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </button>
              )
            })}
            {preset === "changelog" ? (
              <>
                <span aria-hidden="true" className="mx-1 h-4 border-l border-line" />
                <button
                  type="button"
                  tabIndex={-1}
                  title={strings.markdown.toolbar.changelogEntryHint}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyTransform(insertChangelogEntry)}
                  className="h-6 rounded border border-line bg-input px-1.5 font-mono text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  {strings.markdown.toolbar.changelogEntry}
                </button>
                {CHANGELOG_CATEGORY_BUTTONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    tabIndex={-1}
                    title={strings.markdown.toolbar.insertCategoryHeading(cat.heading)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() =>
                      applyTransform((t, f, to) => insertChangelogCategory(t, f, to, cat.heading))
                    }
                    className="h-6 rounded px-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
                  >
                    {cat.label}
                  </button>
                ))}
                <span aria-hidden="true" className="mx-1 h-4 border-l border-line" />
                <button
                  ref={iconButtonRef}
                  type="button"
                  tabIndex={-1}
                  title={strings.markdown.toolbar.insertIconHint}
                  aria-label={strings.markdown.toolbar.insertIcon}
                  aria-expanded={iconPickerOpen}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setIconPickerOpen((prev) => !prev)}
                  className={`flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors ${
                    iconPickerOpen
                      ? "bg-active text-fg"
                      : "text-fg-muted hover:bg-input hover:text-fg"
                  }`}
                >
                  <Shapes className="size-3.5" aria-hidden="true" />
                  <span>{strings.changelog.iconLabel}</span>
                </button>
                {iconPickerOpen ? (
                  <IconPicker
                    mode="changelog"
                    selected={getChangelogLineIcon(value, caretIndex)}
                    anchorRef={iconButtonRef}
                    onPick={(icon) => {
                      setIconPickerOpen(false)
                      applyTransform((t, f, to) => setChangelogLineIcon(t, f, to, icon))
                    }}
                    onClose={() => setIconPickerOpen(false)}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        <MarkdownMentionScope onOpenTask={onOpenTask} requireModifierToOpen>
          <div
            ref={hostRef}
            style={scrollerStyle}
            onMouseDown={(event) => {
              if (disabled || event.target !== hostRef.current) {
                return
              }
              const view = viewRef.current
              if (!view) {
                return
              }
              event.preventDefault()
              view.dispatch({ selection: { anchor: view.state.doc.length } })
              view.focus()
            }}
            className={`koma-cm-editor koma-scroll overflow-y-auto transition-[max-height] duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${
              disabled ? "cursor-default" : "cursor-text"
            }`}
          />
        </MarkdownMentionScope>
      </div>

      {isPopupOpen ? (
        <div
          role="listbox"
          className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line-strong bg-bg/95 p-1 shadow-xl backdrop-blur-md"
        >
          {candidates.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-fg-muted">
              {strings.markdown.mentionNoMatches}
            </p>
          ) : (
            <>
              {partitioned.currentProject.map((candidate, index) => (
                <TaskCandidateRow
                  key={candidate.internal_uid}
                  candidate={candidate}
                  active={index === clampedHighlight}
                  onPick={selectCandidate}
                  onHover={() => setHighlightedIndex(index)}
                />
              ))}
              {partitioned.currentProject.length > 0 && partitioned.otherProjects.length > 0 ? (
                <div
                  role="presentation"
                  className="mx-2 my-1 flex items-center gap-2 select-none"
                >
                  <span className="text-[10px] font-medium tracking-wide text-fg-muted uppercase">
                    {strings.markdown.mentionOtherProjects}
                  </span>
                  <span className="flex-1 border-t border-line" aria-hidden="true" />
                </div>
              ) : null}
              {partitioned.otherProjects.map((candidate, offset) => {
                const index = partitioned.currentProject.length + offset
                return (
                  <TaskCandidateRow
                    key={candidate.internal_uid}
                    candidate={candidate}
                    active={index === clampedHighlight}
                    onPick={selectCandidate}
                    onHover={() => setHighlightedIndex(index)}
                  />
                )
              })}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
