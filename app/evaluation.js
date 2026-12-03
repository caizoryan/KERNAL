// The evaluation loop: compiles the shown Document with the loaded components (engine/graph.js) and evaluates it
// (engine/evaluate.js) whenever either changes. The compiled graph is reused until topology changes, `prev` gives
// early cut-off, and the Clock's time is read only when a node declares `time`, so data edits never wake the Clock
// and an idle Document does no per-frame work. Used by app/main.js; the Board and Frames read `evaluation()`.

import { createMemo, createSignal, onCleanup } from "solid-js";
import { renderMarks } from "./renderers/canvas.js";
import { createResources } from "./resources.js";
import { recompile, evaluateGraph } from "../engine/index.js";

// document(), components() -> accessors. Returns an accessor of { compiled, outputs, handles, results, ... } or null before the Document arrives.
// A Document that cannot be compiled or evaluated keeps the last good evaluation and is reported to `onError`.
export function createEvaluation({ document, components, clock, onError = () => {} }) {
	let compiled = null;
	let compiledFor = null; // the Document `compiled` was made for
	let prev;
	const [generation, setGeneration] = createSignal(0);
	const resources = createResources({ paintMarks: renderMarks, onInvalidate: () => setGeneration((value) => value + 1) });
	onCleanup(() => resources.finish({}));
	return createMemo(() => {
		generation();
		const shown = document();
		const held = components();
		if (!shown) {
			resources.finish({});
			return null;
		}
		try {
			const next = recompile(compiled, compiledFor, shown, held);
			const time = next.timedNodes.length ? clock.time() : 0;
			prev = { compiled: next, ...evaluateGraph(next, { document: shown, components: held, time, prev, resources }) };
			resources.finish(prev.resourceResults);
			compiled = next;
			compiledFor = shown;
		} catch (error) {
			onError(`could not evaluate the Document: ${error.message}`);
			return prev ?? null;
		}
		return prev;
	});
}
