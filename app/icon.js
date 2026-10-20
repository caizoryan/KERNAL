// A component's icon: its SVG (pixel art on a 16 × 16 grid, 64 × 64 at full size) drawn in its own colours, scaled to any size. `component.iconUrl` is set by the
// loader from the component's `icon` export (inline <svg> markup, or an .svg path relative to the
// component's file). A component without one shows the first letter of its id.

import h from "solid-js/h";

export const Icon = (component, size = 32) =>
	component?.iconUrl
		? h("span.icon", { style: { "--icon": `url("${component.iconUrl}")`, "--icon-size": `${size}px` } })
		: h("span.icon.icon-letter", { style: { "--icon-size": `${size}px` } }, component?.id?.[0] ?? "?");
