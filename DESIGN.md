---
type: Agent Instructions
---
# Koma Design Reference

> [!abstract]
> Inherits the workspace's shared [DESIGN.md](../../DESIGN.md) (colors, window transparency, typography, radii, states, controls, motion and copy). Koma uses `@fuzen/ui` wherever it has the control.

---

## App Declarations

| Declaration | Value | Status |
| --- | --- | --- |
| Signature color | Blue (`#155dfc` Fill / `#51a2ff` Text), Fuzen-Kit's default | Locked |
| List density | Compact, set once on `<html>` (`data-fui-density`) | Locked |
| Icon set | Lucide (`lucide-react`) | Locked |
| Touch support | No (Windows desktop pointer + keyboard first) | Locked |
| Themes | Dark and light. Follows the Windows app theme by default (Auto), or a Dark or Light override from the title bar button or Settings → Appearance | Locked |
| Deviations | See [Deviations](#deviations) | Locked |

---

## Deviations

Everything here differs from the shared DESIGN.md on purpose.

- **Project colors**: a project's own color tints its marks, its open sidebar row and its title bar tab (see [Project Identity](#project-identity)). The shapes are the shared ones.
- **Status colors on board columns and tiles**: the four open groups carry a hue (see [Status-Group Colors](#status-group-colors)).
- **Priority ramp**: ten steps from cold blue to hot red.
- **Task hover card**: every task reference shows it, after 450 ms (see [Task References](#task-references)).
- **Card drag animation**: a tilted card, a dimmed source and a dashed landing slot (see [Motion](#motion)).

---

## Token Rules

- Colors come from Fuzen-Kit's `--fui-*` tokens. The `@theme inline` block in `koma/src/index.css` gives them Koma's utility names (`bg-card`, `text-fg-muted`), so transparency and the light theme follow by themselves. Never write raw hex or `rgb(...)` values inside React components.
- `card` is a raised surface, `surface` and `bg` are recessed wells, `popup` is solid in every window. A panel over content uses `bg-popup` with `fui-floating`.
- Only Koma's own meanings are declared in Koma: status groups, the priority ramp and the named project hues. Green stays out of the ramp because it means Success.
- Window transparency (Off, Mica, Mica Alt, Acrylic, with a strength, per theme) is Fuzen-Kit's: `setBackdrop` in `App.tsx` and `BackdropPicker` in Settings and the setup wizard. The choice lives in the app's `localStorage`; `AppSettings.backdrop` is only read once, to carry over the older choice.

---

## Controls

- Buttons, fields, selects, switches, number steppers, segmented controls, tabs, shortcut fields, status messages, list rows, badges, popover panels, collapsible sections, the task drawer and rendered Markdown are Fuzen-Kit's, used directly.
- Thin adapters keep Koma's own props: `ContextMenu` (groups), `SegmentedControl` (visible label, success, warning and error tones), `Dialog` (mounted while open), `EmptyState`, `AnimatedCount`, `CommandPalette` (Koma's own search), `HoverPreviewCard` (a task's details), `ExpandingIconButton` (the shared learned button, counting clicks per action in `AppSettings.icon_action_uses`).
- Badges are squared. Those written with several parts are a plain `span` or `button` with the `fui-badge` class and a `data-tone`.
- Board sub-groups, check groups and the Command Center's groups use the collapsible section's bar, since many short rows follow. Settings use its line.
- The parts of the task drawer have an `id` from `koma/src/taskSections.ts`, which its shortcuts scroll to.
- `DialogShell` gives the same scrim, card and animation to dialogs that lay themselves out: New Task, Run Check and File Preview.
- Every multi-line field is `MarkdownEditor`. Long texts (descriptions, comments, notes for agents, concerns) have its full toolbar. Short ones use `toolbar="selection"`: Fuzen-Kit's text field look, and a few buttons over the selected text (`SelectionToolbar`, above it, or under it near the title bar). It stays in Koma because it depends on Koma's editor, and moves to Fuzen-Kit if another app wants it. Titles, names, paths and check steps stay plain.
- Notes inside cards and lists are `MarkdownBody` with `compact` (`12 px`, in the surrounding text color).
- Hover texts are `data-tooltip` (or a Fuzen-Kit control's `tooltip`), never `title`.
- Mark Done on review cards is the soft green `success` button; New Task stays the one `primary` of the window.
- The title bar's search field moves to an icon at the right while the project tabs would reach it.

---

## Project Identity

- Each project may pick a Lucide icon or a custom file icon (`.ico`, `.exe`, `.png`, or `.svg`, referenced by project-relative path or imported into `.tasks/icons/` when picked outside the project) and a color: a named hue from the shared palette (`--color-hue-*` in `koma/src/index.css`, tuned per theme) or a custom `#rrggbb`, used as given. Subprojects share the same icon picker (defaulting to `Boxes`). All live in `.tasks/project.json`. File icons always render in their native colors (`object-contain`), never CSS-tinted by the project color.
- The color tints only the project's own marks and elevated headers: its icon (sidebar, tile, page headers, New Task, Task Drawer), the open sidebar row (the shared wash and text, in the project's color, for both the project and its active subproject), a subtle header wash with tinted top accent and prefix pill in the project header, the active title-bar project tab indicator, a thin top accent on its tile, New Task dialog, and Task Drawer, and its ID prefix where tasks from several projects mix (Command Center, command palette, cross-project Related links).
- The main Board/List/content canvas always stays neutral (no ambient full-page wash), and a project color never replaces status colors or selection semantics on task cards. Without a color, every surface follows the neutral chrome.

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

## Motion

> [!abstract]
> Koma follows the shared motion standard, Selective Spring: small controls spring slightly, surfaces glide, and leaving is faster than arriving.

- The tokens are Fuzen-Kit's. `koma/src/index.css` names them `--motion-*` and `--ease-*`, and `koma/src/motion.ts` repeats them in seconds for what the Motion library animates.
- **Never delay input**: clicks, typing and shortcuts stay active during every transition, and route switches never wait on an exit animation.
- **Reduced motion follows Windows**: `<MotionConfig reducedMotion="user">` at the app root and `prefers-reduced-motion` in CSS, with no extra Koma setting.
- **Theme change**: Fuzen-Kit's circle reveal from the title bar button.

### Area Patterns

1. **Overlays**:
   - **Dialogs**: Fuzen-Kit's glide and frosted scrim, through `Dialog` and `DialogShell`.
   - **Setup Wizard Stepper** (`OnboardingWizard`): uses the shared multi-step wizard stepper (completed step circles and completed connector segments turn Semantic Green simultaneously via stroke-drawn checkmark and parallel connector sweep; active step uses a crisp Text Primary neutral border on Control surface with a micro-spring pop and directional `±18 px` step-body slide) at the **`400 ms` onboarding pace**.
   - **Task Drawer** (`TaskDrawer`): Fuzen-Kit's focus drawer. It and its scrim start below the title bar (`2.75rem`), never over it. Opening another task from it swaps the content while the drawer stays put.
   - **Menus**: Fuzen-Kit's. **Popovers, the palette and the hover card**: Fuzen-Kit's. The priority picker opens over its card with a slight spring (`CardQuickActionHost`).
   - **Notifications**: Fuzen-Kit's.
2. **Board**:
   - The outer `@dnd-kit` sortable wrapper owns drag transforms exclusively; Motion lives strictly on an inner card wrapper.
   - Motion `layout="position"` and entrance animations are suppressed while any board or card drag is active (`isBoardDragging || isDragging`), avoiding transform fighting.
   - `DragOverlay` uses a subtle lift scale and glides into its landing slot on drop (`getBoardDropAnimation`, disabled under reduced motion).
   - **Drag-to-Slot Choreography**: Holding a dragged card dims the source card to `45%` opacity, lifts and tilts the dragged card `1.4°` with a floating shadow, and glides the target column slot open (`180 ms` `--ease-surface`) revealing a dashed Signature-tinted landing zone.
3. **Navigation & Sidebar**:
   - View, project, and workspace tab switches use a non-blocking `180ms` enter fade with a `4px` vertical settle (`VIEW_ENTER_MOTION`).
   - `Sidebar` collapse/expand uses `--motion-panel`, with a smooth fold for subproject lists.
4. **Small Interactions**:
   - `.koma-pressable` applies the shared press dip (`scale(0.955)`) on action buttons and chips (excluding native Windows caption controls), with gentle checkbox scale feedback (`scale(0.92)`).
   - The title-bar project tabs share a sliding wash (`layoutId`), as Fuzen-Kit's segmented control does.
   - `AnimatedCount` rolls the digits that change (board column/sub-group totals, sidebar badges, waiting checks badge, Command Center totals and groups).
   - Existing `PrioritySlider` (`@KOMA-050`), and `ExpandingIconButton` (`@KOMA-045`) use the shared `--motion-*` tokens.
   - **Manual Check Pass**: Marking a manual check as passed plays a blur-rotate micro-spring pop with a stroke-drawn Semantic Green checkmark (`260 ms` `stroke-dashoffset`).

---

## App Icon

- Minimal Crest Shogi piece (`駒`) outlined in `#51a2ff` with a promoted chevron mark inside, centered on the shared dark rounded square (`#0c0c0c` fill, `#404040` border at 16) that every app shares.
- Source SVG lives at `koma/src-tauri/icons/source.svg` (generated into the `.ico` / `.png` bundle set via `npm run tauri -- icon src-tauri/icons/source.svg`) and is mirrored at `koma/public/favicon.svg`.
- The command line (`cli\Koma-CLI.exe`, and the `koma.exe` that starts it) has its own icon: the same piece with a `>_` prompt in place of the chevron, so the two programs can be told apart in Explorer and Task Manager. Source SVG lives at `koma/cli/icons/source.svg`, its Dev version (from Fuzen-Kit's `scripts/dev-icon.mjs`) in `koma/cli/icons/dev/`, and `koma/cli/build.rs` embeds the right one.
