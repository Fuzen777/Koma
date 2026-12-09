---
type: Agent Instructions
---
# Koma Design Reference

> [!abstract]
> Inherits the workspace's shared [DESIGN.md](../../DESIGN.md) (including the Mica Variant backdrop, neutral ladder, typography, radii, states, and copy casing rules).

---

## App Declarations

| Declaration | Value | Status |
| --- | --- | --- |
| Signature color | Blue (`#155dfc` Fill / `#51a2ff` Text, light mode `#1447e6` Text / `#155dfc` Fill) in `koma/src/index.css` — unified with Terminal Control Center | Locked |
| Density | Undecided (`Compact` planned for Kanban/List triage) | Open — awaiting confirmation |
| Icon set | Lucide (`lucide-react`) | Locked |
| Touch support | No (Windows desktop pointer + keyboard first) | Locked |
| Themes | Follows the Windows app theme by default (Auto), or a Dark or Light override from the title bar switch or Settings → Appearance. Light Mode uses a `#f3f3f3` solid fallback, a 3.5% black panel tint, 85% white cards, and `#1b1b1b` primary text. | Locked |
| Deviations | User-selectable Mica (default), Acrylic, or Off applied to window and chrome layers while keeping card surfaces solid enough for crisp contrast during drag-and-drop | Locked |

---

## Token Rules

- Every color in the UI comes from the `@theme` block in `koma/src/index.css` using `light-dark(...)`. Never write raw hex or `rgb(...)` values inside React components.
- Signature color tokens (`--color-accent`, `--color-accent-hover`, `--color-accent-fill`, `--color-accent-fill-hover`, `--color-accent-soft`, `--color-accent-border`) are declared in `koma/src/index.css` and match Terminal Control Center's Blue palette.
- Priority has one color ramp, `--color-priority-1` (cold blue) to `--color-priority-10` (hot red) through amber, declared in a `@theme static` block. Anything that colors a priority uses these tokens; green stays out of the ramp because it means Success.
- Mica and Acrylic keep the root page transparent. Off and unavailable effects use `--color-bg` (`#202020` in dark mode).

---

## Project Identity

- Each project may pick a Lucide icon and a color: a named hue from the shared palette (`--color-hue-*` in `koma/src/index.css`, tuned per theme) or a custom `#rrggbb`, used as given. Both live in `.tasks/project.json`.
- The color tints only the project's own marks: its icon (sidebar, tile, page headers), a thin top accent on its tile and board header, and its ID prefix where tasks from several projects mix (Command Center, command palette, cross-project Related links).
- A project color never replaces the signature color, status colors or selection states. Without a color, the icon follows the neutral chrome.

---

## Status-Group Colors

- Koma gives the four open status groups a meaning-bearing hue, as `--color-group-<group>` tokens (with `-soft` and `-border` shades) in `koma/src/index.css`: Triage amber (needs sorting), Pending neutral (waiting, not started), Active blue (in progress), Review teal (almost done).
- Green is not a group color: it stays Success, and marks a project with nothing open as All Clear.
- Today they color the All Projects tiles: a pill per non-empty group (status-color recipe: tinted fill, colored text, 30% border) and a thin segmented bar at 60% opacity as a quiet at-a-glance hint. Empty groups are hidden.

---

## Task References

- Every task reference uses the shared task-reference component and shows the hover card. This covers ID chips, title rows, cards, picker rows and mentions.
  - `TaskReference` (`koma/src/components/TaskReference.tsx`) makes any element a reference; `TaskId` prints an ID, as plain text inside a reference or as its own hoverable chip.
  - Screens never mount `HoverPreviewCard` or keep hover timers of their own. One provider at the app root owns the only card.
- The card opens after the pointer rests for 450 ms and closes on leave, press, right-click, scroll, Escape, or when the reference unmounts.
- It stays closed where it would get in the way: while a board card is being dragged, and on the open task's own ID in the drawer header.
- `taskReference.test.ts` fails `Scripts\Check.cmd` when a task ID is rendered outside `TaskId` or the card is used outside the shared component.

---

## App Icon

- Minimal Crest Shogi piece (`駒`) outlined in `#51a2ff` with a promoted chevron mark inside, centered on the shared dark rounded square (`#111111` fill, `#404040` border) so Koma and Terminal Control Center read together on the Windows taskbar.
- Source SVG lives at `koma/src-tauri/icons/source.svg` (generated into the `.ico` / `.png` bundle set via `npm run tauri -- icon src-tauri/icons/source.svg`) and is mirrored at `koma/public/favicon.svg`.
