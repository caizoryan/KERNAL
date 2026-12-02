# Visual parity check, ticket 05 (v2 vs v1)

Method: same graph in both (core/number -> core/rect.width, core/rect.marks -> core/frame.marks), `wrangler dev` on 4190 vs v1 on 4173, same viewport in both tabs (the Browser pane kept resetting the 1440x900 emulation to the pane width, but both tabs were always compared at the same size), computed styles read with `javascript_tool`, all 9 themes and all 4 edge shapes cycled in both.
Note on setup: a Document must hold `components` (`core/x` -> version id from `/api/bootstrap` `core`) or its nodes render "not loaded"; v1 needs the same (ids from `/api/component-versions`).

Estimate (first pass): ~70%. **Re-check after fixes: ~88%, see the Re-check section at the end.** First-pass text follows. Tokens, themes, node box CSS, selection outline, wire stroke and all four routing algorithms are essentially identical (they are ported verbatim). The misses are the editor chrome (toolbar, Inspector card, command bar, radial menu, Outline panel), node title content, and three layout bugs (node width, panel font-size, board inset) that touch every screenshot.

## 1. Board ground, node box, selection

| Surface | v1 | v2 | Match | Fix needed |
|---|---|---|---|---|
| Ground colour / dots | body `rgb(157,155,155)`, radial-gradient dots 1px, **20px** grid, `-19px -19px` offset, on `body` (full bleed) | same colour/dot colour, **24px** grid, no offset, on `.board` | close | `app/styles/editor.css` `.board`: `background-size: 20px 20px; background-position: -19px -19px` |
| Board extent | `.board` fills the viewport (0,0,W,H) | `.board` rect (16,54,...): 16px gap on left/top/bottom of the grey page, toolbar 38px above | no | `ui-resizable-panel` default padding (vendor/ui-sdk/web.css) leaks in: `.panels > ui-resizable-panel { padding: 0 }` in editor.css |
| Base font size outside nodes | 15px, line-height 1.4 (21px) everywhere | `ui-resizable` sets `font-size: var(--ui-font-size)` = 12.1875px on the whole panels subtree (board, node title, Inspector, Outline); line-height `normal` | no | `.panels, .panels > ui-resizable-panel { font-size: var(--font-size); }` and `body { line-height: 1.4 }` in app.css |
| Node box | bg `rgb(37,37,37)` (marks) / `rgb(43,42,40)` (other), 1px `rgba(255,255,255,.1)` border, radius 10, shadow `0 2px 8px rgba(0,0,0,.35)` | identical values | yes | none |
| Node width | content-sized, min 180 (rect 217, number 212) | fixed inline `width:180px` from `layout.js`; rect's `marks` out-port (62px + arrow) overflows the right edge and sits on top of the wire end marker | no | `app/board/layout.js` width estimate: measure ports (longest in+out label width + 2*pad), or `width:max-content; min-width:180px` on `.node`; rect needs 217 |
| Node height | auto (`min-height`) | fixed inline `height` (264 vs 306 for rect: v1 has swatch display under ports) | close | follows from missing node displays (later) |
| Title bar | 60px, bg `rgba(0,0,0,.22)`, radius `9 9 0 0`, padding `2px 10px` | same box values | yes | none |
| Title content | 32px icon tile (white bg, 4px padding, shadow, radius 5, real SVG icon) + two-line name column (`n1` bold-ish, `core/number` at 0.6 opacity) + fold button + pin button | 32px tile with uppercase letter, transparent bg, `--muted` colour; single line `component` (weight 600) left and `id` (muted) right; no fold/pin | no | editor.css `.node-icon`: white bg + padding 4px + `box-shadow: 0 1px 3px rgba(0,0,0,.4)` when an icon exists; restructure to `.node-name` column: id then `core/x` with `opacity:.6`; fold/pin are later |
| Port rows | height 24, padding `0 6px`, 15px font, arrow 10x10 `rgba(255,255,255,.12)`, connected arrow red/blue | identical (height 24, widths 141/129.2/62 match to the px) | yes | none |
| Port y offset | first port centre y 295 / 275 | 294 / 274 (1px higher) | close | `layout.js` `TITLE`/border offset +1 (node border) so wire endpoints match v1 |
| Font | Hermit from `font.otf` (face status "loaded"); family string identical | same family string, same file bytes, text metrics identical (port widths equal). Face reports `unloaded` until first `document.fonts.load()` but renders in Hermit | yes | none (optionally add `<link rel=preload as=font>` to avoid a swap flash) |
| Selection outline | `border-color red; outline 2px red; --shadow-selected` | identical CSS | yes | none |
| Marquee | v1 has no marquee at all in the code (no hits for marquee/rubber-band outside point editing) | `.marquee` red 1px border + `#d4688322` fill | n/a | v2-only; no parity target |
| Default component values | rect default stroke "black", fill null; frame 300x300 | rect default fill `#d46883`, stroke null; frame 400x300, extra `background` port | n/a (component data) | not a CSS issue; decide in ticket 07 |

## 2. Wires (all four shapes, with node geometry equalised: gaps 68 and 103, same dy)

| Surface | v1 | v2 | Match | Fix needed |
|---|---|---|---|---|
| Stroke | `.edge-line` `rgb(207,207,207)` 3px, miter/butt, hit 12px transparent | identical | yes | none |
| End markers | X (start) and open arrow (end) `.edge-marker` stroke `#222` 2px, same `d` | identical | yes | none |
| Curve | `M 232 295 C 272 295, 260 323, 300 323` | `M 232 294 C 272 294, 260 322, 300 322` | yes (1px y, see port offset) | as above |
| Orthogonal | paths with `Q` rounded corners | same structure and numbers (e.g. `L 251 .. Q 256 .. 261`) | yes | none |
| Lanes | own-lane routing with detour bump | same numbers (lane x 274/270, y 228 vs 229) | yes | none |
| Angled | 45-degree diagonals | same numbers | yes | none |
| Mute dot + handles on wire midpoint (`.edge-mute`, `.edge-mute-handles`) | present, shows on hover/selected | absent | no | add back in `app/board/wires.js`; ticket 05 lists no mute, treat as defect or move to ticket 06 |
| Selected wire | blue, mute dot | blue | close | follows mute |
| Edge-shape buttons | 20x20 | 18x18, `.edge-shape` in editor.css | close | width/height 20px |

## 3. Themes (computed values: body/board bg, grid dot, number node bg, rect node bg, title bg, ink, node border, wire stroke, marker, arrow)

| Theme | v1 | v2 | Match | Fix needed |
|---|---|---|---|---|
| black | `157,155,155 / 43,42,40 / 37,37,37` ... | identical | yes | none |
| blue | `srgb .4647 .5214 .7245`, rect `47,92,240` | identical | yes | none |
| green | `121,169,141`, rect `17,45,28` | identical | yes | none |
| mustard | `220,189,108`, ink `43,38,29` | identical | yes | none |
| sheet | `166,217,234`, rect `248,207,224`, title `rgba(224,66,142,.12)` | identical | yes | none |
| tile | white, wire `rgba(0,0,0,.35)` | identical | yes | none |
| tile-dark | black, wire white | identical | yes | none |
| carbon | `27,27,27`, wire `90,90,90` | identical | yes | none |
| chalk | `236,236,236`, wire `168,168,168` | identical | yes | none |
| Chrome in themes | floating panels use `--panel`, `--field` | toolbar/panels use same tokens; toolbar buttons keep `--red` pressed state | close | none beyond chrome layout below |
| Swatches | 20x20, in a row at top right | 16x16 (`.theme-swatch` in editor.css) | close | `width/height: 20px` |
| Token files | `app/tokens.css` | `app/styles/tokens.css` identical except v1's `--tie-pitch/--tie-width/--tie-padding` (not yet needed) | yes | none |

## 4. Inspector

| Surface | v1 | v2 | Match | Fix needed |
|---|---|---|---|---|
| Container | floating card, bg `rgb(42,42,42)`, radius 10, shadow, padding 16, 354px wide, anchored under the top-right toolbar, close "x" in the toggle | docked right `ui-resizable-panel`, flat `rgb(42,42,42)`, radius 0, no shadow, padding 8, 158px wide, horizontal scrollbar from overflowing controls | no | restyle `.inspector` (editor.css): radius `--radius-large`, `--shadow`, padding 16, `min-width` ~340; or float it over the Board |
| Header | name input (same field style: bg `56,56,56`, radius 5, 1px, inset shadow) + 32px icon + `core/rect` | `INSPECTOR` panel-title (13px upper), name input (same style), `core/rect` in muted 12px | close | drop the `INSPECTOR` title; show icon tile; input style already matches |
| Sections | collapsible "Transform" and "Style" groups (schema `group`), X/Y and W/H in 2-column grid | one flat "Fields" group, one field per row with label above | no | honour `group` and a 2-col grid for `transform` in `app/inspector/controls-view.js` (schema has no `group` yet in v2 core components, add it) |
| Number control | prefix letter glyph (X, Y) inside the input, up/down steppers, field 31px high | plain input + `=` button; label above | no | `.control.number` prefix glyph and steppers; scrub on label already exists (`cursor: ew-resize`) |
| Colour control | swatch + hex (`D468`) + opacity `100%` + `@ # =` buttons | full-width swatch bar + `=` | no | add hex + alpha inputs to colour Control |
| Wired field | in-row blue `@n1.value` chip + red x | red "width" label, "from @n1.value", "Disconnect" select overflowing the panel | no | compact chip row like v1 |
| Expression field | inline in the row, replaces the control, `@` chip styling | a tall textarea with a big white focus ring and `=` placeholder | close | `.expression-input` min-height 1 row; focus ring `--blue` not white |
| Field font | 15px | 12.19px (panel font-size bug above); `.field-label` 13px | no | fixed by the font-size fix + `.field-label {font-size: var(--font-size-small)}` |

## 5. Frame display, Outline/Tune, command bar, radial menu, toasts/dialogs, swatches

| Surface | v1 | v2 | Match | Fix needed |
|---|---|---|---|---|
| Frame paper | canvas flush to the node sides (301px wide node for a 300px page), 1px edge | `.node-body` is `left: 8px` so the white page is inset with 8px grey margin, node ~315px wide for 300 page | no | editor.css `.node-body { left: 0; right: 0 }` for Frame body (and size node = page + 2 border) |
| Frame footer | SVG / PNG / JPEG / SPOTLIGHT buttons under the page | none | later | export buttons: not in ticket 05 UI (RPC exists) |
| Rect rendering | pink rect with 1px black stroke | pink rect, no stroke (different component defaults) | n/a | ticket 07 |
| Top bar | none full-width: floating 3 icon buttons (back, +, camera) top left; theme/edge swatches + "Inspector" toggle top right | full-width 38px `.toolbar` strip (bg `rgb(42,42,42)`) with text buttons: Graph, Tune, Wires: all, Ports, Frames only, Bare frames, Focus: all, Spotlight, Outline, Inspector; swatches inside it | no | intended per ticket (toolbar) but visually the biggest delta: make the toolbar transparent and floating (`background:none; border:0`), pill buttons with `--panel` bg like v1 `.icon-button`; icons for back/+/camera later |
| Mode switch | bottom-centre 3 icon buttons: edit (pencil), view (dot), tune (list) | Graph / Tune text buttons in toolbar, no View mode | no | v1 `.mode-bar` styles; View mode is a later ticket |
| Tune mode | only Frames shown; floating "Outline" card (group by / sort by selects) + hint card | all nodes still shown; Outline is a docked left panel, flat list `f1 frame` (font 12px) | no | `app/outline.js`: hide non-frame nodes in Tune; float the card (radius 10, shadow); add group/sort selects |
| Panel resize handle | none (floating cards) | 4px `--line` bars between docked panels (black, high contrast on the grey ground) | no | drop docked layout, or `ui-resizable-handle { background: transparent; width: 8px }` |
| Command bar | wide dialog near top, placeholder "Add a component or run an action...", rows "Add | icon | core/x", footer hint | narrower dialog offset to the left, placeholder "type a command", rows = commands with an empty bordered kbd box on the right (shortcut boxes render empty), no "Add component" rows | no | centre `<ui-dialog>` (editor.css `ui-command` placement), fix `kbd` empty boxes (hide when no shortcut), placeholder text; Add rows need the component list (ticket 07) |
| Radial menu | translucent dark disc (`--panel` 88%), dashed dead zone, wedge groups with 28px icons + 11px labels (Selection, Modes, Marks, Structure, Values, Effects, More), opens on right-click over a node/edge, release to pick | separate 72px round buttons on a ring (`.slot`), text only, no disc, opens on right-click anywhere, uses click | no | `.slot` -> v1 `.radial-wedge/.radial-disc` styles; icons later |
| Toasts / dialogs | `.toast`/loading pill centred top ("opening the Document") | toast + dialog placement unstyled (noted in ticket comments); not triggered during this run | unverified | style `ui-toast` and `ui-alert-dialog` placement |
| Theme/edge swatches (top right) | 20x20, gap 4px, outlined when active | 16px / 18px, gap 4px, 2px ink outline when active | close | sizes to 20px |
| History / Activity panel, minimap, timeline play bar | present bottom-left/right | absent | later | ticket 13 / not in 05 |

## 6. Fonts, spacing, colours (computed)

| Property | v1 | v2 | Match |
|---|---|---|---|
| body font | `"ABC Marfa ...", Hermit, ui-monospace` 15px / 21px | same family, 15px / normal | close (line-height) |
| `.node` font-size | 15px | 12.1875px (inherits from ui-resizable) | no |
| `.node-title` | 15px/21px, 60px high | 12.19px/normal, 60px | close |
| `.port` | 15px, 24px high | 15px, 24px high | yes |
| `.node-component` | opacity .6, weight 400 | weight 600, opacity 1 | no (see title content) |
| `.node-id` | colour white, weight 400 | `rgba(255,255,255,.5)` | no |
| Inspector inputs | 15px, field 31px high | 12.19px, 30px high | close |
| Toolbar buttons | 22px high icon buttons (v1) / 20px swatches | `.tool` 21px high, 12px font | close |
| `--panel`, `--field`, `--field-line`, `--red`, `--blue` | tokens | same tokens | yes |

## Intentionally absent in v2 (later tickets, not counted as defects)

- Node displays (number `120`, rect colour swatch, frame footer), real component icons and Library icons (ticket 07).
- Fold button, pin button, resize handles on nodes, wire mute dot (the mute dot may belong to 05 but is not in its checklist).
- History panel, Branches/Named versions, timeline/clock bar, minimap (ticket 13, 06).
- View mode, Handles/handle layer (ticket 06), Spotlight dedicated view, remote cursors (noted in the 05b comment).
- Account / Documents page UI, share dialog, back/+/camera buttons (ticket 12).
- Inspector slider/select/switch/colour Controls exist but only number scrub and Expression editing were exercised.

## Top 10 fixes by visual impact

1. **Panel font-size**: `ui-resizable` forces 12.1875px on board, nodes, Inspector, Outline. Set `.panels, .panels > ui-resizable-panel { font-size: var(--font-size) }` and `body { line-height: 1.4 }` (editor.css/app.css). Touches every pixel of text.
2. **Board inset and docking**: `ui-resizable-panel` padding leaves a 16px grey margin and a 54px top offset; set `padding: 0` so `.board` is full-bleed.
3. **Node width**: `layout.js` hard-codes 180; rect's `marks` out-port and wire end overflow. Measure ports or use `width: max-content; min-width: 180px` (rect needs 217).
4. **Chrome layout**: replace the full-width text toolbar and docked panels with v1's floating cards: icon buttons top-left, swatches + Inspector toggle top-right, mode switch bottom-centre.
5. **Inspector**: floating card (radius 10, shadow, padding 16, ~354px), grouped Transform/Style sections, 2-column X/Y, prefix glyph + steppers, colour hex/alpha row, in-row wire chip.
6. **Frame paper flush**: `.node-body` left 8px -> 0 so the page fills the node width like v1.
7. **Node title**: icon tile styling (white bg, shadow) and two-line name column (`id`, then `core/x` at 0.6 opacity) instead of single line with bold component.
8. **Tune/Outline**: hide non-frame nodes in Tune; floating Outline card with group/sort selects instead of a docked flat list; drop the 4px black resize bars.
9. **Command bar**: centre the dialog, v1 placeholder, hide empty `kbd` boxes, (Add rows after ticket 07).
10. **Radial menu**: disc + wedge styling (`.radial-disc/.radial-wedge`), then the ring grouping; plus wire mute dot/handles, 1px port-y offset, and swatch/edge-button sizes (20px).

## Re-check (after the 05b agent applied the top-10 fixes)

Same graph (v1 gaps 68/103 equalised), v2 on a fresh state dir, v1 untouched. Both tabs at the same pane size; computed styles read in both.

| Surface | First pass | Re-check (v2 now) | Match now | Remaining fix |
|---|---|---|---|---|
| Base font / line-height | 12.19px, `normal` | node 15px, body line-height 21px | yes | none |
| Board extent / grid | inset 16px, 24px grid | grid on `.editor`, 20px, `-19px -19px`; board still at (1,1), 1px border | close | drop the 1px board border/offset |
| Node width | 180 fixed, rect overflowed | rect 217, title 215x60, port 141.2x24: equal to v1 | yes | number node still 180 vs v1 212 (min-width wins over port measure) |
| Node title | letter tile, one line | white icon tile (white bg, shadow, 4px padding), two-line `id` / `core/x` at opacity .6 | close | tile shows a letter, not the SVG icon (ticket 07); fold/pin buttons absent |
| Wires | 1px y off, no mute | paths identical to v1 digit for digit (`M 232 295 C 272 295, 260 323, 300 323`), mute dots present, swatches/edge buttons 20x20 | yes | none |
| Themes (9) | identical | still identical (bg, node, rect, title, ink, wire) | yes | none |
| Frame paper | inset 8px | canvas 300x300 flush inside 302px node | yes | export footer (later) |
| Chrome placement | full-width toolbar + docked panels | floating cards: Outline/Spotlight top-left, edge shapes + swatches + Inspector top-right, Graph/Tune/Wires/Ports pill bottom-centre | close | no back/+/camera buttons, no History/minimap (later); mode switch is text pills, v1 is 3 icons |
| Inspector | flat docked, flat list | floating card (radius 10, shadow, 338px), Transform/Style groups, name + tile, number steppers, hex + alpha colour row, in-row `@n1.value` chip | close | X/Y and W/H are one per row (v1 two columns); no `@ # =` buttons on colour; cornerRadius shows a slider (v1 plain input); Inspector is still a docked panel that squeezes the Board (357px wide) instead of overlaying it |
| Tune / Outline | docked list, nodes all shown | non-frame nodes hidden (`display:none`), floating Outline card with Group select | close | Sort-by select clipped, missing "Click a Frame..." hint card |
| Command bar | off-centre, empty kbd boxes, wrong placeholder | placeholder "Add a component or run an action...", kbd boxes gone, shortcut hint `⌘Z` shown | close | dialog not centred and has an empty dark area on its right; no footer hint; no Add rows (deferred) |
| Radial menu | 72px round buttons | translucent disc with wedge buttons (letter badges, labels), opens on `r` | close | right-click on empty Board did not open it in my run (v1 opens on node/edge right-click); disc much larger than v1; letters instead of icons (deferred); no ring grouping |
| Marquee / toasts | n/a / unverified | not re-exercised | n/a | style toast and alert-dialog placement |

New match estimate: **~88%.** Remaining gaps by visual impact: (1) Inspector docks and squashes the Board instead of floating over it; (2) Inspector two-column X/Y/W/H and slider vs plain input; (3) command-bar dialog centring and empty area; (4) radial size, letter icons, right-click trigger; (5) number node width 180 vs 212; (6) Outline Sort-by clipped and missing hint card; (7) 1px board border; (8) mode switch as text pills vs icons; (9) missing colour `@ # =` buttons; (10) real SVG icons (ticket 07).
