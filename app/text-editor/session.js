// One text-editing session (ADR 0030, ticket 05), started by the text Handle (core/text-handle.js).
//
// A hidden textarea holds focus and turns keys and typed text into ProseMirror transactions (editing.js).
// Each change is a live edit (`edit({ text, runs }, true)`), so every Frame and the Inspector follow; the
// Frame's own render is the text. The session draws only the caret, in the Handle's layer. Leaving (Esc,
// a click outside, a blur, the Handle unmounting) commits once, as `edit text`, and only if something changed.
import { measureWith } from "../renderers/canvas.js";
import { layoutText, offsetAt } from "../renderers/text-layout.js";
import { colour } from "../renderers/colour.js";
import { runsError } from "../../core/field-kinds.js";
import { setTextEditing, clearTextEditing } from "../../core/text-editing-state.js";
import { startState, snapshot, selectionStyles, applyStyle, sameSnapshot, selectionOffsets, select, insertText, runCommand, commandForKey, composeOver, commitComposition, selectionClip, insertRuns, replacePrevious, caretBox, textLength, selectionRects, overflowLines, wordRange, paragraphRange } from "./editing.js";

const SVG = "http://www.w3.org/2000/svg";
const OVERFLOW_OPACITY = 0.35;
const MULTI_CLICK_MS = 500;

const measure = measureWith(document.createElement("canvas").getContext("2d"));
// The Inspector panel and the colour picker's popover: focus there does not end the session (ticket 08).
const ZONE = ".inspector, .colour-picker";
const inZone = (element) => !!element?.closest?.(ZONE);
const TEXT_ENTRY = "input, textarea, select, [contenteditable]";
const validRuns = (runs) => Array.isArray(runs) && runs.length > 0;

// `ctx` is the Handle's mount context; `root` the Handle's wrapper (the caret and textarea go in it) and `box` its box;
// `at` is "end" or the client point of the double-click; `mark(text, runs)` is the text mark for what the editor holds.
// Returns { leave, redraw }. `onEnd` is called once when the session has ended.
export function beginEditing({ ctx, root, box, at, mark, plain = false, onEnd }) {
	const edit = ctx.edit;
	const data = ctx.data();
	let state = startState(!plain && validRuns(data.runs) ? data.runs : String(ctx.inputs().text ?? ""), 0);
	const fields = (state) => {
		const { text, runs } = snapshot(state);
		return plain ? { text } : { text, runs };
	};
	const initial = snapshot(state);
	let goalX = null;
	let composing = false;
	let base = null; // the state from before the composition; `state` is base + the in-progress text meanwhile
	let span = null; // { from, to }: the in-progress text, underlined
	let pressing = false;
	let active = true;
	let dirty = false; // live edits are showing, so leaving must commit or clear them
	const owner = {};
	let published = "";
	let parked = false; // focus is in the Inspector or the picker; the session goes on
	let zonePress = false; // a press began in the Inspector or the picker
	let changed = null; // the Inspector field whose value just committed

	// The node's own style values (the Inspector's rows), which a style equal to is no override.
	const nodeStyles = () => {
		const own = ctx.data();
		const inputs = ctx.inputs();
		return { fontSize: inputs.fontSize, leading: own.leading ?? null, fontFamily: inputs.fontFamily, fill: inputs.fill, weight: own.weight ?? null, fontStyle: own.fontStyle ?? "normal" };
	};
	// Tells the Inspector what the selection looks like (only when it changed).
	const publish = () => {
		if (!active || plain) return;
		const styles = selectionStyles(state);
		const key = JSON.stringify([root.dataset.handleNode, styles, Object.keys(styles).map((name) => styles[name].map((value) => value === undefined))]);
		if (key === published) return;
		published = key;
		setTextEditing({ owner, node: root.dataset.handleNode, selectionStyles: styles, apply });
	};
	// The Inspector styling the selection (or the next typed text): a live edit like any other change.
	const apply = (field, value, base) => {
		if (!active || composing) return;
		update(applyStyle(state, field, value, base), { keepGoal: true });
	};

	// The text laid out as the Frame lays it out, but unbounded: a caret below the box still has a place (lines
	// below the box aren't drawn by the Frame; the overflow display draws them faded).
	const layoutOf = () => {
		const { text, runs } = snapshot(state);
		return layoutText({ ...mark(text, runs), height: Infinity }, measure);
	};

	// Behind the caret: the selection's rectangles, and the lines the Frame drops (an overflow SVG at the Handle's origin).
	const highlight = document.createElement("div");
	highlight.className = "text-selection";
	const overflow = document.createElementNS(SVG, "svg");
	overflow.setAttribute("class", "text-overflow");
	overflow.setAttribute("width", "1");
	overflow.setAttribute("height", "1");
	const underline = document.createElement("div");
	underline.className = "text-composition";
	const caret = document.createElement("div");
	caret.className = "text-caret";
	const input = document.createElement("textarea");
	input.className = "text-editor-input";
	input.setAttribute("aria-label", "Edit text");
	input.setAttribute("autocomplete", "off");
	input.setAttribute("autocorrect", "off");
	input.setAttribute("autocapitalize", "off");
	input.spellcheck = false;
	root.append(overflow, highlight, underline, caret, input);

	const redraw = () => {
		if (!active) return;
		const layout = layoutOf();
		const { anchor, head } = selectionOffsets(state);
		const spot = caretBox(layout, head);
		for (const element of [caret, input]) Object.assign(element.style, { left: `${spot.x}px`, top: `${spot.top}px`, height: `${spot.height}px` });
		// The textarea takes the line's size, so the IME's candidate window opens beside the text (it stays invisible).
		input.style.fontSize = `${spot.height}px`;
		underline.replaceChildren(
			...(span ? selectionRects(layout, span.from, span.to) : []).map((rect) => {
				const div = document.createElement("div");
				Object.assign(div.style, { left: `${rect.x}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
				return div;
			}),
		);
		// With a selection the caret is hidden (the highlight shows it; the textarea still sits at the head).
		caret.hidden = anchor !== head;
		highlight.replaceChildren(
			...selectionRects(layout, Math.min(anchor, head), Math.max(anchor, head)).map((rect) => {
				const div = document.createElement("div");
				Object.assign(div.style, { left: `${rect.x}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
				return div;
			}),
		);
		drawOverflow(layout);
		// Every move or edit restarts the blink, so the caret is solid while you type.
		caret.style.animation = "none";
		void caret.offsetWidth;
		caret.style.animation = "";
	};

	// Lines the Frame drops, drawn faded in their own styles at the places the unbounded layout gives them.
	const drawOverflow = (layout) => {
		const { text, runs } = snapshot(state);
		const dropped = overflowLines(layoutText(mark(text, runs), measure), layout);
		overflow.replaceChildren(
			...dropped.flatMap((line) =>
				line.segments
					.filter((segment) => segment.text && segment.fill != null)
					.map((segment) => {
						const element = document.createElementNS(SVG, "text");
						element.setAttribute("x", segment.x);
						element.setAttribute("y", line.baseline);
						element.setAttribute("font-size", segment.fontSize);
						element.setAttribute("font-family", segment.fontFamily ?? "sans-serif");
						if (segment.fontWeight != null) element.setAttribute("font-weight", segment.fontWeight);
						if (segment.fontStyle === "italic") element.setAttribute("font-style", "italic");
						element.setAttribute("fill", colour(segment.fill) ?? "none");
						element.setAttribute("fill-opacity", OVERFLOW_OPACITY);
						element.setAttribute("xml:space", "preserve");
						element.style.whiteSpace = "pre";
						element.textContent = segment.text;
						return element;
					}),
			),
		);
	};

	// Every doc change is a live edit; moving the caret alone is not.
	const update = (next, { keepGoal = false } = {}) => {
		const changed = next.doc !== state.doc;
		state = next;
		if (!keepGoal) goalX = null;
		if (changed) {
			edit(fields(state), true);
			dirty = true;
		}
		redraw();
		publish();
	};

	const leave = () => {
		if (!active) return;
		active = false;
		release();
		clearTextEditing(owner);
		removeEventListener("pointerdown", zoneDown, true);
		removeEventListener("pointerup", zoneUp, true);
		document.removeEventListener("change", zoneChange, true);
		document.removeEventListener("focusin", zoneFocus, true);
		document.removeEventListener("focusout", zoneOut, true);
		document.fonts?.removeEventListener?.("loadingdone", redraw);
		const final = snapshot(state);
		caret.remove();
		input.remove();
		highlight.remove();
		underline.remove();
		overflow.remove();
		// One Transaction for the session; nothing when it ends as it began.
		if (sameSnapshot(final, initial)) {
			if (dirty) edit.cancel?.();
		} else edit(fields(state), false, [], "edit text");
		onEnd();
	};

	const type = (text) => text && update(insertText(state, text));

	const press = (event) => {
		const command = commandForKey(event);
		// Nothing typed in the editor reaches the Board's or the Frame's shortcuts (⌘S aside).
		if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") event.stopPropagation();
		// During a composition every key belongs to the IME (Safari ends it before the confirming Enter's keydown, which
		// still has keyCode 229). Not prevented: the IME must see it; Esc here cancels the composition, not the editing.
		if (composing || event.isComposing || event.keyCode === 229) return;
		if (!command) return;
		event.preventDefault();
		if (command === "leave") return leave();
		if (plain && (command === "bold" || command === "italic")) return;
		const layout = ["up", "down", "home", "end"].includes(command) ? layoutOf() : null;
		if ((command === "up" || command === "down") && goalX === null) goalX = caretBox(layout, selectionOffsets(state).head).x;
		const result = runCommand(state, command, layout, goalX, event.shiftKey, nodeStyles());
		update(result.state, { keepGoal: result.vertical });
	};
	input.addEventListener("keydown", press);
	input.addEventListener("keyup", (event) => event.stopPropagation());
	// Composition: `state` shows the in-progress text (a live edit, underlined); the pre-composition `base` is kept, so the end
	// is one transaction from it, and a cancelled or empty composition gives it back.
	const compose = (text) => {
		if (!base) return;
		const result = composeOver(base, text);
		span = result.range;
		update(result.state);
	};
	const finish = (text) => {
		if (!base) return;
		const before = base;
		composing = false;
		base = null;
		span = null;
		input.value = "";
		update(commitComposition(before, text));
	};
	input.addEventListener("input", (event) => {
		if (composing) return compose(input.value);
		// Safari sends the composition's last `input` after `compositionend`: the composition already inserted it.
		if (event.isComposing || event.inputType === "insertCompositionText") return void (input.value = "");
		const text = input.value;
		input.value = "";
		if (event.inputType === "insertReplacementText") return void (text && update(replacePrevious(state, text)));
		type(text);
	});
	// Clipboard: copy and cut write the selection's text and runs; paste takes runs (with styles) or plain text. The
	// events are ours alone (stopped here, so the Board's node copy and paste never see them), and prevented, so the
	// textarea gets no `input` event for them.
	const RUNS_TYPE = "application/x-local-publisher-runs";
	const clip = (event, cut) => {
		event.preventDefault();
		event.stopPropagation();
		const clipped = selectionClip(state);
		if (!clipped || composing) return;
		event.clipboardData.setData("text/plain", clipped.text);
		event.clipboardData.setData(RUNS_TYPE, JSON.stringify(clipped.runs));
		if (cut) update(runCommand(state, "backspace").state);
	};
	input.addEventListener("copy", (event) => clip(event, false));
	input.addEventListener("cut", (event) => clip(event, true));
	input.addEventListener("paste", (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (composing) return;
		if (!plain) {
			try {
				const runs = JSON.parse(event.clipboardData.getData(RUNS_TYPE) || "null");
				if (Array.isArray(runs) && runs.length && !runsError(runs)) return update(insertRuns(state, runs, nodeStyles()));
			} catch {}
		}
		const text = event.clipboardData.getData("text/plain");
		if (text) type(text);
	});
	input.addEventListener("compositionstart", () => {
		if (base) return;
		composing = true;
		base = state;
		goalX = null;
	});
	input.addEventListener("compositionupdate", (event) => compose(event.data ?? input.value));
	input.addEventListener("compositionend", (event) => finish(event.data ?? input.value));
	// Anywhere else takes the focus away: that ends the session, unless it is a press on our own box.
	input.addEventListener("blur", (event) => {
		if (pressing) return input.focus({ preventScroll: true });
		// ... or in the Inspector or the colour picker, which style the selection: the session goes on, and takes the
		// focus back once the field has committed (settle). Focus anywhere else, or a press outside, ends it.
		if (zonePress || inZone(event.relatedTarget)) return void (parked = true);
		leave();
	});
	const settle = () =>
		setTimeout(() => {
			if (!active || !parked) return;
			const focused = document.activeElement;
			const typing = focused && focused !== document.body && focused !== changed && focused.matches?.(TEXT_ENTRY);
			changed = null;
			if (typing) return;
			parked = false;
			input.focus({ preventScroll: true });
		});
	function zoneDown(event) {
		if (inZone(event.target)) zonePress = true;
		else if (parked && !box.contains(event.target)) leave();
	}
	function zoneUp() {
		if (!zonePress) return;
		settle();
		setTimeout(() => (zonePress = false));
	}
	function zoneChange(event) {
		if (!inZone(event.target)) return;
		changed = event.target;
		settle();
	}
	function zoneFocus(event) {
		if (parked && event.target !== input && !inZone(event.target)) leave();
	}
	function zoneOut(event) {
		if (parked && inZone(event.target) && !event.relatedTarget) settle();
	}
	addEventListener("pointerdown", zoneDown, true);
	addEventListener("pointerup", zoneUp, true);
	document.addEventListener("change", zoneChange, true);
	document.addEventListener("focusin", zoneFocus, true);
	document.addEventListener("focusout", zoneOut, true);

	// Mouse. A press inside the box never takes the focus from the textarea. A press places the caret (⇧: extends the
	// selection from its anchor), a double-click selects a word, a triple-click a paragraph; a drag from a single press
	// extends, and goes on extending while the pointer is outside the box (the listeners are on the window).
	// Clicks are counted here, as `pointerdown`'s own `detail` is 0.
	let drag = null; // { anchor } while a single press is held
	let lastDown = { time: 0, x: 0, y: 0, count: 0 };
	const dragMove = (event) => drag && update(select(state, drag.anchor, place(event)));
	function release() {
		pressing = false;
		drag = null;
		removeEventListener("pointermove", dragMove, true);
		removeEventListener("pointerup", release, true);
		removeEventListener("pointercancel", release, true);
	}
	const place = (event) => offsetAt(layoutOf(), ctx.point(event.clientX, event.clientY));
	box.addEventListener("mousedown", (event) => {
		event.preventDefault();
		event.stopPropagation();
	});
	box.addEventListener("pointerdown", (event) => {
		if (!active) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.button !== 0) return;
		if (parked) (parked = false), input.focus({ preventScroll: true });
		if (base) finish(input.value);
		const near = Math.hypot(event.clientX - lastDown.x, event.clientY - lastDown.y) < 5 && event.timeStamp - lastDown.time < MULTI_CLICK_MS;
		const count = near ? (lastDown.count % 3) + 1 : 1;
		lastDown = { time: event.timeStamp, x: event.clientX, y: event.clientY, count };
		pressing = true;
		addEventListener("pointerup", release, true);
		addEventListener("pointercancel", release, true);
		const offset = place(event);
		const { text } = snapshot(state);
		if (count === 2) update(select(state, ...wordRange(text, offset)));
		else if (count === 3) update(select(state, ...paragraphRange(text, offset)));
		else {
			const anchor = event.shiftKey ? selectionOffsets(state).anchor : offset;
			drag = { anchor };
			addEventListener("pointermove", dragMove, true);
			update(select(state, anchor, offset));
		}
	});

	// Fonts arriving change the measure the caret sits by.
	document.fonts?.addEventListener?.("loadingdone", redraw);

	state = select(state, at === "end" ? textLength(state) : place({ clientX: at.x, clientY: at.y }));
	redraw();
	input.focus({ preventScroll: true });
	publish();
	return { leave, redraw };
}
