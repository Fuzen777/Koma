import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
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
import { Button } from "@fuzen/ui/react"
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
  isInlineWrapped,
  lineBreakFolds,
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
import { SelectionToolbar, type EditorSelection } from "./SelectionToolbar"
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
  /**
   * Toolbar and behavior preset. `"changelog"` uses a slim toolbar and disables `@` mentions.
   * `"line"` holds one line of inline formatting: Enter leaves the field and line breaks become
   * spaces.
   */
  preset?: "default" | "changelog" | "line"
  /** Explicitly disables `@` task-mention autocomplete (defaults to `true` outside `"default"`). */
  disableMentions?: boolean
  /** Optional CSS min-height override (e.g. `"clamp(180px, 28vh, 300px)"`). */
  minHeight?: string
  /** Optional CSS max-height override (e.g. `"60vh"`). */
  maxHeight?: string
  ariaLabel?: string
  disabled?: boolean
  /** `"selection"`, for short fields, shows a few buttons over the selected text instead. */
  toolbar?: "full" | "selection"
  autoFocus?: boolean
  onFocus?: () => void
  onBlur?: () => void
  onSubmitShortcut?: () => void
  /** Takes Escape before the surface around the field, once no suggestion list is open. */
  onEscape?: () => void
  className?: string
}

const LINE_HEIGHT_PX = 22
const VERTICAL_PADDING_PX = 20

const editorTheme = EditorView.theme({
  "&": {
    minHeight: "var(--koma-editor-min-height)",
    fontSize: "14px",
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

const SHORT_TOOLBAR_IDS: ReadonlyArray<string> = [
  "bold",
  "italic",
  "code",
  "bullet",
  "checklist",
  "link",
]
const LINE_TOOLBAR_IDS: ReadonlyArray<string> = ["bold", "italic", "code", "link"]
const SHORT_TOOLBAR_ITEMS = TOOLBAR_ITEMS.filter((item) => SHORT_TOOLBAR_IDS.includes(item.id))
const LINE_TOOLBAR_ITEMS = TOOLBAR_ITEMS.filter((item) => LINE_TOOLBAR_IDS.includes(item.id))

/** Buttons that show as on when the selected text already has their formatting. */
const INLINE_MARKERS = [
  { id: "bold", marker: "**" },
  { id: "italic", marker: "*" },
  { id: "code", marker: "`" },
] as const

/** Markdown blocks a single line can't hold, so `- ` or `# ` stays plain text there. */
const BLOCK_PARSERS = [
  "ATXHeading",
  "SetextHeading",
  "BulletList",
  "OrderedList",
  "TaskList",
  "Blockquote",
  "FencedCode",
  "IndentedCode",
  "HorizontalRule",
  "HTMLBlock",
  "LinkReference",
  "Table",
]

/** Keeps a field on one line while the user edits it; text saved with several is left as it is. */
const singleLineFilter = EditorState.transactionFilter.of((transaction) => {
  if (
    !transaction.docChanged ||
    transaction.annotation(Transaction.addToHistory) === false ||
    transaction.newDoc.lines <= transaction.startState.doc.lines
  ) {
    return transaction
  }
  return [transaction, { changes: lineBreakFolds(transaction.newDoc.toString()), sequential: true }]
})

/** The selected text's place in the window, or null when none of it shows. */
function locateSelection(view: EditorView, host: HTMLElement): EditorSelection | null {
  const { from, to, empty } = view.state.selection.main
  if (empty || !view.hasFocus) {
    return null
  }
  const start = view.coordsAtPos(from, 1)
  const end = view.coordsAtPos(to, -1)
  if (!start || !end) {
    return null
  }
  const field = host.getBoundingClientRect()
  if (end.bottom < field.top || start.top > field.bottom) {
    return null
  }
  const oneLine = Math.abs(start.top - end.top) < 2
  const text = view.state.doc.toString()
  return {
    left: oneLine ? start.left : field.left,
    right: oneLine ? end.right : field.right,
    top: Math.max(start.top, field.top),
    bottom: Math.min(end.bottom, field.bottom),
    activeIds: INLINE_MARKERS.filter(({ marker }) => isInlineWrapped(text, from, to, marker)).map(
      ({ id }) => id,
    ),
  }
}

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
  toolbar = "full",
  autoFocus = false,
  onFocus,
  onBlur,
  onSubmitShortcut,
  onEscape,
  className = "",
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const mentionListRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const initialConfigRef = useRef({
    value,
    disabled,
    placeholder,
    ariaLabel,
    singleLine: preset === "line",
    floatingToolbar: toolbar === "selection",
    autoFocus,
  })
  const [selection, setSelection] = useState<EditorSelection | null>(null)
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
  const onEscapeRef = useRef(onEscape)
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
    onEscapeRef.current = onEscape
  }, [onChange, onFocus, onBlur, onSubmitShortcut, onEscape])

  const mentionsEnabled = !disableMentions && preset === "default" && allTasks.length > 0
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

  // Short fields sit in dialogs and footers that would cut the list off, so there it floats over
  // the window, above the field when there is no room below.
  const mentionsFloat = toolbar === "selection"
  useLayoutEffect(() => {
    const field = rootRef.current
    const list = mentionListRef.current
    if (!mentionsFloat || !isPopupOpen || !field || !list) {
      return
    }
    const place = () => {
      const box = field.getBoundingClientRect()
      const below = box.bottom + 4
      const fitsBelow = below + list.offsetHeight <= window.innerHeight - 8
      list.style.left = `${box.left}px`
      list.style.width = `${box.width}px`
      list.style.top = `${fitsBelow ? below : Math.max(8, box.top - list.offsetHeight - 4)}px`
    }
    place()
    window.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [mentionsFloat, isPopupOpen, candidates.length, value])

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
    // While the pointer is still selecting, the toolbar would sit in its way.
    let selecting = false
    const measureKey = {}
    const measureSelection = (target: EditorView) => {
      if (!initial.floatingToolbar) {
        return
      }
      target.requestMeasure({
        key: measureKey,
        read: () => (selecting ? null : locateSelection(target, parent)),
        write: (next) => setSelection(next),
      })
    }

    const state = EditorState.create({
      doc: initial.value,
      extensions: [
        // Give custom submit/shortcut/mention handlers priority over defaultKeymap (e.g. Mod-Enter).
        Prec.highest(
          EditorView.domEventHandlers({
            mousedown(event) {
              selecting = event.button === 0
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

              if (event.key === "Escape" && onEscapeRef.current) {
                event.preventDefault()
                event.stopPropagation()
                onEscapeRef.current()
                return true
              }
              if (
                initial.singleLine &&
                event.key === "Enter" &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.isComposing
              ) {
                event.preventDefault()
                viewRef.current?.contentDOM.blur()
                return true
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
        initial.singleLine
          ? [
              markdown({ base: markdownLanguage, extensions: { remove: BLOCK_PARSERS } }),
              singleLineFilter,
            ]
          : markdown({ base: markdownLanguage, extensions: GFM }),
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
          if (
            update.docChanged ||
            update.selectionSet ||
            update.focusChanged ||
            update.geometryChanged
          ) {
            measureSelection(update.view)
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
    if (initial.autoFocus) {
      view.focus()
    }

    const handleSelectingEnd = () => {
      if (selecting) {
        selecting = false
        measureSelection(view)
      }
    }
    const handleMoved = () => measureSelection(view)
    if (initial.floatingToolbar) {
      window.addEventListener("mouseup", handleSelectingEnd)
      window.addEventListener("scroll", handleMoved, true)
      window.addEventListener("resize", handleMoved)
    }

    return () => {
      window.removeEventListener("mouseup", handleSelectingEnd)
      window.removeEventListener("scroll", handleMoved, true)
      window.removeEventListener("resize", handleMoved)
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
    // The editor only knows `\n`, so text stored with `\r\n` isn't a change by itself.
    const next = value.replace(/\r\n?/g, "\n")
    if (next !== current) {
      const head = Math.min(view.state.selection.main.head, next.length)
      view.dispatch({
        changes: { from: 0, to: current.length, insert: next },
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
  const floatingItems = preset === "line" ? LINE_TOOLBAR_ITEMS : SHORT_TOOLBAR_ITEMS
  const activeToolbarItems = preset === "changelog" ? CHANGELOG_TOOLBAR_ITEMS : TOOLBAR_ITEMS

  const mentionList = isPopupOpen ? (
    <div
      role="listbox"
      ref={mentionListRef}
      className={`fui-floating max-h-56 overflow-y-auto rounded-xl border border-line bg-popup p-1 shadow-float ${
        mentionsFloat ? "fixed z-1050" : "absolute right-0 left-0 z-30 mt-1"
      }`}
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
              <span className="text-xs font-medium text-fg-muted">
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
  ) : null

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <div
        className={
          toolbar === "selection"
            ? "fui-textarea-wrap"
            : `overflow-hidden rounded-lg border bg-bg transition-colors ${
                focused ? "border-line-strong" : "border-line"
              } ${disabled ? "opacity-55" : ""}`
        }
        data-disabled={disabled || undefined}
      >
        {toolbar === "full" && !disabled ? (
          <div
            role="toolbar"
            aria-label={strings.markdown.toolbarLabel}
            className="flex flex-wrap items-center gap-0.5 border-b border-line bg-card/60 px-1.5 py-1"
          >
            {activeToolbarItems.map((btn) => {
              const Icon = btn.icon
              return (
                <Button
                  key={btn.id}
                  tabIndex={-1}
                  tooltip={btn.hint}
                  aria-label={btn.label}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyTransform(btn.transform)}
                  variant="ghost"
                  size="icon-sm"
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </Button>
              )
            })}
            {preset === "changelog" ? (
              <>
                <span aria-hidden="true" className="mx-1 h-4 border-l border-line" />
                <Button
                  tabIndex={-1}
                  tooltip={strings.markdown.toolbar.changelogEntryHint}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyTransform(insertChangelogEntry)}
                  size="sm"
                >
                  {strings.markdown.toolbar.changelogEntry}
                </Button>
                {CHANGELOG_CATEGORY_BUTTONS.map((cat) => (
                  <Button
                    key={cat.id}
                    tabIndex={-1}
                    tooltip={strings.markdown.toolbar.insertCategoryHeading(cat.heading)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() =>
                      applyTransform((t, f, to) => insertChangelogCategory(t, f, to, cat.heading))
                    }
                    variant="ghost"
                    size="sm"
                  >
                    {cat.label}
                  </Button>
                ))}
                <span aria-hidden="true" className="mx-1 h-4 border-l border-line" />
                <Button
                  ref={iconButtonRef}
                  tabIndex={-1}
                  tooltip={strings.markdown.toolbar.insertIconHint}
                  aria-label={strings.markdown.toolbar.insertIcon}
                  aria-expanded={iconPickerOpen}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setIconPickerOpen((prev) => !prev)}
                  size="sm"
                  active={iconPickerOpen}
                >
                  <Shapes className="size-3.5" aria-hidden="true" />
                  <span>{strings.changelog.iconLabel}</span>
                </Button>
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

      {toolbar === "selection" && selection && !disabled ? (
        <SelectionToolbar
          selection={selection}
          items={floatingItems}
          onPick={(item) => applyTransform(item.transform)}
        />
      ) : null}

      {mentionList && mentionsFloat ? createPortal(mentionList, document.body) : mentionList}
    </div>
  )
}
