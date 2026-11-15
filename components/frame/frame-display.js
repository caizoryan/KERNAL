// The Frame display: draws the Frame's marks through the renderer its node data names. It
// redraws on the Clock's next frame, and only when its marks, size or renderer change: a Frame
// fed by nothing time-based stays still while the Clock plays. One point is one CSS pixel at
// 100% zoom.
// Its buttons export the marks as SVG, or as PNG/JPEG at the Frame's DPI, and spotlight the Frame
// (View state: its picture shown behind the Board, pinned to the window; see the Board).
//
// The Board draws the spotlit Frame with this same Display as a `backdrop`: no buttons, and a click
// that hits no Handle is left to the Board (pan, deselect) instead of clearing the selection.

import h from "solid-js/h";
import { createEffect, createMemo, createRoot, onCleanup, untrack } from "solid-js";
import { clock } from "../../app/clock.js";
import { renderMarks, exportRaster, measureWith } from "../../app/renderers/canvas.js";
import { renderSVG } from "../../app/renderers/svg.js";
import { font } from "../../app/renderers/text-layout.js";
import { canvasSurface } from "./canvas-surface.js";
import { drag, groupMoveFields } from "../../core/handles.js";

const measure = measureWith(document.createElement("canvas").getContext("2d"));

const renderers = {
	canvas(surface, marks, size, { canvas }) {
		canvas.draw(surface, marks, size);
	},

	svg(surface, marks, { width, height }, { canvas }) {
		canvas.release();
		surface.innerHTML = renderSVG(marks, { width, height, measure });
		const svg = surface.firstChild;
		svg.style.width = `${width}px`;
		svg.style.height = `${height}px`;
	},
};

const NO_MARKS = [];

// The fonts the text marks name, nested groups included.
function fontsOf(marks, found = new Set()) {
	for (const mark of marks) {
		if (mark?.type === "text") found.add(font(mark));
		else if (mark?.type === "group") fontsOf(mark.marks ?? [], found);
	}
	return found;
}

export function FrameDisplay({ id, data, result, editor, backdrop = false }) {
	const surface = document.createElement("div");
	// Evaluation keeps a node's result object while the node is clean, so this memo changes only
	// when the marks do.
	const marks = createMemo(() => result()?.outputs?.marks ?? NO_MARKS);
	// The size drawn: what is wired into `width` and `height`, else the node's data. The result's
	// inputs already hold data for an unwired slot; a result without inputs (an error) falls back to it.
	const size = () => {
		const inputs = result()?.inputs;
		return { width: inputs?.width ?? data().width, height: inputs?.height ?? data().height };
	};
	// Moving or editing the node elsewhere leaves this unchanged, so it doesn't redraw.
	const look = createMemo(
		() => {
			const { width, height } = size();
			return { renderer: data().renderer, width, height };
		},
		undefined,
		{ equals: (a, b) => a.renderer === b.renderer && a.width === b.width && a.height === b.height },
	);
	// This Display's own canvas, kept while it lives (an image arriving redraws on the Clock's next frame).
	const canvas = canvasSurface({
		create: () => document.createElement("canvas"),
		render: renderMarks,
		schedule: (fn) => clock.next(fn),
		scale: () => devicePixelRatio,
	});
	// Draws what is current, so a queued or late call never paints older marks; none after disposal.
	let disposed = false;
	onCleanup(() => {
		disposed = true;
		canvas.dispose();
	});
	const draw = () => {
		if (disposed) return;
		const { renderer, width, height } = look();
		(renderers[renderer] ?? renderers.canvas)(surface, marks(), { width, height }, { canvas });
	};

	createEffect(() => {
		look();
		const shown = marks();
		clock.next(draw);
		// A canvas draws a web font that has not loaded yet in its fallback and never redraws, so
		// the fonts the marks need are asked for and the Frame drawn again once they have arrived.
		const missing = [...fontsOf(shown.flat(Infinity))].filter((face) => !document.fonts.check(face));
		if (missing.length) Promise.all(missing.map((face) => document.fonts.load(face).catch(() => {}))).then(() => clock.next(draw));
	});

	// ---- editing: a Frame with Handles wired in is editable. The overlay sits over the marks, in
	// the Frame's points; it is never part of what is drawn or exported.
	const overlay = document.createElement("div");
	overlay.className = "frame-handles";
	// ⌥-press anywhere on a mounted Handle (box, grip or dot) duplicates its node instead of dragging,
	// keeping its connections; ⌥⌘ duplicates it alone. Caught on the way down, before the Handle's own
	// listeners or the stage's select.
	overlay.addEventListener(
		"pointerdown",
		(event) => {
			if (!event.altKey || event.button !== 0 || !editor?.duplicateBelow) return;
			const node = event.target.closest?.("[data-handle-node]")?.dataset.handleNode;
			if (!node) return;
			event.preventDefault();
			event.stopPropagation();
			editor.duplicateBelow(node, { connections: !(event.metaKey || event.ctrlKey) });
		},
		{ capture: true },
	);
	const handles = createMemo(() => result()?.outputs?.handles ?? NO_MARKS);
	// Client pixels to the Frame's points. `scale` is client pixels per point: the Board's zoom
	// times the Frame's own (what the overlay's on-screen size against its size in points shows).
	const scale = () => overlay.getBoundingClientRect().width / size().width || 1;
	const boardZoom = () => editor.zoom();
	const frameZoom = () => scale() / boardZoom();
	const point = (clientX, clientY) => {
		const rect = overlay.getBoundingClientRect();
		return { x: (clientX - rect.left) / scale(), y: (clientY - rect.top) / scale() };
	};
	const client = (x, y) => {
		const rect = overlay.getBoundingClientRect();
		return { x: rect.left + x * scale(), y: rect.top + y * scale() };
	};
	// Clicking selects the topmost node whose Handle is hit (the last wired draws on top); ⇧ toggles;
	// empty space clears.
	const selectAt = (event) => {
		if (event.button !== 0 || !handles().length) return;
		const at = point(event.clientX, event.clientY);
		const hit = [...handles()].reverse().find(({ handle }) => handle.hit(at));
		if (backdrop && !hit) return;
		event.stopPropagation();
		editor.select(hit ? [hit.node] : [], { surface: "frame", shiftKey: event.shiftKey });
	};
	// A box's body drag moves the whole selection: every selected node whose Handle is wired into
	// this Frame and can `move`, by the same offset, previewed live and committed once.
	const moveSelection = (event, dragging) => {
		if (!editor?.editMany) return;
		const selected = editor.selection();
		const participants = untrack(() =>
			handles()
				.filter(({ node, handle }) => selected.includes(node) && handle.move)
				.map(({ node, handle }) => ({ node, handle, origin: { ...editor.results()[node]?.inputs }, wired: editor.results()[node]?.wired ?? [] })),
		);
		drag(event, { current: () => participants, point, edit: editor.editMany(), dragging }, (all, dx, dy, e) => groupMoveFields(all, dx, dy, { axisLock: e?.shiftKey }));
	};
	// Only selected nodes' Handles are mounted, each once while it stays selected.
	const mounted = createMemo(() => handles().map(({ node }) => node).filter((node) => editor?.selection().includes(node)).join("\n"));
	createEffect(() => {
		if (!editor) return;
		const nodes = mounted() ? mounted().split("\n") : [];
		const disposers = untrack(() =>
			nodes.map((node) =>
				createRoot((dispose) => {
					const { handle } = handles().find((entry) => entry.node === node);
					const root = handle.mount({
						data: () => editor.data(node),
						inputs: () => editor.results()[node]?.inputs ?? {},
						wired: () => editor.results()[node]?.wired ?? [],
						edit: editor.editFor(node),
						moveSelection: editor.editMany && moveSelection,
						point,
						client,
						scale,
						frameZoom,
						boardZoom,
						cleanup: onCleanup,
						track: (run) => createEffect(run),
					});
					root.dataset.handleNode = node;
					overlay.append(root);
					return dispose;
				}),
			),
		);
		onCleanup(() => {
			disposers.forEach((dispose) => dispose());
			overlay.replaceChildren();
		});
	});

	const exportAs = async (format) => {
		const { width, height } = size();
		const { dpi } = data();
		const blob =
			format === "svg"
				? new Blob([renderSVG(marks(), { width, height, measure })], { type: "image/svg+xml" })
				: await exportRaster(marks(), { width, height, dpi, type: `image/${format}` });
		download(blob, `frame.${format === "jpeg" ? "jpg" : format}`);
	};

	const spotlit = () => editor?.spotlight?.() === id;
	return h(
		"div.frame",
		h("div.frame-stage", { onPointerDown: editor && ((event) => selectAt(event)) }, surface, overlay),
		!backdrop &&
			h(
				"div.frame-exports",
				["svg", "png", "jpeg"].map((format) => h("button", { onClick: () => exportAs(format) }, format.toUpperCase())),
				editor?.toggleSpotlight &&
					id &&
					h(
						"button.frame-spotlight",
						{
							title: () => (spotlit() ? "Stop showing this Frame behind the Board (⇧F)" : "Show this Frame behind the Board (⇧F)"),
							classList: () => ({ active: spotlit() }),
							onClick: () => editor.toggleSpotlight(id),
						},
						"SPOTLIGHT",
					),
			),
	);
}

function download(blob, filename) {
	const url = URL.createObjectURL(blob);
	const link = Object.assign(document.createElement("a"), { href: url, download: filename });
	link.click();
	URL.revokeObjectURL(url);
}
