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
| Signature color | Placeholder violet (`#7c3aed` Fill / `#a78bfa` Text) in `koma/src/index.css` | Open — awaiting Terminal Control Center's final hue before unifying |
| Density | Undecided (`Compact` planned for Kanban/List triage) | Open — awaiting confirmation |
| Icon set | Lucide (`lucide-react`) | Locked |
| Touch support | No (Windows desktop pointer + keyboard first) | Locked |
| Themes | Follows the Windows app theme. Light Mode uses a `#f3f3f3` solid fallback, a 3.5% black panel tint, 85% white cards, and `#1b1b1b` primary text. | Locked |
| Deviations | Frosted-glass Mica backdrop applied to window and chrome layers while keeping card surfaces solid enough for crisp contrast during drag-and-drop | Locked |

---

## Token Rules

- Every color in the UI comes from the `@theme` block in `koma/src/index.css` using `light-dark(...)`. Never write raw hex or `rgb(...)` values inside React components.
- Placeholder signature tokens (`--color-accent`, `--color-accent-hover`, `--color-accent-fill`, `--color-accent-fill-hover`) are intentionally isolated in `koma/src/index.css` so finalizing Koma's signature hue only edits four lines.
- `[data-backdrop="mica"]` on `<html>` keeps the root page transparent so Windows 11 Mica shows through; `solid` falls back to `--color-bg` (`#202020` in dark mode).

---

## App Icon

- Minimal Crest Shogi piece (`駒`) outlined in `#51a2ff` with a promoted chevron mark inside, centered on Terminal Control Center's dark squircle (`#171717` fill, `#404040` border) so both developer tools read together on the Windows taskbar.
- Source SVG lives at `koma/src-tauri/icons/source.svg` (generated into the `.ico` / `.png` bundle set via `npm run tauri -- icon src-tauri/icons/source.svg`) and is mirrored at `koma/public/favicon.svg`.
