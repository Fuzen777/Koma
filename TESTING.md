---
type: General Documentation
---
# Koma Manual Testing

> [!abstract]
> Tracks real-app GUI and end-to-end checks that automated unit and lint suites cannot verify on their own.

---

## Pending Checks

| Version | Area | Steps and Expected Result | Status |
| --- | --- | --- | --- |
| 0.1.30 | Discard Untouched Description | Turn on Discard Untouched Description for a template with a description, then create a task from it without touching the description, and another after editing it. The first has no description; the second keeps the edit. | Passed in the browser preview. Windows app check pending. |
| 0.1.29 | Priority Colors | In New Task, the drawer and a template, hover priority steps, then click one. The hovered range previews in ramp colors and the click fills it with a short wave. Check both themes, and with Windows animation effects off. | Passed in the browser preview (dark). Windows app check pending. |
| 0.1.28 | Resize Columns | Drag the edge between two board columns, then double-click it. The column widens while the others share the rest, then returns to auto. Switch projects and back; the width is kept. | Passed in the browser preview (drag, arrow keys, Enter reset, kept per project). Windows app check pending. |
| 0.1.26 | Projects Page | Click Projects in the sidebar (also collapsed). Reorder tiles, use New Task and Configure on a tile, then go back. Settings shows only app preferences. | Passed in the browser preview. Windows app check pending. |
| 0.1.25 | Task Hover Cards | Hover a task in the command palette, a picker, the drawer's Blocked By and Related chips, a Markdown mention and a sync conflict row. Each shows the hover card after a short pause. Press Enter in the palette; the card closes with it. Drag a board card; no card opens. | Passed in the browser preview (Command Center, palette, Related chip, mention). Windows app check pending. |
| 0.1.24 | Type Board | Switch a project to Type, drag a card to another type, and use + on a type column. Switch projects and back; each keeps its own choice. | Passed in the browser preview. Windows app check pending. |
| 0.1.23 | Reorder Templates | Drag global and project templates into a new order, then open New Task. The dropdown and F-keys follow that order. | Passed in the browser preview. Windows app check pending. |
| 0.1.22 | Reorder Projects | Drag a project in the sidebar, then reorder one in Settings with the keyboard. Restart Koma; the order is kept everywhere. | Passed in the browser preview. Windows app check pending. |
| 0.1.21 | Related Tasks | Link two tasks from the drawer, then open the other task. The link shows there and can be removed from either side. | Passed in the browser preview. Windows app check pending; republish the CLI before agents use related links. |
| 0.1.20 | Task Pickers | In New Task and the drawer, search Parent Task and Blocked By, pick with Enter or a click, and clear the parent. | Passed in the browser preview. Windows app check pending. |
| 0.1.19 | Column Right-Click Menu | Right-click an empty part of a column and choose New Task With Type, then a type. New Task opens with that type and status. | Passed in the browser preview. Windows app check pending. |
| 0.1.18 | Card Right-Click Menu | Right-click a Board card near each window edge. Use Move To, Assign Type, Mark as Done, and Copy Task ID. Press Escape and click outside to close. | Passed in the browser preview. Windows app check pending. |
| 0.1.17 | Comment Name | Set Your Comment Name, then comment on a task. The comment shows that name with the Human badge. | Passed in the browser preview. Windows app check pending. |
| 0.1.16 | Dropdown Theme Switch | With Koma open, switch Windows between Dark and Light, then open several dropdowns. Their text and background match the new theme. | Live switch passed in the browser preview. Windows app check pending (WebView2 popups). |
| 0.1.15 | Preferences Auto-Save | Change each Board and Keyboard preference, leave Settings, and return. Each value is kept. | Passed in the browser preview. Windows app check pending. |
| 0.1.14 | Card Title Lines | Set Card Title Lines to 2, then 6, and save. Long titles on the Board cut off at that many lines. | Passed in the browser preview. Windows app check pending. |
| 0.1.13 | Board Column Width | Resize the window wide and narrow. Columns fill the width equally, then scroll once they reach 288 px. | Passed in the browser preview at 2200 and 1400 px. Windows app check pending. |
| 0.1.12 | Board Drag to Next Column | Drag cards Triage to Pending and Review to Done, hovering a card in the target column. The target highlights and the card lands there. | Passed in the browser preview. Windows app check pending. |
| 0.1.11 | Column New Task | Click + on a board column, then pick a template. The status stays on that column. | Passed in the browser preview. Windows app check pending. |
| 0.1.10 | New Task Keys | In New Task, press F2, Ctrl+F3, then Ctrl+Enter. The template and type change, then the task is created. | Passed in the browser preview. Windows app check pending (WebView2 function keys). |
| 0.1.9 | New Task Title | Type a long title in New Task. It wraps onto more lines, and Enter creates the task. | Passed in the browser preview. Windows app check pending. |
| 0.1.7 | Right-Click Menu | Right-click the board, sidebar, and a card: no menu. Right-click a text field and selected text: the native menu appears. | Pending. Checks passed; needs a visual check in the Windows app. |
| 0.1.5 | Priority Badge | Open a board and the list. Each priority badge shows only its number. | Pending. Checks passed; needs a visual check in the Windows app. |
| 0.1.4 | Portable Build and MCP | Publish the desktop app and CLI together. Check the installed CLI version and all three client registrations. | Passed. The desktop app launched, the installed CLI reported 0.1.4, Claude Code connected, and Codex and Antigravity listed the installed server as enabled. |
| 0.1.4 | Backdrop Toggle | Click the segments and use arrow keys in both themes. Restart with Acrylic selected. | Passed in the Windows app. Verified keyboard focus, wraparound, active highlight, native effects, and saved selection. |
| 0.1.3 | Window Backdrop | Switch between Mica, Acrylic, and Off in both Windows themes. Reopen Koma and check the saved choice. | Passed in an isolated Windows app instance. Verified native material, both WebView palettes, restart persistence, and older settings. |
| 0.1.2 | Windows App Theme | Switch Windows between Light and Dark with the same board open. Check text and surfaces with the drawer open and closed, including its dimming overlay. | Edge passed for both palettes and live switching. Native Mica appearance pending. |
| 0.1.0 | Mica Shell and Window Controls | Launch `Scripts\Dev.cmd` on Windows 11; verify frameless window opens without white flash, Mica backdrop renders cleanly, Maximize/Restore + double-click toggle work, and BÉPO/QWERTY `Ctrl+K` / `Ctrl+Shift+N` shortcuts fire cleanly. (User confirmed Mica & window controls work; `Ctrl+N` Everything clash resolved via `Ctrl+Shift+N` default and Settings rebind options.) | Passed |
| 0.1.0 | Command Center, Kanban Drag-and-Drop, and Hover Previews | Run `npm run dev` or `Scripts\Dev.cmd`; drag cards across and within Board columns, confirm `Done` cutoff shows `"View N Older in Archive"`, hover a Kanban card or List row near the right/bottom edge for 450 ms to verify `HoverPreviewCard` viewport clamping and Escape/scroll dismissal, and test inline triage controls in List, Parked, and Archive. | Pending |
| 0.1.0 | New Task Modal, Detail Drawer, `@ID` Links, Comments, and Templates | Open `New Task`, switch templates cleanly vs with edited description (confirm guard), test `@` autocomplete across projects, open `TaskDrawer` to verify expand toggle, auto-save on blur, `@ID-###` chip hover/navigation, adding a Linear comment, **Move to Project…** with mention rewrite, external `.json` conflict banner (`Load External` / `Overwrite with Mine`), and creating/duplicating/setting default templates in `Templates`. | Pending |
| 0.1.0 | Command Palette, Settings, and Divergence Sync UI | Press `Ctrl+K` to search tasks (including moved aliases), jump between projects/views, and trigger `New Task`; in `Settings`, add/rescan a watched folder, pin/initialize a `.tasks/` project, reorder project statuses & toggle `Show on Board`, adjust `Done` cutoff, rebind the `New Task` shortcut (`Ctrl+Shift+N` / `Ctrl+M` / `Alt+N` / `Ctrl+N`), and copy the MCP / `AGENTS.md` snippets; edit a task `.json` externally to trigger `DivergenceBanner` and test per-task **Keep App** / **Keep Repo** plus confirmed bulk **Push App to Repo** / **Pull Repo to App** in `DivergenceModal`. | Pending |
| 0.1.1 | App Icon in Taskbar and Installer | Install or launch `Koma.exe` and `Koma_0.1.1_x64-setup.exe`; confirm the Minimal Crest Shogi icon renders crisply beside Terminal Control Center on the Windows 11 taskbar, Alt+Tab switcher, and desktop/Start Menu installer shortcut. | Pending |
