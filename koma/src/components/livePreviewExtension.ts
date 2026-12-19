import { syntaxTree } from "@codemirror/language"
import { StateField, type EditorState, type Range } from "@codemirror/state"
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view"
import { renderMarkdownToHtml } from "../markdown"
import {
  addTableColumn,
  addTableRow,
  findBareUrlsInText,
  normalizeExternalHref,
  parseCalloutBlock,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell,
  type MarkdownTable,
  type ParsedCallout,
} from "../markdownEditing"
import { isDocumentDarkTheme, renderMermaidSvg } from "../mermaidRender"
import { strings } from "../strings"

const MENTION_MATCH_RE = /(^|[^A-Za-z0-9._%+-])@([A-Za-z0-9]+-\d+)(?![A-Za-z0-9-])/g
const MERMAID_OPEN_RE = /^\s{0,3}(?:`{3,}|~{3,})\s*mermaid(?:\s|$)/i
const CLOSE_FENCE_RE = /^\s{0,3}(?:`{3,}|~{3,})\s*$/

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    if (range.to >= from && range.from <= to) {
      return true
    }
  }
  return false
}

class BulletWidget extends WidgetType {
  toDOM() {
    const span = document.createElement("span")
    span.className = "cm-live-bullet"
    span.textContent = "•"
    span.setAttribute("aria-hidden", "true")
    return span
  }
}

class ChecklistWidget extends WidgetType {
  readonly checked: boolean
  readonly from: number
  readonly to: number

  constructor(checked: boolean, from: number, to: number) {
    super()
    this.checked = checked
    this.from = from
    this.to = to
  }

  eq(other: ChecklistWidget): boolean {
    return (
      other.checked === this.checked && other.from === this.from && other.to === this.to
    )
  }

  toDOM(view: EditorView) {
    const input = document.createElement("input")
    input.type = "checkbox"
    input.tabIndex = -1
    input.className = "koma-checklist-box cm-live-checkbox"
    input.checked = this.checked
    input.setAttribute("aria-label", strings.markdown.toolbar.checklist)
    input.addEventListener("mousedown", (event) => {
      event.stopPropagation()
    })
    input.addEventListener("change", (event) => {
      event.stopPropagation()
      view.dispatch({
        changes: {
          from: this.from,
          to: this.to,
          insert: input.checked ? "[x]" : "[ ]",
        },
      })
    })
    return input
  }

  ignoreEvent(): boolean {
    return true
  }
}

class CalloutWidget extends WidgetType {
  readonly callout: ParsedCallout
  readonly nodeFrom: number

  constructor(callout: ParsedCallout, nodeFrom: number) {
    super()
    this.callout = callout
    this.nodeFrom = nodeFrom
  }

  eq(other: CalloutWidget): boolean {
    return (
      other.nodeFrom === this.nodeFrom &&
      other.callout.kind === this.callout.kind &&
      other.callout.title === this.callout.title &&
      other.callout.foldable === this.callout.foldable &&
      other.callout.body === this.callout.body
    )
  }

  toDOM(view: EditorView) {
    const root = document.createElement("div")
    root.className = "koma-callout cm-live-callout"
    root.dataset.callout = this.callout.kind
    root.title = strings.markdown.callout.editSource

    const title = document.createElement("div")
    title.className = "koma-callout-title"
    title.textContent = this.callout.title
    root.appendChild(title)

    if (this.callout.body.trim()) {
      const body = document.createElement("div")
      body.className = "koma-callout-body koma-markdown"
      body.innerHTML = renderMarkdownToHtml(this.callout.body)
      root.appendChild(body)
    }

    root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null
      if (target?.closest("[data-task-mention]") || target?.closest("a[href]")) {
        return
      }
      view.focus()
      view.dispatch({
        selection: { anchor: this.nodeFrom },
        scrollIntoView: true,
      })
    })
    return root
  }

  ignoreEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null
    if (target?.closest("[data-task-mention]") || target?.closest("a[href]")) {
      return false
    }
    return event.type === "mousedown"
  }
}

class MermaidWidget extends WidgetType {
  readonly source: string
  readonly nodeFrom: number

  constructor(source: string, nodeFrom: number) {
    super()
    this.source = source
    this.nodeFrom = nodeFrom
  }

  eq(other: MermaidWidget): boolean {
    return other.nodeFrom === this.nodeFrom && other.source === this.source
  }

  toDOM(view: EditorView) {
    const host = document.createElement("div")
    host.className = "koma-mermaid-host cm-live-mermaid"
    host.title = strings.markdown.mermaid.editSource

    const pre = document.createElement("pre")
    pre.className = "koma-mermaid-fallback"
    const code = document.createElement("code")
    code.textContent = this.source
    pre.appendChild(code)
    host.appendChild(pre)

    const dark = isDocumentDarkTheme()
    void renderMermaidSvg(this.source, dark).then((result) => {
      if (!host.isConnected) {
        return
      }
      if (result.ok) {
        host.innerHTML = result.svg
      } else {
        const err = document.createElement("div")
        err.className = "koma-mermaid-error"
        err.textContent = `${strings.markdown.mermaid.renderError}: ${result.error}`
        host.prepend(err)
      }
    })

    host.addEventListener("click", () => {
      view.focus()
      view.dispatch({
        selection: { anchor: this.nodeFrom },
        scrollIntoView: true,
      })
    })
    return host
  }

  ignoreEvent(event: Event): boolean {
    return event.type === "mousedown"
  }
}

class TableWidget extends WidgetType {
  readonly table: MarkdownTable
  readonly from: number
  readonly to: number

  constructor(table: MarkdownTable, from: number, to: number) {
    super()
    this.table = table
    this.from = from
    this.to = to
  }

  eq(other: TableWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      JSON.stringify(other.table) === JSON.stringify(this.table)
    )
  }

  toDOM(view: EditorView) {
    const wrapper = document.createElement("div")
    wrapper.className = "cm-live-table-wrap"

    const tableEl = document.createElement("table")
    tableEl.className = "koma-live-table"

    const commitTable = (nextTable: MarkdownTable) => {
      const nextMd = serializeMarkdownTable(nextTable)
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: nextMd },
      })
    }

    const startCellEdit = (
      cellEl: HTMLElement,
      rowIndex: number,
      colIndex: number,
      initial: string,
    ) => {
      if (cellEl.querySelector("input")) {
        return
      }
      const input = document.createElement("input")
      input.type = "text"
      input.value = initial
      input.className = "cm-live-table-input"
      input.setAttribute("aria-label", strings.markdown.table.cellInputLabel)
      cellEl.textContent = ""
      cellEl.appendChild(input)
      input.focus()
      input.select()

      let done = false
      const finish = (save: boolean) => {
        if (done) {
          return
        }
        done = true
        if (save && input.value !== initial) {
          commitTable(updateTableCell(this.table, rowIndex, colIndex, input.value))
        } else {
          cellEl.textContent = initial
        }
      }

      input.addEventListener("keydown", (event) => {
        event.stopPropagation()
        if (event.key === "Enter") {
          event.preventDefault()
          finish(true)
        } else if (event.key === "Escape") {
          event.preventDefault()
          finish(false)
        }
      })
      input.addEventListener("blur", () => finish(true))
    }

    const thead = document.createElement("thead")
    const headerRow = document.createElement("tr")
    this.table.headers.forEach((headerText, colIdx) => {
      const th = document.createElement("th")
      th.textContent = headerText
      const align = this.table.alignments[colIdx]
      if (align) {
        th.style.textAlign = align
      }
      th.addEventListener("click", (event) => {
        event.stopPropagation()
        startCellEdit(th, -1, colIdx, headerText)
      })
      headerRow.appendChild(th)
    })
    thead.appendChild(headerRow)
    tableEl.appendChild(thead)

    const tbody = document.createElement("tbody")
    this.table.rows.forEach((rowCells, rowIdx) => {
      const tr = document.createElement("tr")
      rowCells.forEach((cellText, colIdx) => {
        const td = document.createElement("td")
        td.textContent = cellText
        const align = this.table.alignments[colIdx]
        if (align) {
          td.style.textAlign = align
        }
        td.addEventListener("click", (event) => {
          event.stopPropagation()
          startCellEdit(td, rowIdx, colIdx, cellText)
        })
        tr.appendChild(td)
      })
      tbody.appendChild(tr)
    })
    tableEl.appendChild(tbody)
    wrapper.appendChild(tableEl)

    const bar = document.createElement("div")
    bar.className = "cm-live-table-bar"

    const makeAction = (label: string, onClick: () => void) => {
      const btn = document.createElement("button")
      btn.type = "button"
      btn.tabIndex = -1
      btn.textContent = label
      btn.className = "cm-live-table-btn"
      btn.addEventListener("mousedown", (event) => event.preventDefault())
      btn.addEventListener("click", (event) => {
        event.stopPropagation()
        onClick()
      })
      return btn
    }

    bar.appendChild(
      makeAction(`+ ${strings.markdown.table.addRow}`, () =>
        commitTable(addTableRow(this.table)),
      ),
    )
    bar.appendChild(
      makeAction(`+ ${strings.markdown.table.addColumn}`, () =>
        commitTable(addTableColumn(this.table)),
      ),
    )
    bar.appendChild(
      makeAction(strings.markdown.table.editSource, () => {
        view.focus()
        view.dispatch({
          selection: { anchor: this.from },
          scrollIntoView: true,
        })
      }),
    )
    wrapper.appendChild(bar)
    return wrapper
  }

  ignoreEvent(): boolean {
    return true
  }
}

function isTopLevelBlockRange(state: EditorState, from: number, to: number): boolean {
  const startLine = state.doc.lineAt(from)
  const endLine = state.doc.lineAt(to)
  return from === startLine.from && to === endLine.to
}

function extractMermaidBody(raw: string): string {
  const lines = raw.split("\n")
  if (lines.length === 0) {
    return ""
  }
  const inner = lines.slice(1)
  if (inner.length > 0 && CLOSE_FENCE_RE.test(inner[inner.length - 1])) {
    inner.pop()
  }
  return inner.join("\n")
}

function linkMarkAttributes(href: string): Record<string, string> {
  return {
    "data-href": href,
    title: `${href} (${strings.markdown.linkOpenHint})`,
  }
}

function rangesOverlap(ranges: ReadonlyArray<{ from: number; to: number }>, from: number, to: number): boolean {
  return ranges.some((r) => from < r.to && to > r.from)
}

function buildLivePreviewDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = []
  const excludedMentionRanges: Array<{ from: number; to: number }> = []
  const excludedLinkRanges: Array<{ from: number; to: number }> = []
  const bulletWidget = new BulletWidget()

  syntaxTree(state).iterate({
    enter(node) {
      const name = node.name

      // Multi-line Table widget
      if (name === "Table") {
        excludedMentionRanges.push({ from: node.from, to: node.to })
        excludedLinkRanges.push({ from: node.from, to: node.to })
        if (!selectionTouches(state, node.from, node.to) && isTopLevelBlockRange(state, node.from, node.to)) {
          const table = parseMarkdownTable(state.sliceDoc(node.from, node.to).split("\n"))
          if (table) {
            decorations.push(
              Decoration.replace({
                widget: new TableWidget(table, node.from, node.to),
                block: true,
              }).range(node.from, node.to),
            )
            return false
          }
        }
        return
      }

      // Fenced code blocks & Mermaid diagram preview
      if (name === "FencedCode") {
        excludedMentionRanges.push({ from: node.from, to: node.to })
        excludedLinkRanges.push({ from: node.from, to: node.to })
        const firstLine = state.doc.lineAt(node.from).text
        if (
          MERMAID_OPEN_RE.test(firstLine) &&
          !selectionTouches(state, node.from, node.to) &&
          isTopLevelBlockRange(state, node.from, node.to)
        ) {
          const source = extractMermaidBody(state.sliceDoc(node.from, node.to))
          decorations.push(
            Decoration.replace({
              widget: new MermaidWidget(source, node.from),
              block: true,
            }).range(node.from, node.to),
          )
          return false
        }
        const startLineNum = state.doc.lineAt(node.from).number
        const endLineNum = state.doc.lineAt(node.to).number
        for (let ln = startLineNum; ln <= endLineNum; ln += 1) {
          decorations.push(
            Decoration.line({ class: "cm-live-codeblock" }).range(state.doc.line(ln).from),
          )
        }
        return false
      }

      if (name === "CodeBlock") {
        excludedMentionRanges.push({ from: node.from, to: node.to })
        excludedLinkRanges.push({ from: node.from, to: node.to })
        return false
      }

      // Blockquotes & Obsidian callouts
      if (name === "Blockquote") {
        if (!selectionTouches(state, node.from, node.to) && isTopLevelBlockRange(state, node.from, node.to)) {
          const callout = parseCalloutBlock(state.sliceDoc(node.from, node.to).split("\n"))
          if (callout) {
            excludedMentionRanges.push({ from: node.from, to: node.to })
            excludedLinkRanges.push({ from: node.from, to: node.to })
            decorations.push(
              Decoration.replace({
                widget: new CalloutWidget(callout, node.from),
                block: true,
              }).range(node.from, node.to),
            )
            return false
          }
        }
        const startLineNum = state.doc.lineAt(node.from).number
        const endLineNum = state.doc.lineAt(node.to).number
        for (let ln = startLineNum; ln <= endLineNum; ln += 1) {
          decorations.push(
            Decoration.line({ class: "cm-live-quote" }).range(state.doc.line(ln).from),
          )
        }
        return
      }

      // Headings
      if (name.startsWith("ATXHeading")) {
        const level = Number.parseInt(name.slice("ATXHeading".length), 10) || 1
        const line = state.doc.lineAt(node.from)
        const headingClass =
          level === 1 ? "cm-live-h1" : level === 2 ? "cm-live-h2" : "cm-live-h3"
        decorations.push(Decoration.line({ class: headingClass }).range(line.from))
        if (!selectionTouches(state, line.from, line.to)) {
          const headerMark = node.node.getChild("HeaderMark")
          if (headerMark) {
            const hideEnd =
              state.sliceDoc(headerMark.to, headerMark.to + 1) === " "
                ? headerMark.to + 1
                : headerMark.to
            decorations.push(Decoration.replace({}).range(headerMark.from, hideEnd))
          }
        }
        return
      }

      // Inline formatting
      if (name === "StrongEmphasis" || name === "Emphasis" || name === "Strikethrough" || name === "InlineCode") {
        if (name === "InlineCode") {
          excludedMentionRanges.push({ from: node.from, to: node.to })
          excludedLinkRanges.push({ from: node.from, to: node.to })
        }
        const markClass =
          name === "StrongEmphasis"
            ? "cm-live-bold"
            : name === "Emphasis"
              ? "cm-live-italic"
              : name === "Strikethrough"
                ? "cm-live-strike"
                : "cm-live-code"
        decorations.push(Decoration.mark({ class: markClass }).range(node.from, node.to))
        if (!selectionTouches(state, node.from, node.to)) {
          const markName =
            name === "Emphasis" || name === "StrongEmphasis"
              ? "EmphasisMark"
              : name === "Strikethrough"
                ? "StrikethroughMark"
                : "CodeMark"
          for (const mark of node.node.getChildren(markName)) {
            decorations.push(Decoration.replace({}).range(mark.from, mark.to))
          }
        }
        return
      }

      // Links
      if (name === "Link") {
        excludedLinkRanges.push({ from: node.from, to: node.to })
        const urlNode = node.node.getChild("URL")
        const rawHref = urlNode ? state.sliceDoc(urlNode.from, urlNode.to) : ""
        const href = rawHref ? normalizeExternalHref(rawHref) : null
        if (urlNode) {
          excludedMentionRanges.push({ from: urlNode.from, to: urlNode.to })
        }
        const marks = node.node.getChildren("LinkMark")
        const textStart = marks[0]?.to ?? node.from
        const textEnd = marks[1]?.from ?? node.to
        const attrs = href ? linkMarkAttributes(href) : {}
        if (textEnd > textStart) {
          decorations.push(
            Decoration.mark({
              class: "cm-live-link",
              attributes: attrs,
            }).range(textStart, textEnd),
          )
        }
        const expanded = selectionTouches(state, node.from, node.to)
        if (!expanded && marks.length >= 2) {
          decorations.push(Decoration.replace({}).range(node.from, marks[0].to))
          decorations.push(Decoration.replace({}).range(marks[1].from, node.to))
        } else if (expanded && urlNode && href && urlNode.to > urlNode.from) {
          decorations.push(
            Decoration.mark({
              class: "cm-live-link",
              attributes: attrs,
            }).range(urlNode.from, urlNode.to),
          )
        }
        return
      }

      // Autolinks (<https://...> or <mailto:...>)
      if (name === "Autolink") {
        excludedLinkRanges.push({ from: node.from, to: node.to })
        excludedMentionRanges.push({ from: node.from, to: node.to })
        const raw = state.sliceDoc(node.from, node.to)
        const href = normalizeExternalHref(raw)
        if (href) {
          const hasAngles = raw.startsWith("<") && raw.endsWith(">") && raw.length > 2
          const innerFrom = hasAngles ? node.from + 1 : node.from
          const innerTo = hasAngles ? node.to - 1 : node.to
          if (innerTo > innerFrom) {
            decorations.push(
              Decoration.mark({
                class: "cm-live-link",
                attributes: linkMarkAttributes(href),
              }).range(innerFrom, innerTo),
            )
          }
          if (hasAngles && !selectionTouches(state, node.from, node.to)) {
            decorations.push(Decoration.replace({}).range(node.from, node.from + 1))
            decorations.push(Decoration.replace({}).range(node.to - 1, node.to))
          }
        }
        return
      }

      // Interactive Checklist checkboxes (always rendered so one click toggles)
      if (name === "TaskMarker") {
        const raw = state.sliceDoc(node.from, node.to)
        const checked = /^\[[xX]\]$/.test(raw)
        decorations.push(
          Decoration.replace({
            widget: new ChecklistWidget(checked, node.from, node.to),
          }).range(node.from, node.to),
        )
        if (checked) {
          const line = state.doc.lineAt(node.to)
          const textFrom = Math.min(line.to, node.to + 1)
          if (line.to > textFrom) {
            decorations.push(Decoration.mark({ class: "cm-live-task-done" }).range(textFrom, line.to))
          }
        }
        return
      }

      // Bullet dots when cursor is outside the line
      if (name === "ListMark") {
        const parentTask = node.node.parent?.getChild("TaskMarker")
        if (parentTask) {
          return
        }
        const markerText = state.sliceDoc(node.from, node.to)
        if ((markerText === "-" || markerText === "*" || markerText === "+") && !selectionTouches(state, state.doc.lineAt(node.from).from, state.doc.lineAt(node.from).to)) {
          decorations.push(
            Decoration.replace({ widget: bulletWidget }).range(node.from, node.to),
          )
        }
      }
    },
  })

  // Bare URLs and mailto links outside code, Markdown links, and autolinks
  const docText = state.doc.toString()
  for (const bare of findBareUrlsInText(docText)) {
    if (rangesOverlap(excludedLinkRanges, bare.from, bare.to)) {
      continue
    }
    excludedMentionRanges.push({ from: bare.from, to: bare.to })
    decorations.push(
      Decoration.mark({
        class: "cm-live-link",
        attributes: linkMarkAttributes(bare.href),
      }).range(bare.from, bare.to),
    )
  }

  // Task ID @mentions outside code blocks, inline code, and URLs
  MENTION_MATCH_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MENTION_MATCH_RE.exec(docText)) !== null) {
    const prefixLen = match[1].length
    const taskId = match[2]
    const from = match.index + prefixLen
    const to = from + 1 + taskId.length
    const inExcluded = excludedMentionRanges.some((r) => from < r.to && to > r.from)
    if (inExcluded || selectionTouches(state, from, to)) {
      continue
    }
    decorations.push(
      Decoration.mark({
        class: "koma-mention-chip",
        attributes: { "data-task-mention": taskId },
      }).range(from, to),
    )
  }

  return Decoration.set(decorations, true)
}

/** StateField holding Obsidian-style live-preview decorations (including multi-line block widgets). */
export const livePreviewField = StateField.define<DecorationSet>({
  create(state) {
    return buildLivePreviewDecorations(state)
  },
  update(value, tr) {
    if (tr.docChanged || tr.selection) {
      return buildLivePreviewDecorations(tr.state)
    }
    return value
  },
  provide: (field) => EditorView.decorations.from(field),
})
