// A fold-line control: endpoint drags preview one edit, arrow keys nudge the selected
// endpoint (Shift moves the whole line). Zoom belongs to this viewer's view state.
import h from "solid-js/h";
import { For, createSignal } from "solid-js";

export function FoldLines({ value, edit, data, view, setView }) {
	const [selected, setSelected] = createSignal(null);
	const scale = () => view()?.foldZoom ?? 1;
	const zoom = (amount) => setView({ ...view(), foldZoom: Math.max(0.1, Math.round((scale() + amount) * 10) / 10) });
	const replace = (index, side, amount, both = false, live = false) => {
		if (!value()[index]) {
			setSelected(null);
			return;
		}
		const next = value().map((line) => [...line]);
		if (both) {
			next[index][0] += amount;
			next[index][1] += amount;
		} else next[index][side] = amount;
		edit(next, live);
	};
	const start = (event, index, side) => {
		event.stopPropagation();
		event.preventDefault();
		event.currentTarget.focus();
		setSelected({ index, side });
		const y = event.clientY,
			before = value()[index][side];
		const factor = event.currentTarget.getBoundingClientRect().height / event.currentTarget.offsetHeight || 1;
		let next = before;
		const move = (e) => {
			next = Math.floor(before + (e.clientY - y) / (scale() * factor));
			replace(index, side, next, false, true);
		};
		const end = () => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", end);
			replace(index, side, next);
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", end);
	};
	return h(
		"div.fold-lines",
		{
			style: "grid-column:1 / -1",
			onKeyDown: (event) => {
				if (!selected() || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
				event.preventDefault();
				event.stopPropagation();
				const { index, side } = selected(),
					delta = event.key === "ArrowUp" ? -1 : 1;
				if (!value()[index]) {
					setSelected(null);
					return;
				}
				replace(index, side, event.shiftKey ? delta : value()[index][side] + delta, event.shiftKey);
			},
		},
		h(
			"div",
			{
				style: () => ({
					position: "relative",
					margin: "12px 36px",
					width: `${data().width * scale()}px`,
					height: `${data().height * scale()}px`,
					background: "#6ecae7",
					border: "2px solid black",
				}),
			},
			h(
				"svg",
				{ style: "position:absolute;inset:0;width:100%;height:100%;overflow:visible" },
				h(For, { each: value }, (line) =>
					h("line", {
						x1: 0,
						x2: () => data().width * scale(),
						y1: () => line[0] * scale(),
						y2: () => line[1] * scale(),
						stroke: "black",
						"stroke-width": 2,
					})
				)
			),
			// Create marker DOM inside each item owner so bindings survive updates to retained indices.
			h(For, { each: () => value().map((_, index) => index) }, (index) =>
				[0, 1].map((side) =>
					h(
						"button",
						{
							type: "button",
							title: `Fold ${index + 1}, ${side ? "right" : "left"} endpoint`,
							style: () => ({
								position: "absolute",
								top: `${value()[index][side] * scale() - 8}px`,
								left: side ? "calc(100% + 4px)" : "-34px",
								padding: "0 2px",
								height: "16px",
								fontSize: "10px",
							}),
							onPointerDown: (event) => start(event, index, side),
							onFocus: () => setSelected({ index, side }),
						},
						() => value()[index][side]
					)()
				)
			)
		),
		h(
			"button",
			{
				type: "button",
				onClick: () => {
					const last = value().at(-1) ?? [0, 0];
					edit([...value(), last.map((n) => n + 1)]);
				},
			},
			"add"
		),
		h(
			"button",
			{
				type: "button",
				onClick: () => {
					setSelected(null);
					edit(value().slice(0, -1));
				},
			},
			"remove"
		),
		h("button", { type: "button", onClick: () => zoom(0.1) }, "+"),
		h("button", { type: "button", onClick: () => zoom(-0.1) }, "−")
	);
}
