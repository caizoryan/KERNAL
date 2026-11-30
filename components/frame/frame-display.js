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
import { applyMatrix, drag, enterAt, enteredKeys, framePlacements, groupMoveFields, innerMatrix, invert, matrixScale, pickAt, placementInputs } from "../../core/handles.js";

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

	// ---- editing: a Frame showing marks that carry Handles is editable. The overlay sits over the marks, in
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
			// A text node being edited keeps its presses for the editor.
			if (event.target.closest?.("[data-editing]")) return;
			// ⌥ in a point editor (path / svg) breaks a mirror or pulls a control out: it is the editor's.
			if (event.target.closest?.(".point-editor")) return;
			const node = event.target.closest?.("[data-handle-node]")?.dataset.handleNode;
			if (!node) return;
			event.preventDefault();
			event.stopPropagation();
			editor.duplicateBelow(node, { connections: !(event.metaKey || event.ctrlKey) });
		},
		{ capture: true },
	);
	// The Handles travelling with its marks, placed (ADR 0027, 0028); none while its Handles are off.
	const handles = createMemo(() => framePlacements(result()));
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
	// Clicking selects the topmost node whose Handle is hit (the last wired draws on top): inside the
	// groups the selection has entered first, then at the top (ADR 0027). ⇧ toggles; empty space clears.
	const selectAt = (event) => {
		if (event.button !== 0 || !handles().length) return;
		const hit = pickAt(handles(), editor.selection(), point(event.clientX, event.clientY));
		if (backdrop && !hit) return;
		event.stopPropagation();
		editor.select(hit ? [hit.node] : [], { surface: "frame", shiftKey: event.shiftKey });
	};
	// Double-clicking a selected group enters it: the child under the pointer is selected.
	const enter = (event) => {
		if (!handles().length) return;
		const hit = enterAt(handles(), editor.selection(), point(event.clientX, event.clientY));
		if (!hit) return;
		event.stopPropagation();
		editor.select([hit.node], { surface: "frame" });
	};
	// A box's body drag moves the whole selection: every selected node whose Handle is wired into
	// this Frame and can `move`, by the same offset (carried into each nested Handle's own points),
	// previewed live and committed once. A node placed twice moves once.
	const moveSelection = (event, dragging) => {
		if (!editor?.editMany) return;
		const selected = editor.selection();
		const participants = untrack(() => {
			const seen = new Set();
			return handles()
				.filter(({ node, handle }) => selected.includes(node) && handle.move && !seen.has(node) && seen.add(node))
				.map((placement) => ({ node: placement.node, handle: placement.handle, matrix: placement.matrix, origin: { ...placementInputs(placement, editor.results()) }, wired: editor.blockedInputs?.(placement.node) ?? editor.results()[placement.node]?.wired ?? [] }));
		});
		drag(event, { current: () => participants, point, edit: editor.editMany(), dragging }, (all, dx, dy, e) => groupMoveFields(all, dx, dy, { axisLock: e?.shiftKey }));
	};
	// Only selected nodes' Handles are mounted, once per placement while it stays selected. Each sits
	// in a layer carrying its placement's matrix, so a nested Handle is drawn, hit and dragged in its
	// own points; `--handle-scale` keeps grips and dots their usual size (ADR 0027).
	const mounted = createMemo(() => handles().filter(({ node }) => editor?.selection().includes(node)).map(({ key }) => key).join("\n"));
	const placed = (key) => handles().find((entry) => entry.key === key);
	const layerOf = (matrix) => {
		const layer = document.createElement("div");
		layer.className = "handle-layer";
		const place = (m) => {
			layer.style.transform = `matrix(${m.join(",")})`;
			layer.style.setProperty("--handle-scale", matrixScale(m));
		};
		place(matrix);
		return { layer, place };
	};
	createEffect(() => {
		if (!editor) return;
		const keys = mounted() ? mounted().split("\n") : [];
		const layers = [];
		const disposers = untrack(() =>
			keys.map((key) =>
				createRoot((dispose) => {
					const { node, handle } = placed(key);
					let last = placed(key).matrix;
					const matrix = () => (last = placed(key)?.matrix ?? last);
					const { layer, place } = layerOf(last);
					createEffect(() => place(matrix()));
					const local = (at) => applyMatrix(invert(matrix()) ?? [1, 0, 0, 1, 0, 0], at);
					const nestedScale = () => scale() * matrixScale(matrix());
					const root = handle.mount({
						data: () => editor.data(node),
						// A Handle that left a function call reads its inputs as that call evaluated them (ADR 0034).
						inputs: () => placementInputs(placed(key) ?? { node }, editor.results()),
						wired: () => editor.blockedInputs?.(node) ?? editor.results()[node]?.wired ?? [],
						connected: () => editor.results()[node]?.wired ?? [],
						edit: editor.editFor(node),
						source: (input) => editor.source?.(node, input) ?? null,
						moveSelection: editor.editMany && moveSelection,
						reorderWires: editor.reorderWires && ((input) => editor.reorderWires(node, input)),
						point: (clientX, clientY) => local(point(clientX, clientY)),
						client: (x, y) => {
							const at = applyMatrix(matrix(), { x, y });
							return client(at.x, at.y);
						},
						scale: nestedScale,
						frameZoom: () => nestedScale() / boardZoom(),
						boardZoom,
						cleanup: onCleanup,
						track: (run) => createEffect(run),
					});
					root.dataset.handleNode = node;
					layer.append(root);
					overlay.append(layer);
					layers.push(layer);
					return dispose;
				}),
			),
		);
		onCleanup(() => {
			disposers.forEach((dispose) => dispose());
			layers.forEach((layer) => layer.remove());
		});
	});
	// Each entered group is outlined faintly, in its children's points; never hit.
	const outlines = document.createElement("div");
	outlines.className = "frame-outlines";
	createEffect(() => {
		const all = handles();
		const keys = editor ? enteredKeys(all, editor.selection()) : [];
		outlines.replaceChildren(
			...keys.flatMap((key) => {
				const group = all.find((entry) => entry.key === key);
				const box = group?.handle.bounds;
				if (!box) return [];
				const { layer } = layerOf(innerMatrix(group));
				const outline = document.createElement("div");
				outline.className = "handle-outline";
				Object.assign(outline.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` });
				layer.append(outline);
				return [layer];
			}),
		);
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
		h("div.frame-stage", { onPointerDown: editor && ((event) => selectAt(event)), onDblClick: editor && ((event) => enter(event)) }, surface, outlines, overlay),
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
