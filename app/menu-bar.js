// The editor's menu bar, top left over the Board: the back arrow and account controls (app/sharing.js), then a View menu
// holding the panels, Spotlight, the Board filters (Wires and Focus as choices, the rest as toggles), the edge shape and
// the colour theme, each choice beside its icon. Toggles and choices run the same Commands as their shortcuts
// (app/commands.js). Used by app/editor.js.
import h from "solid-js/h";
import { createMemo, createSignal, Show } from "solid-js";
import { WIRE_FILTERS, FOCUS_FILTERS } from "../engine/index.js";
import { el } from "./ui/el.js";
import { Icon } from "./icons.js";
import { SHAPES } from "./board/routes.js";
import { EDGE_ICONS, chooseEdgeShape, edgeShape } from "./edge-shape.js";
import { THEMES, choose as chooseTheme, current as currentTheme } from "./theme.js";

const [theme, setTheme] = createSignal(currentTheme());
const pickTheme = (name) => (chooseTheme(name), setTheme(name));
const titleCase = (name) => name[0].toUpperCase() + name.slice(1).replace(/-(\w)/g, (_, c) => ` ${c}`);

const CHECK = "M5 12l5 5 9-11";
const glyph = (d, className = "menu-glyph") => h(`svg.${className}`, { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("path", { d }));
const edgeGlyph = (name) => h("svg.menu-edge", { viewBox: "0 0 20 20", "aria-hidden": "true" }, h("path", { d: EDGE_ICONS[name] }));
const swatch = (name) => h("span.menu-swatch", { style: { "--swatch": `var(--theme-${name})` } });
const indicator = () => h("ui-menu-item-indicator", { "keep-mounted": true }, glyph(CHECK, "menu-check"));

// A toggle: a checkbox item that runs `id` when chosen, its tick following `on`.
const toggle = (perform, id, label, on, extra = {}) =>
	h("ui-menu-checkbox-item", { value: id, checked: on, "close-on-select": false, "on:checkedchange": () => perform(id), ...extra }, indicator(), h("span.menu-label", label));

// One choice of several: radio items under a submenu whose trigger shows the current one.
const choices = (label, value, items, choose, icon = () => null) =>
	h(
		"ui-menu-sub",
		h("ui-menu-sub-trigger", h("span.menu-sub-icon", () => icon(value())), h("span.menu-label", label), h("span.menu-value", () => titleCase(value())), glyph("M9 6l6 6-6 6", "menu-chevron")),
		h(
			"ui-menu-sub-content",
			h(
				"ui-menu-radio-group",
				{ value, "on:valuechange": (e) => e.detail.value && e.detail.value !== value() && choose(e.detail.value) },
				...items.map((item) => h("ui-menu-radio-item", { value: item, "close-on-select": false }, indicator(), h("span.menu-sub-icon", icon(item)), h("span.menu-label", titleCase(item)))),
			),
		),
	);

export function MenuBar({ view, perform, chrome, canEdit, toggleHistory }) {
	const f = createMemo(() => view().filters);
	const spot = createMemo(() => view().spotlight !== null);
	const spotLocked = createMemo(() => view().spotlightLocked);
	const panels = createMemo(() => view().panels);
	const filterChoice = (key, cycleId, list) => (next) => {
		// Wires and Focus are cycled by their Commands: step round until the chosen one is current.
		for (let i = 0; i < list.length && f()[key] !== next; i++) perform(cycleId);
	};
	return el(
		"div.card.menu-bar",
		chrome,
		h(
			"ui-menubar",
			h(
				"ui-menu",
				h("ui-menu-trigger", h("button.tool.menu-trigger", { type: "button" }, "View")),
				h(
					"ui-menu-content.menu-content",
					h(
						"ui-menu-group",
						h("ui-menu-group-label", "Panels"),
						toggle(perform, "toggle-outline", "Outline", () => panels().outline),
						toggle(perform, "toggle-inspector", "Inspector", () => panels().inspector),
						h("ui-menu-checkbox-item", { value: "history", checked: () => panels().history, "close-on-select": false, "on:checkedchange": toggleHistory }, indicator(), h("span.menu-label", "History")),
					),
					h("ui-menu-separator"),
					toggle(perform, "spotlight", "Spotlight", spot),
					toggle(perform, "spotlight-lock", "Lock Spotlight", () => spot() && spotLocked(), { disabled: () => !spot() }),
					h("ui-menu-separator"),
					h(
						"ui-menu-group",
						h("ui-menu-group-label", "Board"),
						choices("Wires", () => f().wires, WIRE_FILTERS, filterChoice("wires", "wires", WIRE_FILTERS), () => glyph("M3 18C9 18 9 6 15 6h6")),
						choices("Focus", () => f().focus, FOCUS_FILTERS, filterChoice("focus", "focus", FOCUS_FILTERS), () => glyph("M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 10a2 2 0 1 0 .01 0")),
						toggle(perform, "ports", "Ports", () => f().ports),
						toggle(perform, "frames-only", "Frames only", () => f().framesOnly),
						toggle(perform, "bare-frames", "Bare frames", () => f().bareFrames),
					),
					h("ui-menu-separator"),
					h(
						"ui-menu-group",
						h("ui-menu-group-label", "Look"),
						choices("Edges", edgeShape, SHAPES, chooseEdgeShape, edgeGlyph),
						choices("Theme", theme, THEMES, pickTheme, swatch),
					),
					h("ui-menu-separator"),
					h("ui-menu-item", { value: "reset-view", "on:click": () => perform("reset-view") }, h("span.menu-sub-icon"), h("span.menu-label", "Reset view")),
				),
			),
		),
		// Spotlight's lock stays one click away while a Frame is spotlit.
		h(Show, { when: spot }, () =>
			el("button.tool.spotlight-lock", { type: "button", "aria-pressed": () => !spotLocked(), "aria-label": () => (spotLocked() ? "Spotlight locked" : "Spotlight unlocked"), title: () => (spotLocked() ? "Spotlight locked: clicks pass through. Click to unlock Handles." : "Spotlight unlocked: Handles work. Click to lock."), "on:click": () => perform("spotlight-lock") }, () => Icon(spotLocked() ? "locked" : "unlocked", 13)),
		),
		h("span.view-only", () => (canEdit() ? "" : "view only")),
	);
}
