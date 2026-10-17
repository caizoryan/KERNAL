// The Board: shows a Document's nodes where the Document places them, and its edges between them.

import h from "solid-js/h";
import { For, Show, createSignal, onCleanup } from "solid-js";
import { withDefaults } from "/core/evaluate.js";
import { Controls } from "./controls.js";
import { FrameDisplay } from "./displays/frame.js";

const displays = { frame: FrameDisplay };

export function Board({ document, components, results, transact, preview }) {
	const [sizes, setSizes] = createSignal({});
	const observer = new ResizeObserver((entries) => {
		const next = { ...sizes() };
		for (const { target } of entries) next[target.dataset.id] = { width: target.offsetWidth, height: target.offsetHeight };
		setSizes(next);
	});

	const nodeIds = () => Object.keys(document().nodes);
	const edgeIds = () => Object.keys(document().edges);

	return h(
		"div.board",
		h("svg.edges", h(For, { each: edgeIds }, (id) => Edge({ edge: () => document().edges[id], document, sizes }))),
		h(For, { each: nodeIds }, (id) =>
			NodeView({ id, node: () => document().nodes[id], components, result: () => results()[id], transact, preview, observer }),
		),
	);
}

function Edge({ edge, document, sizes }) {
	// From the right side of the source node to the left side of the target, level with the title.
	const end = (side) => {
		const id = edge()?.[side].node;
		const node = document().nodes[id];
		if (!node) return { x: 0, y: 0 };
		return { x: node.x + (side === "from" ? (sizes()[id]?.width ?? 0) : 0), y: node.y + 14 };
	};
	return h("line", { x1: () => end("from").x, y1: () => end("from").y, x2: () => end("to").x, y2: () => end("to").y })();
}

function NodeView({ id, node, components, result, transact, preview, observer }) {
	const component = () => components[node()?.component];
	const data = () => withDefaults(component()?.schema ?? {}, node()?.data);

	// A drag shows live in this tab only and becomes one "move node" transaction on release.
	const startDrag = (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY, nodeX: node().x, nodeY: node().y };
		let moved = null;
		const move = (event) => {
			const x = start.nodeX + event.clientX - start.x;
			const y = start.nodeY + event.clientY - start.y;
			moved = [
				{ type: "set", path: ["nodes", id, "x"], value: x },
				{ type: "set", path: ["nodes", id, "y"], value: y },
			];
			preview(moved);
		};
		const end = () => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", end);
			if (moved) transact("move node", moved);
			else preview(null);
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", end);
	};

	const edit = (field, value) =>
		transact(`set ${field}`, [
			{ type: field in node().data ? "set" : "insert", path: ["nodes", id, "data", field], value },
		]);

	const element = h(
		"div.node",
		{
			"data-id": id,
			classList: () => ({ errored: Boolean(result()?.error) }),
			style: () => ({ left: `${node()?.x ?? 0}px`, top: `${node()?.y ?? 0}px` }),
		},
		h("div.node-title", { onPointerDown: startDrag }, () => node()?.component),
		h(Show, { when: () => result()?.error }, () => h("div.node-error", () => result().error)),
		h(Show, { when: component }, () => [
			Controls({ schema: component().schema, data, edit }),
			displays[component().display]?.({ data, result }),
		]),
	)();
	observer.observe(element);
	onCleanup(() => observer.unobserve(element));
	return element;
}
