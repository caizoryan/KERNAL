// Direct manipulation of Handles over a Frame's paper. Handle edits use the Board drag lifecycle.
import { createMemo, createEffect, createRenderEffect, For, onCleanup } from "solid-js";
import h from "solid-js/h";
import { applyMatrix, IDENTITY, invert, matrixScale } from "../sdk/geometry.js";
import { groupMoveFields } from "../sdk/handle-movement.js";
import { orderEdges } from "../engine/edge-order.js";
import { incomingOf } from "../engine/graph.js";
import { pickView } from "../engine/view-state.js";
import { duplicateNodes } from "../engine/edits.js";
import { clock } from "./clock.js";
import { el } from "./ui/el.js";
import { useDrag } from "./ui/use-drag.js";
import { blockedInputs, handleEdit } from "./handle-edit.js";
import { enterAt, enteredGroups, framePlacements, innerMatrix, moveParticipants, pickAt, placementInputs } from "./frame-placements.js";

const boxStyle = ({ left, top, right, bottom }) => ({ left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
const transform = (matrix) => `matrix(${matrix.join(",")})`;
const DUPLICATE_GAP = 30; // between a node and the copy ⌥ on its Handle makes, on the Board
const equalKeys = (a, b) => a.length === b.length && a.every((key, i) => key === b[i]);

export function FrameStage({ canvas, picture, store, evaluation, id, scale: stageScale }) {
	const placements = createMemo(() => framePlacements(evaluation()?.results[id]));
	const selection = createMemo(() => store.view().selection.nodes);
	const mounted = createMemo(() => placements().filter(({ node, handle, matrix }) => handle.mount && invert(matrix) && selection().includes(node)).map(({ key }) => key), [], { equals: equalKeys });
	const scale = stageScale ?? createMemo(() => store.view().zoom);
	const pick = (node, options) => store.updateView((view) => pickView(view, { nodes: [node], edges: [] }, options));
	const editMany = handleEdit(store, evaluation, "move selection");
	let stage;
	let stopDrag;
	const framePoint = (clientX, clientY) => {
		const rect = stage.getBoundingClientRect();
		return { x: (clientX - rect.left) * picture().width / rect.width, y: (clientY - rect.top) * picture().height / rect.height };
	};
	const frameClient = ({ x, y }) => {
		const rect = stage.getBoundingClientRect();
		return { x: rect.left + x * rect.width / picture().width, y: rect.top + y * rect.height / picture().height };
	};

	function startDrag(event, point, fields, edit) {
		if (event.button !== 0 || event.target.closest(".board.panning") || !store.canEdit()) return;
		event.stopPropagation();
		event.preventDefault();
		const start = point(event.clientX, event.clientY);
		const proposed = ({ x, y, event: now }) => {
			const at = point(x, y);
			return fields(at.x - start.x, at.y - start.y, now);
		};
		stopDrag = useDrag(stage, event, {
			onMove: (sample) => edit(proposed(sample)),
			onEnd: (sample, { canceled, moved }) => {
				stopDrag = undefined;
				if (canceled) edit({}, { cancel: true });
				else if (moved) edit(proposed(sample), { commit: true });
			},
		});
	}

	function moveSelection(event, preferred) {
		const options = { playing: clock.playing() };
		const all = placements();
		const order = preferred ? [preferred, ...all.filter((p) => p !== preferred)] : all;
		const participants = moveParticipants(order, selection(), evaluation(), store.document(), options);
		if (participants.length) startDrag(event, framePoint, (dx, dy, now) => groupMoveFields(participants, dx, dy, now.shiftKey), editMany);
	}

	function press(event) {
		if (event.button !== 0 || event.target.closest(".board.panning")) return;
		const at = framePoint(event.clientX, event.clientY);
		const picked = pickAt(placements(), selection(), at);
		if (!picked) return;
		event.stopPropagation();
		if (event.shiftKey) {
			pick(picked.node, { toggle: true });
			return;
		}
		if (!selection().includes(picked.node)) pick(picked.node);
		if (picked.handle.move) moveSelection(event, picked);
	}

	function enter(event) {
		const picked = enterAt(placements(), selection(), framePoint(event.clientX, event.clientY));
		if (!picked) return;
		event.stopPropagation();
		pick(picked.node);
	}

	function mountHandle(key) {
		const placed = () => placements().find((placement) => placement.key === key);
		const { node, handle } = placed();
		const matrix = () => placed()?.matrix ?? IDENTITY;
		const point = (x, y) => {
			const at = framePoint(x, y);
			const inverse = invert(matrix());
			return inverse ? applyMatrix(inverse, at) : at;
		};
		const editOne = handleEdit(store, evaluation, "edit handle");
		const inputs = () => placed() ? placementInputs(placed(), evaluation()) : {};
		const edit = (fields, options) => editOne({ [node]: fields }, options);
		const layer = el("div.handle-layer", {
			"data-handle-node": node,
			style: () => ({ transform: transform(matrix()), "--handle-scale": matrixScale(matrix()) * scale() }),
		});
		try {
			const control = handle.mount({
				inputs, point, edit,
				data: () => (placed()?.results ?? evaluation()?.results)?.[node]?.data ?? {},
				canEdit: store.canEdit,
				commit: (fields, name) => name ? handleEdit(store, evaluation, name)({ [node]: fields }, { commit: true }) : edit(fields, { commit: true }),
				wired: () => blockedInputs(store, evaluation, node),
				connected: () => evaluation()?.results[node]?.wired ?? [],
				client: (x, y) => frameClient(applyMatrix(matrix(), { x, y })),
				scale: () => matrixScale(matrix()) * scale(),
				frameZoom: () => matrixScale(matrix()),
				boardZoom: scale,
				track: createRenderEffect,
				cleanup: onCleanup,
				drag: (event, fields) => {
					const origin = inputs();
					startDrag(event, point, (dx, dy, now) => fields(origin, dx, dy, now), edit);
				},
				reorder: (event, input, from, target) => {
					const evaluated = evaluation();
					const origin = store.base();
					if (!origin) return;
					const result = evaluated.results[node];
					const broken = new Set(result?.broken.map((item) => item.edge));
					const ids = incomingOf(evaluated.compiled, node).filter(({ id, edge }) => edge.to.input === input && !broken.has(id)).map(({ id }) => id);
					if (ids.length !== inputs()[input]?.length || from >= ids.length) return;
					startDrag(event, point, (dx, dy) => {
						const to = target(dx, dy);
						if (to === from) return [];
						const ordered = ids.slice();
						ordered.splice(to, 0, ...ordered.splice(from, 1));
						return orderEdges(store.base() ?? origin, ordered);
					}, (ops, options) => {
						if (options?.commit && ops.length) store.transact("reorder wires", ops);
						else store.preview(options?.commit || options?.cancel || !ops.length ? null : ops);
					});
				},
				moveSelection: handle.move && ((event) => {
					if (event.shiftKey && !event.target.closest(".handle-grip, .handle-dot")) {
						event.stopPropagation();
						pick(node, { toggle: true });
					} else moveSelection(event, placed());
				}),
			});
			if (control) layer.append(control);
		} catch (error) {
			console.error("Could not mount a Frame Handle", error);
		}
		onCleanup(() => edit({}, { cancel: true }));
		return layer;
	}

	const outlines = el("div.frame-outlines");
	createEffect(() => {
		const groups = enteredGroups(placements(), selection());
		outlines.replaceChildren(...groups.flatMap((placement) => {
			const bounds = placement.handle.bounds;
			return bounds ? [el("div.handle-layer", { style: { transform: transform(innerMatrix(placement)), "--handle-scale": matrixScale(innerMatrix(placement)) * scale() } }, h("div.handle-outline", { style: boxStyle(bounds) }))] : [];
		}));
	});
	onCleanup(() => {
		stopDrag?.();
		editMany({}, { cancel: true });
	});
	// ⌥-press on a Handle (box, grip or dot) duplicates its node instead of dragging it, as v1: the copy keeps its wires (⌥⌘:
	// none), goes just under the original on the Board, and is selected. Caught on the way down, before the Handle's own
	// listeners; a text being edited and a point editor keep ⌥ for themselves.
	const duplicate = (event) => {
		if (!event.altKey || event.button !== 0 || !store.canEdit()) return;
		if (event.target.closest?.(".editing, .point-editor")) return;
		const node = event.target.closest?.("[data-handle-node]")?.dataset.handleNode;
		if (!node || !store.document().nodes[node]) return;
		event.preventDefault();
		event.stopPropagation();
		const height = stage.ownerDocument.querySelector(`.node[data-node-id="${CSS.escape(node)}"]`)?.offsetHeight ?? 0;
		const { transaction, ids } = duplicateNodes(store.document(), [node], { dx: 0, dy: height + DUPLICATE_GAP, connections: !(event.metaKey || event.ctrlKey) });
		store.transact(transaction.name, transaction.operations);
		store.updateView((view) => pickView(view, { nodes: ids, edges: [] }));
	};
	return el("div.frame-stage", { ref: (node) => (stage = node), "on:pointerdown": press, "on:dblclick": enter }, canvas, outlines, h("div.frame-handles", { "on:pointerdown": { handleEvent: duplicate, capture: true } }, h(For, { each: mounted }, mountHandle)));
}
