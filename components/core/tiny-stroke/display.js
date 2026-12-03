// A freehand pad with explicit insertion points between its ordered strokes.

const PAD = 480;
const bound = (value, limit) => Math.max(0, Math.min(limit, value));
const element = (tag, attributes = {}) => Object.assign(document.createElement(tag), attributes);

export function display(base) {
	const root = element("div", { className: "tiny-stroke-display" });
	const toolbar = element("div", { className: "tiny-stroke-toolbar" });
	const colour = element("input", { type: "color", ariaLabel: "Stroke colour" });
	const weight = element("input", { type: "number", min: 1, max: 200, ariaLabel: "Stroke weight" });
	const count = element("span");
	toolbar.append(colour, weight, count);
	const workspace = element("div", { className: "tiny-stroke-workspace" });
	const list = element("div", { className: "tiny-stroke-order", ariaLabel: "Stroke order" });
	const canvas = element("canvas", { width: PAD, height: PAD });
	workspace.append(list, canvas);
	const actions = element("div", { className: "tiny-stroke-toolbar" });
	const remove = element("button", { type: "button", textContent: "Remove", title: "Remove the stroke before the insertion point" });
	const clear = element("button", { type: "button", textContent: "Clear" });
	actions.append(remove, clear);
	root.append(toolbar, workspace, actions);

	const strokes = () => base.inputs().strokes ?? [];
	const insertionPoint = () => bound(Math.round(base.data().at ?? 0), strokes().length);
	const locked = () => base.wired().includes("strokes");
	colour.addEventListener("change", () => base.edit({ stroke: colour.value }, "change stroke colour"));
	weight.addEventListener("change", () => {
		if (Number.isFinite(weight.valueAsNumber)) base.edit({ strokeWeight: Math.max(1, Math.min(200, weight.valueAsNumber)) }, "change stroke weight");
	});
	remove.addEventListener("click", () => {
		const index = insertionPoint() - 1;
		if (!locked() && index >= 0) base.edit({ strokes: strokes().filter((_, i) => i !== index), at: index }, "remove stroke");
	});
	clear.addEventListener("click", () => {
		if (!locked()) base.edit({ strokes: [], at: 0 }, "clear strokes");
	});

	const ctx = canvas.getContext("2d");
	let hovered = null;
	function paint() {
		ctx.clearRect(0, 0, PAD, PAD);
		const size = base.data().size || PAD;
		ctx.save();
		ctx.scale(PAD / size, PAD / size);
		for (const [i, { points, stroke, strokeWeight }] of strokes().entries()) {
			if (!points?.length) continue;
			ctx.beginPath();
			ctx.moveTo(...points[0]);
			for (const point of points.slice(1)) ctx.lineTo(...point);
			if (points.length === 1) ctx.lineTo(...points[0]);
			ctx.globalAlpha = hovered === null || hovered === i ? 1 : 0.2;
			ctx.lineCap = ctx.lineJoin = "round";
			ctx.strokeStyle = stroke;
			ctx.lineWidth = strokeWeight;
			ctx.stroke();
		}
		ctx.restore();
	}
	base.track(paint);
	base.track(() => {
		const listOfStrokes = strokes();
		const at = insertionPoint();
		const values = base.data();
		colour.value = /^#[0-9a-f]{6}$/i.test(values.stroke ?? "") ? values.stroke : "#111111";
		weight.value = values.strokeWeight ?? 4;
		count.textContent = `${listOfStrokes.length} stroke${listOfStrokes.length === 1 ? "" : "s"}`;
		remove.disabled = locked() || at === 0;
		clear.disabled = locked() || listOfStrokes.length === 0;
		const children = [];
		for (let index = 0; index <= listOfStrokes.length; index++) {
			const label = `Insert at ${index}`;
			const gap = element("button", { type: "button", className: "tiny-stroke-gap", textContent: index === at ? "▶" : "·", title: label, ariaLabel: label, disabled: locked() });
			gap.addEventListener("click", () => base.edit({ at: index }, "set stroke insertion"));
			children.push(gap);
			if (index === listOfStrokes.length) break;
			const row = element("button", { type: "button", textContent: String(index + 1).padStart(2, "0"), title: `Stroke ${index + 1}` });
			row.style.borderLeft = `5px solid ${listOfStrokes[index].stroke ?? "transparent"}`;
			row.addEventListener("pointerenter", () => { hovered = index; paint(); });
			row.addEventListener("pointerleave", () => { hovered = null; paint(); });
			children.push(row);
		}
		list.replaceChildren(...children);
	});

	canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || locked()) return;
		const rect = canvas.getBoundingClientRect();
		const { stroke, strokeWeight, size = PAD } = base.data();
		const point = (x, y) => [bound((x - rect.left) / rect.width * size, size), bound((y - rect.top) / rect.height * size, size)];
		const before = strokes();
		const index = insertionPoint();
		const points = [point(event.clientX, event.clientY)];
		const fields = () => ({
			strokes: [...before.slice(0, index), { stroke, strokeWeight, points: points.slice() }, ...before.slice(index)],
			at: index + 1,
		});
		base.drag(event, {
			threshold: 0,
			onMove({ x, y }) {
				points.push(point(x, y));
				base.preview(fields());
			},
			onEnd(_, { canceled }) {
				if (canceled) base.cancel();
				else base.commit(fields());
			},
		});
	});
	return root;
}
