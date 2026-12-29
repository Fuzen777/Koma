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

- Each project may pick a Lucide icon or a custom file icon (`.ico`, `.exe`, `.png`, or `.svg`, referenced by project-relative path or imported into `.tasks/icons/` when picked outside the project) and a color: a named hue from the shared palette (`--color-hue-*` in `koma/src/index.css`, tuned per theme) or a custom `#rrggbb`, used as given. Subprojects share the same icon picker (defaulting to `Boxes`). All live in `.tasks/project.json`. File icons always render in their native colors (`object-contain`), never CSS-tinted by the project color.
- The color tints only the project's own marks and elevated headers: its icon (sidebar, tile, page headers, New Task, Task Drawer), the active sidebar row wash and left indicator bar (for both the project and its active subproject), a subtle header wash with tinted top accent and prefix pill in the project header, the active title-bar project tab indicator, a thin top accent on its tile, New Task dialog, and Task Drawer, and its ID prefix where tasks from several projects mix (Command Center, command palette, cross-project Related links).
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
> Motion brings Koma to life without turning it into a party: crisp, fast Windows Fluent timing that never delays input and respects the OS setting automatically.

### Principles & Guardrails

- **Never delay input**: clicks, typing, and keyboard shortcuts remain active during every transition; route switches never wait on an exit animation.
- **Compositor-first**: animate `transform` and `opacity` by default (width/clip transitions are reserved for the collapsible sidebar, drawer expansion, and expanding icon button labels).
- **Reduced motion follows Windows**: `<MotionConfig reducedMotion="user">` at the app root paired with CSS `@media (prefers-reduced-motion: reduce)` collapses spatial motion to instant or opacity-only changes when Windows "Animation effects" is off, with no extra Koma setting.

### Token Scale

Defined in `koma/src/index.css` and mirrored in `koma/src/motion.ts`:

| Token | Duration / Curve | Used For |
| --- | --- | --- |
| `--motion-micro` | `120ms` | Button press, hover/focus shifts, toggles, checkboxes, count ticks |
| `--motion-fast` | `160ms` | Context menus, popovers, hover preview cards, expanding icon button labels, overlay exits |
| `--motion-normal` | `220ms` | Modals, toasts, view/tab switches, board card enter/leave and settle, priority slider fill (`@KOMA-050`) |
| `--motion-panel` | `240ms` | Task drawer slide, sidebar collapse/expand, theme switch View Transition (`280ms` for `--motion-theme-icon` spin-in, `@KOMA-048`) |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | Entrances and layout shifts (fast start, crisp settle) |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Exits (~70% of entrance duration so closing feels snappy) |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | In-place state changes (sidebar width, expanding button labels, collapse sections) |

Critically damped spring (`stiffness: 500`, `damping: 38`, `mass: 0.8`) is reserved for spatial continuity (segmented pill glide, active indicator glide, and board card reflow settle) with zero playful bounce.

### Area Patterns

1. **Overlays**:
   - **Modals** (`CommandPalette`, `NewTaskModal`, `OnboardingWizard`, `DivergenceModal`, `ChangelogModal`, `DuplicatesAuditModal`, `DoneGateHost`, `DeferralPrompt`, `SubprojectDialog`): backdrop fade + panel `opacity` / `scale(0.97 → 1)` / `y: 6px → 0`.
   - **Setup Wizard Stepper** (`OnboardingWizard`): uses the shared multi-step wizard stepper (completed step circles and completed connector segments turn Semantic Green simultaneously via stroke-drawn checkmark and parallel connector sweep; active step uses a crisp Text Primary neutral border on Control surface with a micro-spring pop and directional `±18 px` step-body slide) at the **`400 ms` onboarding pace**.
   - **Task Drawer** (`TaskDrawer`): backdrop fade + slide from right (`x: 28px → 0`). It and its backdrop start below the title bar (`top-11`, the bar's `--fui-title-bar-height`), never over it.
   - **Menus, Popovers & Hover Preview Card** (`ContextMenu`, `CardQuickActionHost`, `ColorPickerPopover`, `HoverPreviewCard`): `--motion-fast` fade + `scale(0.97 → 1)` + `-4px` vertical shift, clamped using layout dimensions so scale never distorts edge placement.
   - **Toast Stack** (`ToastStack`): slide in from bottom-right with smooth `layout="position"` reflow on dismiss.
2. **Board**:
   - The outer `@dnd-kit` sortable wrapper owns drag transforms exclusively; Motion lives strictly on an inner card wrapper.
   - Motion `layout="position"` and entrance animations are suppressed while any board or card drag is active (`isBoardDragging || isDragging`), avoiding transform fighting.
   - `DragOverlay` uses a subtle lift scale and glides into its landing slot on drop (`getBoardDropAnimation`, disabled under reduced motion).
   - **Drag-to-Slot Choreography**: Holding a dragged card dims the source card to `45%` opacity, lifts and tilts the dragged card `1.4°` with a floating shadow, and glides the target column slot open (`180 ms` `--ease-surface`) revealing a dashed Signature-tinted landing zone.
3. **Navigation & Sidebar**:
   - View, project, and workspace tab switches use a non-blocking `180ms` enter fade with a `4px` vertical settle (`VIEW_ENTER_MOTION`).
   - `Sidebar` collapse/expand uses `--motion-panel` (`240ms`) with `--ease-standard`, smooth animated collapse/expand for subproject lists, and a gliding left active indicator (`layoutId="sidebar-active-indicator"`).
4. **Small Interactions**:
   - `.koma-pressable` applies a subtle `scale(0.98)` tactile press on action buttons and chips (excluding native Windows caption controls), with gentle checkbox scale feedback (`scale(0.92)`).
   - `SegmentedControl` and title-bar project tabs share a sliding active fill (`layoutId`).
   - `AnimatedCount` ticks tabular counters cleanly when counts change (board column/sub-group totals, sidebar badges, waiting checks badge, Command Center summary strip).
   - Existing `PrioritySlider` (`@KOMA-050`), `ExpandingIconButton` (`@KOMA-045`), and theme crossfade (`@KOMA-048`) use the shared `--motion-*` tokens.
   - **Manual Check Pass**: Marking a manual check as passed plays a blur-rotate micro-spring pop with a stroke-drawn Semantic Green checkmark (`260 ms` `stroke-dashoffset`).

---

## App Icon

- Minimal Crest Shogi piece (`駒`) outlined in `#51a2ff` with a promoted chevron mark inside, centered on the shared dark rounded square (`#111111` fill, `#404040` border) so Koma and Terminal Control Center read together on the Windows taskbar.
- Source SVG lives at `koma/src-tauri/icons/source.svg` (generated into the `.ico` / `.png` bundle set via `npm run tauri -- icon src-tauri/icons/source.svg`) and is mirrored at `koma/public/favicon.svg`.
- The command line (`cli\Koma-CLI.exe`, and the `koma.exe` that starts it) has its own icon: the same piece with a `>_` prompt in place of the chevron, so the two programs can be told apart in Explorer and Task Manager. Source SVG lives at `koma/cli/icons/source.svg`, its Dev version (from Fuzen-Kit's `scripts/dev-icon.mjs`) in `koma/cli/icons/dev/`, and `koma/cli/build.rs` embeds the right one.
