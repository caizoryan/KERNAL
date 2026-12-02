// The Board surface: the pannable, zoomable ground with one positioned box per node, and each Frame's picture inside its
// box. Interactions (pan, drag, marquee, wires) and the Inspector are ticket 05b's, mounted on these seams:
//   .board                       the surface; take pointer events here
//   .board-world                 pan/zoom applied (translate + scale, origin top left); Board coordinates live inside it
//   .node[data-node-id]          one per node, at its x, y; .node-body holds a Frame's picture
//   props.world / props.chrome   extra children drawn inside the world (wires, marquee, handles) / over the surface (panels, menus)
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, For, Show } from "solid-js";
import { FRAME, FrameDisplay, framePicture, samePicture } from "./frame.js";

const DEFAULT_WIDTH = 160;
const EMPTY = { width: 0, height: 0, background: "white", marks: [] };

// failures() -> { "owner/name": why } for components that did not load or run: shown on their nodes.
export function Board({ store, evaluation, failures = () => ({}), world, chrome }) {
	const nodes = () => store.document()?.nodes ?? {};
	return el(
		"div.board",
		h(
			"div.board-world",
			{ style: () => ({ transform: `translate(${store.view().pan.x}px, ${store.view().pan.y}px) scale(${store.view().zoom})` }) },
			h(For, { each: () => Object.keys(nodes()) }, (id) => NodeBox({ id, node: () => nodes()[id], evaluation, failures })),
			world,
		),
		chrome,
	);
}

function NodeBox({ id, node, evaluation, failures }) {
	const isFrame = createMemo(() => node()?.component === FRAME);
	const picture = createMemo(() => framePicture(evaluation(), id) ?? EMPTY, undefined, { equals: samePicture });
	const issue = () => evaluation()?.results[id]?.error ?? failures()[node()?.component] ?? (evaluation()?.results[id]?.missingComponent && `${evaluation().results[id].missingComponent} is not loaded`);
	return el(
		"div.node",
		{ "data-node-id": id, classList: () => ({ frame: isFrame(), broken: Boolean(issue()) }), style: () => ({ left: `${node()?.x ?? 0}px`, top: `${node()?.y ?? 0}px`, width: isFrame() ? `calc(${picture().width}px + var(--space) * 2)` : `${node()?.width ?? DEFAULT_WIDTH}px` }) },
		h("div.node-title", h("span.node-component", () => node()?.component.split("/")[1]), h("span.node-id", id)),
		h(Show, { when: isFrame }, () => el("div.node-body", FrameDisplay({ picture }))),
		h(Show, { when: issue }, () => el("div.node-issue", issue)),
	);
}
