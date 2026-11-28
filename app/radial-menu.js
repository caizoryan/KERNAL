// The Radial menu's picture: every open Ring (the top one full, its parents faded) around its centre, the top
// Ring's highlighted wedge marked. Drawing only; the Board feeds it pointer moves through core/radial-gesture.js and runs the pick.
// `menu` is an accessor: null when closed, else { at: { x, y } in Board screen pixels,
// levels: [{ centre: { x, y } relative to `at`, ring, wedge: highlighted index | null }] first Ring to top }.

import h from "solid-js/h";
import { For, Show } from "solid-js";
import { DEAD_ZONE, RING_RADIUS, wedgeCentre } from "/core/radial-gesture.js";

const LABEL_RADIUS = (DEAD_ZONE + RING_RADIUS) / 2;

export function RadialMenu({ menu }) {
	return h(Show, { when: menu }, () =>
		h(
			"div.radial-menu",
			// Every accessor reads menu() with ?. : it turns null on release a moment before Show tears this down.
			{ style: () => ({ left: `${menu()?.at.x ?? 0}px`, top: `${menu()?.at.y ?? 0}px` }) },
			h(For, { each: () => menu()?.levels ?? [] }, (level, depth) => {
				const at = () => menu()?.levels[depth()] ?? level;
				const count = () => at().ring.wedges.length || 1;
				return h(
					"div.radial-level",
					{
						classList: () => ({ parent: depth() < (menu()?.levels.length ?? 1) - 1 }),
						style: () => ({ left: `${at().centre.x}px`, top: `${at().centre.y}px` }),
					},
					h("div.radial-disc", { style: { width: `${2 * RING_RADIUS}px`, height: `${2 * RING_RADIUS}px` } }),
					h("div.radial-dead", { style: { width: `${2 * DEAD_ZONE}px`, height: `${2 * DEAD_ZONE}px` } }),
					h(For, { each: () => at().ring.wedges }, (wedge, index) => {
						const centre = () => wedgeCentre(index(), count(), LABEL_RADIUS);
						return h(
							"div.radial-wedge",
							{
								classList: () => ({ active: at().wedge === index(), dimmed: wedge.dimmed, ring: wedge.kind === "ring" }),
								style: () => ({ left: `${centre().x}px`, top: `${centre().y}px` }),
							},
							wedge.icon?.(),
							h("span.radial-label", wedge.label)
						);
					})
				);
			})
		)
	);
}
