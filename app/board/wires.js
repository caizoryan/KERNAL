// The Board's wires: every edge as a line between ports, drawn in one SVG layer under the nodes. A Wire runs from its
// source's output dot to its target's input dot; an Expression is a dashed line from each node it refers to; a Stub (a member
// feeding its own Container) is a short line off the member's output. Pure line-finding plus the SVG view; used by app/board.js.

import h from "solid-js/h";
import { el } from "../ui/el.js";
import { createMemo, createRenderEffect, For } from "solid-js";
import { expressionReferences, isExpressionSource, isStub } from "../../engine/index.js";
import { handlesEnabled, isMarksEdge, offersHandles } from "../../engine/handles.js";
import { edgeGeometry } from "./routes.js";
import { edgeShape } from "../edge-shape.js";

const STUB = 28;
const MUTE_AT = 0.85; // the mute dot sits this far along an edge
const rightMiddle = (box) => ({ x: box.x + box.width, y: box.y + 18 });

// The lines to draw: [{ key, id, kind: "wire" | "expression" | "stub", from, to, ends: [source node, target node], muted }], skipping
// edges with an end off the Board. `key` is stable for an edge across moves (an Expression has one line per node it names).
export function edgeLines(document, components, layout, index) {
	const lines = [];
	for (const [id, edge] of Object.entries(document.edges ?? {})) {
		const target = layout[edge.to?.node]?.inputs.find((port) => port.name === edge.to.input) ?? (layout[edge.to?.node] && { x: layout[edge.to.node].x, y: layout[edge.to.node].y + 18 });
		if (!target) continue;
		const muted = Boolean(edge.muted);
		if (isExpressionSource(edge.from)) {
			for (const node of new Set(expressionReferences(edge.from.expression).map((ref) => ref.node))) {
				if (layout[node]) lines.push({ key: `${id}:${node}`, id, kind: "expression", from: rightMiddle(layout[node]), to: target, ends: [node, edge.to.node], muted });
			}
			continue;
		}
		const box = layout[edge.from?.node];
		if (!box) continue;
		const from = box.outputs.find((port) => port.name === edge.from.output) ?? rightMiddle(box);
		const stub = isStub(document, components, edge, index);
		const source = components[document.nodes[edge.from.node]?.component];
		const marks = isMarksEdge(edge, source, components[document.nodes[edge.to.node]?.component]);
		const handles = offersHandles(source) ? handlesEnabled(edge, marks) : undefined;
		lines.push({ key: id, id, kind: stub ? "stub" : "wire", from, to: stub ? { x: from.x + STUB, y: from.y } : target, ends: [edge.from.node, edge.to.node], muted, marks, handles });
	}
	return lines;
}

// The old edge ends: an X where an edge leaves, an open arrow where it arrives (v1). The X sits just outside its node and the
// arrow's tip touches the input, so neither hides under a node.
const marker = (id, refX, d) => h("marker", { id, viewBox: "0 0 10 10", refX, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto" }, h("path.edge-marker", { d }));
export const EdgeMarkers = () => h("defs", marker("edge-x", 1, "M 2 2 L 8 8 M 8 2 L 2 8"), marker("edge-arrow", 9, "M 5 1 L 9 5 L 5 9"));

// A Stub is a plain short line; every other edge takes the chosen shape.
const geometryOf = (line) =>
	line.kind === "stub"
		? {
				d: `M ${line.from.x} ${line.from.y} L ${line.to.x} ${line.to.y}`,
				at: (t) => ({ x: line.from.x + (line.to.x - line.from.x) * t, y: line.from.y + (line.to.y - line.from.y) * t }),
			}
		: edgeGeometry(line.from, line.to, edgeShape(), line.id);

const EMPTY_LINE = { kind: "wire", id: "", from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, ends: [] };
const sameLine = (a, b) =>
	a === b ||
	(!!a &&
		!!b &&
		a.kind === b.kind &&
		a.id === b.id &&
		a.muted === b.muted &&
		a.marks === b.marks &&
		a.handles === b.handles &&
		a.from.x === b.from.x &&
		a.from.y === b.from.y &&
		a.to.x === b.to.x &&
		a.to.y === b.to.y &&
		a.ends[0] === b.ends[0] &&
		a.ends[1] === b.ends[1]);

// The SVG layer: `lines()` from edgeLines in the chosen edge shape; `selected(id)`, `related(line)` (touches a selected node),
// `dimmed(line)` and `hidden()` for the wire filters. An Expression's line shows only when related. Each edge is built once and
// follows its line by key, so a drag redraws changed paths, not elements. The dot on an edge mutes it ([data-mute-edge]).
export function WireLayer({ lines, selected, dimmed, related, hidden }) {
	const keys = createMemo(() => lines().map((line) => line.key), [], { equals: (a, b) => a.length === b.length && a.every((key, i) => key === b[i]) });
	const byKey = createMemo(() => new Map(lines().map((line) => [line.key, line])));
	return el(
		"svg.wires",
		{ classList: () => ({ hidden: hidden() }) },
		EdgeMarkers(),
		h(For, { each: keys }, (key) => {
			const line = createMemo(() => byKey().get(key) ?? EMPTY_LINE, undefined, { equals: sameLine });
			const path = el("path.edge-line", { "marker-start": "url(#edge-x)", "marker-end": () => (line().kind === "stub" ? null : "url(#edge-arrow)") });
			const hit = el("path.edge-hit", { "data-edge-id": () => line().id });
			const toggle = el("rect.edge-handles", {
				width: 9, height: 9, rx: 2, "data-handle-edge": () => line().id,
				"data-handles": () => String(line().handles), "data-marks": () => String(line().marks),
			}, h("title", () => line().handles ? "Mute Handles" : "Enable Handles"));
			const dot = el("circle.edge-mute", { r: 5, "data-mute-edge": () => line().id });
			createRenderEffect(() => {
				const cur = line();
				const geom = geometryOf(cur);
				path.setAttribute("d", geom.d);
				hit.setAttribute("d", geom.d);
				const at = geom.at(MUTE_AT);
				dot.setAttribute("cx", at.x);
				dot.setAttribute("cy", at.y);
				const square = geom.at(0.67);
				toggle.setAttribute("x", square.x - 4.5);
				toggle.setAttribute("y", square.y - 4.5);
			});
			return el(
				"g.edge",
				{ classList: () => ({ [line().kind]: true, selected: selected(line().id), related: related(line()), dim: dimmed(line()), muted: line().muted }) },
				path,
				hit,
				() => line().kind === "wire" ? dot : null,
				() => line().handles !== undefined ? toggle : null,
			);
		}),
	);
}
