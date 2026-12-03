// A component Display can draw or edit its node using Viewer-owned resources.

import { createMemo, createRenderEffect, onCleanup } from "solid-js";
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
	const editFields = handleEdit(store, evaluation, "edit display");
	let stopDrag;
	onCleanup(() => {
		stopDrag?.();
		editFields({}, { cancel: true });
	});
	const root = el("div.node-body.node-display", { style, "on:pointerdown": (event) => event.stopPropagation() });
	try {
		const inner = display({
			data, inputs, outputs, result, wired, clock,
			track: createRenderEffect,
			cleanup: onCleanup,
			paintMarks: renderMarks,
			drag(event, options) {
				if (!store.canEdit() || stopDrag) return;
				stopDrag = useDrag(event.currentTarget, event, {
					...options,
					onEnd(sample, end) {
						stopDrag = undefined;
						options.onEnd?.(sample, end);
					},
				});
			},
			edit: (fields, name = "edit display") => handleEdit(store, evaluation, name)({ [id]: fields }, { commit: true }),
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
