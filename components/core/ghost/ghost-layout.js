// Ghost's original paper-and-paragraph editor. It receives node data and emits edits;
// selection and drag counters belong to this control, never to evaluation.
import h from "solid-js/h";
import { For, createSignal, onCleanup } from "solid-js";

export function GhostLayout({ data, editFields }) {
	const [selected, setSelected] = createSignal(0);
	const paragraphs = () => data().paragraphs ?? [];
	const current = () => paragraphs()[selected()];
	const counters = new Map();
	let cleanup = () => {};
	onCleanup(() => cleanup());
	const updateParagraph = (changes, live = false) => {
		if (!current()) return;
		editFields({ paragraphs: paragraphs().map((p, i) => (i === selected() ? { ...p, ...changes } : p)) }, live);
	};
	const start = (event, index) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		setSelected(index);
		cleanup();
		const paper = event.currentTarget.parentElement;
		const factor = paper.getBoundingClientRect().width / paper.offsetWidth || 1;
		const before = { ...paragraphs()[index] },
			origin = { x: event.clientX, y: event.clientY };
		let residue = (data().residue ?? []).map((p) => ({ ...p }));
		const counter = counters.get(index) ?? { moves: 0, word: 0 };
		let fields = null;
		const move = (e) => {
			const point = { x: before.x + (e.clientX - origin.x) / factor, y: before.y + (e.clientY - origin.y) / factor };
			// The old drag updated each axis separately and emitted a word every 46 updates.
			for (let axis = 0; axis < 2; axis++) {
				counter.moves++;
				if (counter.moves > 45) {
					counter.moves = 0;
					const words = before.text.split(" ");
					residue.push({ text: words[counter.word++ % words.length], ...point, decayed: 0 });
				} else residue = residue.map((p) => ({ ...p, decayed: p.decayed + (data().decay ?? 0.0001) })).filter((p) => p.decayed < 1);
			}
			fields = { paragraphs: paragraphs().map((p, i) => (i === index ? { ...p, ...point } : p)), residue };
			editFields(fields, true);
		};
		const end = () => {
			cleanup();
			counters.set(index, counter);
			if (fields) editFields(fields);
		};
		cleanup = () => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", end);
			removeEventListener("pointercancel", end);
			cleanup = () => {};
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", end);
		addEventListener("pointercancel", end);
	};
	const sizeControl = (field) =>
		h("input", {
			type: "number",
			min: 0,
			step: "any",
			"aria-label": `Paragraph ${field}`,
			value: () => current()?.[field] ?? "",
			disabled: () => !current(),
			onChange: (e) => {
				const value = Number(e.target.value);
				if (Number.isFinite(value) && value >= 0) updateParagraph({ [field]: value });
			},
		});
	return h(
		"div.ghost-layout",
		{ style: "grid-column:1 / -1;display:flex;align-items:flex-start;gap:16px" },
		h(
			"div.ghost-paper",
			{
				style: () =>
					`position:relative;flex:none;background:white;border:2px solid black;width:${data().width}px;height:${data().height}px;`,
			},
			h(For, { each: () => data().residue ?? [] }, (p) =>
				h(
					"span.ghost-residue",
					{
						style: () =>
							`position:absolute;pointer-events:none;left:${p.x}px;top:${p.y}px;font-family:${data().annotationFontFamily};font-size:${
								data().fontSize
							}px;opacity:${1 - p.decayed};`,
					},
					p.text
				)()
			),
			h(For, { each: () => paragraphs().map((_, i) => i) }, (i) =>
				h(
					"div.ghost-paragraph",
					{
						style: () => {
							const p = paragraphs()[i];
							return `position:absolute;box-sizing:border-box;cursor:move;white-space:pre-wrap;left:${p.x}px;top:${p.y}px;width:${
								p.width
							}px;height:${p.height}px;font-family:${data().textFontFamily};font-size:${data().fontSize}px;line-height:${
								data().leading
							}px;border:${selected() === i ? "1px solid red" : "1px solid transparent"};`;
						},
						onPointerDown: (e) => start(e, i),
					},
					() => paragraphs()[i]?.text
				)()
			)
		),
		h(
			"div.ghost-panel",
			{ style: "width:300px;flex:none;display:grid;gap:8px" },
			h(
				"div",
				h(
					"button",
					{
						type: "button",
						onClick: () => {
							const next = [
								...paragraphs(),
								{ x: Math.random() * 500, y: Math.random() * 500, width: 200, height: 100, text: "GRABLE GUCKING FORHBLASKJ" },
							];
							editFields({ paragraphs: next });
							setSelected(next.length - 1);
						},
					},
					"add"
				),
				h(
					"button",
					{
						type: "button",
						disabled: () => !current(),
						onClick: () => {
							editFields({ paragraphs: paragraphs().filter((_, i) => i !== selected()) });
							setSelected(Math.max(0, selected() - 1));
							counters.clear();
						},
					},
					"remove"
				)
			),
			h("label", "WIDTH : ", sizeControl("width")),
			h("label", "HEIGHT : ", sizeControl("height")),
			h("textarea", {
				"aria-label": "Paragraph text",
				style: "min-height:120px",
				disabled: () => !current(),
				value: () => current()?.text ?? "",
				onInput: (e) => updateParagraph({ text: e.target.value }, true),
				onChange: (e) => updateParagraph({ text: e.target.value }),
			})
		)
	);
}
