// A component Display can draw or edit its node using Viewer-owned resources.

import { createMemo, createRenderEffect, onCleanup } from "solid-js";
import { isExpressionSource } from "../engine/expression.js";
import { handleOperations, routeHandleEdits } from "../engine/handles.js";
import { clock } from "./clock.js";
import { handleEdit } from "./handle-edit.js";
import { renderMarks } from "./renderers/canvas.js";
import { useDrag } from "./ui/use-drag.js";
import { el } from "./ui/el.js";

const EMPTY = Object.freeze({});
const NO_FIELDS = Object.freeze([]);
const equalFields = (left, right) => left === right || Object.keys(left).length === Object.keys(right).length &&
	Object.keys(left).every((key) => left[key] === right[key]);

export function NodeDisplay({ id, display, store, evaluation, style }) {
	const result = () => evaluation()?.results[id];
	const data = createMemo(() => result()?.data ?? EMPTY);
	const inputs = createMemo(() => ({ ...data(), ...result()?.inputs }), EMPTY, { equals: equalFields });
	const outputs = createMemo(() => result()?.outputs ?? EMPTY);
	const wired = createMemo(() => result()?.wired ?? NO_FIELDS, NO_FIELDS, {
		equals: (a, b) => a.length === b.length && a.every((name, i) => name === b[i]),
	});
	const outgoing = () => Object.entries(store.document()?.edges ?? {}).filter(([, edge]) => !isExpressionSource(edge.from) && edge.from?.node === id);
	const editFields = handleEdit(store, evaluation, "edit display");
	const edit = (fields, name = "edit display", extra = []) => {
		if (!extra.length) return handleEdit(store, evaluation, name)({ [id]: fields }, { commit: true });
		if (!store.canEdit()) return;
		const document = store.base();
		if (!document) return;
		const routed = routeHandleEdits(evaluation(), document, { [id]: fields }, { playing: clock.playing() });
		const ops = handleOperations(document, routed, (node) => evaluation()?.results[node]?.component?.schema);
		if (ops.length || extra.length) store.transact(name, [...ops, ...extra]);
	};
	let stopDrag;
	onCleanup(() => {
		stopDrag?.();
		editFields({}, { cancel: true });
	});
	const root = el("div.node-body.node-display", { style, "on:pointerdown": (event) => event.stopPropagation() });
	try {
		const inner = display({
			data, inputs, outputs, result, wired, outgoing, clock,
			track: createRenderEffect,
			cleanup: onCleanup,
			paintMarks: renderMarks,
			drag(event, options) {
				if (!store.canEdit() || stopDrag) return;
				stopDrag = useDrag(root, event, {
					...options,
					onEnd(sample, end) {
						stopDrag = undefined;
						options.onEnd?.(sample, end);
					},
				});
			},
			edit,
			preview: (fields) => editFields({ [id]: fields }),
			commit: (fields) => editFields({ [id]: fields }, { commit: true }),
			cancel: () => editFields({}, { cancel: true }),
		});
		if (inner) root.append(typeof inner === "function" ? inner() : inner);
	} catch (error) {
		root.textContent = error.message;
	}
	return root;
}
