// The small line icons the Radial Menu and command bar show beside a Command or group: one 24-unit SVG path each, drawn in
// the current ink colour. Used by app/editor.js. (Component icons are the Library's, ticket 07.)
import h from "solid-js/h";

const PATHS = {
	undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
	delete: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
	duplicate: "M8 8h11v11H8zM5 16V5h11",
	"select-all": "M4 4h16v16H4zM8 8h8v8H8z",
	"pull-out": "M4 4h10v10H4zM14 14l6 6M20 14v6h-6",
	"mode-graph": "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
	"mode-tune": "M4 6h16M4 12h16M4 18h16",
	spotlight: "M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 .01 0",
	wires: "M3 18C9 18 9 6 15 6h6",
	ports: "M4 12h5M15 12h5M12 9a3 3 0 1 0 .01 0",
	"frames-only": "M5 5h14v14H5z",
	"bare-frames": "M5 5h14v14H5zM9 9h6v6H9z",
	focus: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 10a2 2 0 1 0 .01 0",
	"toggle-inspector": "M4 5h16v14H4zM14 5v14",
	"toggle-outline": "M4 5h16v14H4zM9 5v14",
	"reset-view": "M4 12a8 8 0 1 0 3-6.2M4 4v5h5",
	camera: "M3 7h5l2-3h4l2 3h5v13H3zM12 9a4 4 0 1 0 .01 0",
	add: "M12 5v14M5 12h14",
	Edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
	Modes: "M4 6h16M4 12h16M4 18h16",
	View: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 .01 0",
	Panels: "M4 5h16v14H4zM14 5v14",
	Add: "M12 5v14M5 12h14",
};

// The icon for a Command id (an "add:<component>" command takes the plus) or a group name; a plain disc if there is none.
export const Icon = (name, size = 28) => h("svg.icon", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, h("path", { d: PATHS[name] ?? PATHS[name?.startsWith("add:") ? "add" : ""] ?? "M12 8a4 4 0 1 0 .01 0" }));
