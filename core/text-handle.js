// The text node's Handle (ADR 0030, ticket 05): the box of any other box Handle, plus an editing
// state. Double-clicking the box, or Enter while the node is selected, starts editing; Esc, a click
// outside or a blur leaves. The editor itself (ProseMirror's model, a hidden textarea, a caret) is
// loaded when editing first starts, from app/text-editor/session.js, and lives in this Handle's own
// layer, so it follows group transforms and Frame zoom like the box does.
//
// When wired text can't be edited through its source, double-click or Enter names that source.

import { boxHandle, moveXY, mountBox, resizedRect } from "./handles.js";

const NOTE_MS = 2600;

// The Handles of text nodes currently mounted, so one Enter key starts one session.
const mounted = new Set();
let counting = 0;
// Whether some text node is being edited (the editor suppresses Board and Frame shortcuts itself;
// this is for anything else that needs to know).
export const editingText = () => counting > 0;

const typingTarget = (event) => event.target?.closest?.("input, textarea, select, [contenteditable]");

function onEnter(event) {
	if (event.key !== "Enter" || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || typingTarget(event)) return;
	// Only when the selection is one text node (possibly shown in several Frames).
	const nodes = new Set([...mounted].map((entry) => entry.node()));
	if (nodes.size !== 1) return;
	const entry = [...mounted].find((item) => !item.editing());
	if (!entry) return;
	event.preventDefault();
	entry.begin("end");
}

const listen = (entry) => {
	if (!mounted.size) addEventListener("keydown", onEnter);
	mounted.add(entry);
	return () => {
		mounted.delete(entry);
		if (!mounted.size) removeEventListener("keydown", onEnter);
	};
};

// `mark(inputs, data, context)` builds the text mark the node draws (components/text/text.js), so the
// editor lays out exactly what the Frame draws.
export const textHandle = (inputs, mark) => ({
	...boxHandle(inputs),
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		// Everything the Handle draws sits in one wrapper at the layer's origin.
		const root = document.createElement("div");
		root.className = "text-handle";
		let session = null;
		let starting = false;
		let note = null;
		let noteTimer = 0;
		let disposed = false;

		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, wired()),
				active: () => !session,
			},
		);
		root.append(box);

		let loading = null;
		let loaded = null;
		const load = () => (loading ??= import("../app/text-editor/session.js").then((module) => (loaded = module)));
		// Loaded as soon as a text node's Handle shows (it is selected), so the double-click or Enter
		// starts editing at once: a key pressed right after it must reach the editor, not the Board.
		load().catch(() => {});

		const showNote = () => {
			note?.remove();
			clearTimeout(noteTimer);
			note = document.createElement("div");
			note.className = "text-note";
			const source = ctx.source?.("text");
			note.textContent = source ? `Text comes from ${source}. Edit it there.` : "Text is wired, so it can't be edited here.";
			const { x, y } = current();
			Object.assign(note.style, { left: `${x}px`, top: `${y}px` });
			root.append(note);
			noteTimer = setTimeout(() => note?.remove(), NOTE_MS);
		};

		// `at` is "end" or { x, y } client coordinates (the double-click).
		const begin = async (at) => {
			if (session || starting || disposed) return;
			if (wired().includes("text")) return showNote();
			starting = true;
			try {
				const { beginEditing } = loaded ?? (await load());
				if (disposed || session) return;
				if (wired().includes("text")) return showNote();
				const plain = ctx.connected?.().includes("text") ?? !!ctx.source?.("text");
				session = beginEditing({
					ctx,
					root,
					box,
					at,
					plain,
					mark: (text, runs) => mark({ ...current(), text }, { ...ctx.data(), runs: plain ? [] : runs }, {}),
					onEnd() {
						session = null;
						counting--;
						root.classList.remove("editing");
						delete root.dataset.editing;
					},
				});
				counting++;
				root.classList.add("editing");
				root.dataset.editing = "";
			} finally {
				starting = false;
			}
		};

		// A double-click on the box never reaches the Frame's own (entering a group).
		box.addEventListener("dblclick", (event) => {
			if (event.button !== 0) return;
			event.stopPropagation();
			event.preventDefault();
			begin({ x: event.clientX, y: event.clientY });
		});
		// The first click of a double-click starts the load, so the editor is ready for the second.
		box.addEventListener("pointerdown", () => !wired().includes("text") && load().catch(() => {}));

		const entry = { node: () => root.dataset.handleNode, editing: () => !!session, begin };
		const unlisten = listen(entry);
		// The box and caret follow inputs and data changes (a remote move, a resize); the text the editor shows is its own.
		ctx.track(() => {
			current();
			ctx.data();
			session?.redraw();
		});
		ctx.cleanup(() => {
			disposed = true;
			unlisten();
			clearTimeout(noteTimer);
			// Unmounting (deselected, the node gone) leaves the session, committing what was typed.
			session?.leave();
		});
		return root;
	},
});
