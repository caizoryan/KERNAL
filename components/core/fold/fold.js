// Fold a sheet along its lines and output the resulting letter and marks.
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./fold.svg";
export const schema = {
	lines: { kind: "array", default: [[8, 14], [14, 72]] },
	letter: { kind: "string", default: "" },
	...Object.fromEntries(Object.entries({ width: 80, height: 300, rotate: 0, x: 0, y: 0, strokeWeight: 2, bounding: 0 }).map(([key, value]) => [key, { kind: "number", default: value }])),
	fill: { kind: "colour", default: "white" },
	stroke: { kind: "colour", default: "black" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" }, lines: { kind: "array" }, letter: { kind: "object" } };

function mirror(point, [a, b]) {
	const dx = b.x - a.x, dy = b.y - a.y, d = dx * dx + dy * dy;
	if (!d) return { ...point };
	const u = (dx * dx - dy * dy) / d, v = 2 * dx * dy / d;
	return { x: u * (point.x - a.x) + v * (point.y - a.y) + a.x, y: v * (point.x - a.x) - u * (point.y - a.y) + a.y };
}

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const angle = p.rotate * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
	const point = (x, y) => ({ x: p.x + x * cos - y * sin, y: p.y + x * sin + y * cos });
	let lines = [...p.lines, [p.height, p.height]].map(([a, b]) => [point(0, a), point(p.width, b)]);
	const quads = [[point(0, 0), point(p.width, 0), lines[0][1], lines[0][0]]];
	while (lines.length > 1) {
		const crease = lines.shift();
		quads.push([crease[0], crease[1], lines[0][1], lines[0][0]].map((pt) => mirror(pt, crease)));
		lines = lines.map((line) => line.map((pt) => mirror(pt, crease)));
	}
	const points = quads.flat(), minX = Math.min(...points.map((pt) => pt.x)), minY = Math.min(...points.map((pt) => pt.y));
	const maxX = Math.max(...points.map((pt) => pt.x)), maxY = Math.max(...points.map((pt) => pt.y));
	const marks = quads.map((quad) => ({ type: "quad", lineJoin: "round", points: quad.map((pt) => ({ x: pt.x + p.x - minX, y: pt.y + p.y - minY })), fill: p.fill, stroke: p.stroke, strokeWeight: p.strokeWeight }));
	if (p.bounding) marks.push({ type: "rect", x: p.x, y: p.y, width: maxX - minX, height: maxY - minY, fill: "#fff0", stroke: "black", strokeWeight: 1 });
	return { marks, lines: structuredClone(p.lines), letter: { letter: p.letter, width: p.width, height: p.height, lines: structuredClone(p.lines), rotate: p.rotate } };
}

export const displayHeight = 250;
export function display({ inputs, wired, edit, track }) {
	const root = document.createElement("div");
	root.style.cssText = "overflow:auto;height:100%;padding:8px";
	track(() => {
		root.replaceChildren();
		const p = inputs(), locked = wired().includes("lines");
		p.lines.forEach((line, index) => {
			const row = document.createElement("div");
			row.style.cssText = "display:flex;gap:4px;align-items:center";
			for (let side = 0; side < 2; side++) {
				const field = document.createElement("input");
				field.type = "number";
				field.value = line[side];
				field.disabled = locked;
				field.setAttribute("aria-label", `Fold ${index + 1} ${side ? "right" : "left"}`);
				field.style.width = "70px";
				field.addEventListener("change", () => {
					const lines = inputs().lines.map((item) => [...item]);
					lines[index][side] = Number(field.value);
					edit({ lines });
				});
				row.append(field);
			}
			root.append(row);
		});
		for (const [label, change] of [["Add fold", (lines) => [...lines, (lines.at(-1) ?? [0, 0]).map((n) => n + 1)]], ["Remove fold", (lines) => lines.slice(0, -1)]]) {
			const button = document.createElement("button");
			button.textContent = label;
			button.disabled = locked;
			button.addEventListener("click", () => edit({ lines: change(inputs().lines) }));
			root.append(button);
		}
	});
	return root;
}
