// wg-person's Display: the person drawn with a dot on everything a drag can change (person-drag.js).
// Each arm has a dot on its hand, swung around the armpit for reach and angle, on its stub's end, its
// armpit and the middle of its underside (curve); the right foot sets the torso's width and height,
// and the head moves by its centre and sizes by its edge. Holding Alt gives the other arm the same
// edit, and ⇧H, with the editor focused (click it), swaps the left arm's fields with the right's.
// The person shown is the one the node evaluated, wired inputs and all; a dot whose fields
// are all wired is dimmed, and a drag leaves wired fields alone. A drag shows live and is one edit
// when it ends. Zoom belongs to this viewer's view state.
import h from "solid-js/h";
import { For, Show, createSignal } from "solid-js";
import { draw } from "./person-geometry.js";
import { dots, mirror, swap } from "./person-drag.js";

const PAD = 16;
// A dot closer than this many pixels to the one under it is drawn this far off, so both can be
// grabbed (a stub of 0 puts the stub's end on the hand; a deep armpit, the armpit on the foot).
const APART = 10;

export function PersonDisplay({ data, result, editFields, view, setView }) {
	const inputs = () => result()?.inputs;
	const wired = () => result()?.wired ?? [];
	const scale = () => view()?.personZoom ?? 1;
	const zoom = (amount) => setView({ ...view(), personZoom: Math.max(0.2, Math.round((scale() + amount) * 10) / 10) });
	// Held still while dragging, so the picture doesn't slide under the pointer as the person grows.
	const [held, setHeld] = createSignal(null);
	const [dragging, setDragging] = createSignal(null);
	const box = () => held() ?? bounds(inputs());

	const free = (fields) => fields.filter((field) => !wired().includes(field));
	const shown = () => {
		const placed = [];
		for (const dot of dots(inputs())) {
			let { x, y } = dot.at;
			const near = placed.find((other) => Math.hypot(other.x - x, other.y - y) * scale() < APART);
			if (near) {
				x += APART / scale();
				y += APART / scale();
			}
			placed.push({ ...dot, x, y, locked: !free(dot.fields).length });
		}
		return placed;
	};

	let svg;
	const point = (event) => new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
	// The dot's own point moves with the pointer, so grabbing it off-centre doesn't make it jump.
	const start = (event, dot) => {
		if (dot.locked || event.button !== 0) return;
		event.stopPropagation();
		event.preventDefault();
		svg.parentElement.focus({ preventScroll: true });
		const before = inputs();
		const from = point(event);
		// Alt held as the drag starts mirrors all of it; pressed later, from then on.
		const mirroring = event.altKey;
		setHeld(box());
		setDragging(dot.key);
		let last = null;
		const fields = (e) => {
			const at = point(e);
			const set = dot.drag(before, { x: dot.at.x + at.x - from.x, y: dot.at.y + at.y - from.y });
			const both = (mirroring || e.altKey) && dot.side ? mirror(set) : set;
			return Object.fromEntries(Object.entries(both).filter(([field]) => !wired().includes(field)));
		};
		const move = (e) => {
			last = fields(e);
			if (Object.keys(last).length) editFields(last, true);
		};
		const end = () => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", end);
			removeEventListener("pointercancel", end);
			setHeld(null);
			setDragging(null);
			if (last && Object.keys(last).length) editFields(last, false);
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", end);
		addEventListener("pointercancel", end);
	};

	return h("div.controls", [
		h(Show, { when: inputs, fallback: h("span", "no person") }, () =>
			h(
				"div.person-editor",
				{
					tabIndex: 0,
					// A dot's drag prevents the default focus, so the editor takes it here.
					onPointerDown: (event) => event.currentTarget.focus({ preventScroll: true }),
					onKeyDown: (event) => {
						if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.code !== "KeyH") return;
						event.preventDefault();
						event.stopPropagation();
						const fields = swap(inputs(), wired());
						if (Object.keys(fields).length) editFields(fields, false, [], "swapped");
					},
				},
				[
					(svg = h(
						"svg",
						{
							viewBox: () => `${box().x} ${box().y} ${box().width} ${box().height}`,
							width: () => box().width * scale(),
							height: () => box().height * scale(),
						},
						[
							h("path", { d: () => draw(inputs()).d, "vector-effect": "non-scaling-stroke" }),
							h(For, { each: shown }, (dot) =>
								h(
									"circle",
									{
										cx: dot.x,
										cy: dot.y,
										r: (dot.side ? 4 : 5) / scale(),
										classList: () => ({ arm: !!dot.side, locked: dot.locked, dragging: dragging() === dot.key }),
										onPointerDown: (event) => start(event, dot),
									},
									h("title", `${dot.key.replace("-", " ")}: ${dot.fields.join(", ")}${dot.locked ? " (wired)" : dot.side ? " (Alt: both arms)" : ""}`)
								)
							),
						]
					)()),
					h("div.person-editor-zoom", [
						h("button", { type: "button", onClick: () => zoom(0.1) }, "+"),
						h("button", { type: "button", onClick: () => zoom(-0.1) }, "−"),
					]),
				]
			)
		),
	]);
}

// The box around everything a person draws or a dot can sit on, padded.
function bounds(inputs) {
	const shape = draw(inputs);
	const points = [shape.left, shape.right].flatMap((arm) => [arm.handTop, arm.handBottom, arm.armpit, arm.root]);
	points.push({ x: shape.torso.x, y: shape.torso.y + shape.torso.height }, { x: shape.torso.x + shape.torso.width, y: shape.torso.y + shape.torso.height });
	if (shape.head) points.push({ x: shape.head.x - shape.head.r, y: shape.head.y - shape.head.r }, { x: shape.head.x + shape.head.r, y: shape.head.y + shape.head.r });
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const x = Math.min(...xs) - PAD;
	const y = Math.min(...ys) - PAD;
	return { x, y, width: Math.max(...xs) + PAD - x, height: Math.max(...ys) + PAD - y };
}
