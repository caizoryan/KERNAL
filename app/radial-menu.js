// The Radial Menu's picture: every open Ring (the top one full, its parents faded) around its centre, with the top Ring's
// highlighted wedge marked. Drawing only; app/editor.js drives it through app/radial-geometry.js.
import h from "solid-js/h";
import { For, Show } from "solid-js";
import { DEAD_ZONE, RING_RADIUS, wedgeCentre } from "./radial-geometry.js";
import { el } from "./ui/el.js";

const LABEL_RADIUS = (DEAD_ZONE + RING_RADIUS) / 2;

export function RadialMenu({ menu, wedgeIcon }) {
	return el(Show, { when: menu }, () =>
		el(
			"div.radial-menu",
			{ style: () => ({ left: `${menu()?.at.x ?? 0}px`, top: `${menu()?.at.y ?? 0}px` }) },
			h(For, { each: () => menu()?.levels ?? [] }, (level, depth) => {
				const at = () => menu()?.levels[depth()] ?? level;
				const count = () => at().ring.wedges.length || 1;
				return el(
					"div.radial-level",
					{
						classList: () => ({ parent: depth() < (menu()?.levels.length ?? 1) - 1 }),
						style: () => ({ left: `${at().centre.x}px`, top: `${at().centre.y}px` }),
					},
					h("div.radial-disc", { style: { width: `${2 * RING_RADIUS}px`, height: `${2 * RING_RADIUS}px` } }),
					h("div.radial-dead", { style: { width: `${2 * DEAD_ZONE}px`, height: `${2 * DEAD_ZONE}px` } }),
					h(For, { each: () => at().ring.wedges }, (wedge, index) => {
						const centre = () => wedgeCentre(index(), count(), LABEL_RADIUS);
						return el(
							"div.radial-wedge",
							{
								classList: () => ({
									active: at().wedge === index(),
									dimmed: wedge.dimmed,
									ring: wedge.kind === "ring" || wedge.kind === "selection",
								}),
								style: () => ({ left: `${centre().x}px`, top: `${centre().y}px` }),
							},
							wedgeIcon(wedge),
							h("span.radial-label", wedge.label),
						);
					}),
				);
			}),
		),
	);
}
