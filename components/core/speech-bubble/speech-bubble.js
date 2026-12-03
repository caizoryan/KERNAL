import { boxHandle } from "@lp/sdk/handles.js";
// A speech bubble: a rounded box at (x, y), width × height points, its corners rounded by
// cornerRadius (up to half the shorter side, which makes a circle or a pill), with a pointer, a
// triangle sticking out of one side (`direction`). The pointer's base is `pointerWidth` wide,
// centred `pointerAt` along that side (0–1, left to right or top to bottom); its tip is
// `pointerLength` out from the side, slid across the base by `pointerSkew` (-1 over the base's
// left/top end, 0 its middle, 1 its right/bottom end), so ±1 gives a right-angled tail. A base on
// a rounded corner meets the curve. One path mark, a single outline, so union and intersections
// read it as one shape. Its Handle is a box over the body.

export const id = "speech-bubble";
export const icon = "./speech-bubble.svg";

export const schema = {
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 200, min: 0, group: "transform" },
	height: { kind: "number", default: 120, min: 0, group: "transform" },
	cornerRadius: { kind: "number", default: 30, min: 0, group: "transform" },
	direction: { kind: "choice", options: ["down", "up", "left", "right"], default: "down", group: "pointer" },
	pointerAt: { kind: "number", default: 0.25, min: 0, max: 1, step: 0.01, group: "pointer" },
	pointerWidth: { kind: "number", default: 30, min: 0, group: "pointer" },
	pointerLength: { kind: "number", default: 40, group: "pointer" },
	pointerSkew: { kind: "number", default: -1, min: -1, max: 1, step: 0.01, group: "pointer" },
	strokeWeight: { kind: "number", default: 0, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: "black", group: "style" },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	cornerRadius: { kind: "number" },
	pointerAt: { kind: "number" },
	pointerWidth: { kind: "number" },
	pointerLength: { kind: "number" },
	pointerSkew: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	d: { kind: "string" },
};

export const transform = (wired, data) => {
	const inputs = { ...data, ...wired };
	const d = bubblePath({ ...inputs, direction: data.direction });
	return {
		d,
		marks: [{ type: "path", d, x: inputs.x, y: inputs.y, fill: inputs.fill, stroke: inputs.stroke, strokeWeight: inputs.strokeWeight, lineJoin: "miter" }],
	};
};

// The bubble's outline as an SVG path `d`, with its body's top-left corner at (0, 0), clockwise.
// It is drawn as if the pointer were on the bottom side of a W × H box, then turned into place.
export function bubblePath({ width = 0, height = 0, cornerRadius = 0, direction = "down", pointerAt = 0.5, pointerWidth = 0, pointerLength = 0, pointerSkew = 0 } = {}) {
	const w = Math.max(0, Number(width) || 0), h = Math.max(0, Number(height) || 0);
	const sideways = direction === "left" || direction === "right";
	const W = sideways ? h : w, H = sideways ? w : h;
	// Up and right run the drawn bottom side the other way, so along-side values are mirrored.
	const reversed = direction === "up" || direction === "right";
	const place = {
		down: (u, v) => [u, v],
		up: (u, v) => [w - u, h - v],
		right: (u, v) => [v, h - u],
		left: (u, v) => [w - v, u],
	}[direction] ?? ((u, v) => [u, v]);
	const r = Math.min(Math.max(0, Number(cornerRadius) || 0), W / 2, H / 2);
	const at = clamp(reversed ? 1 - (Number(pointerAt) || 0) : Number(pointerAt) || 0, 0, 1);
	const skew = clamp((reversed ? -1 : 1) * (Number(pointerSkew) || 0), -1, 1);
	const half = Math.min(Math.max(0, Number(pointerWidth) || 0), W) / 2;
	const centre = clamp(at * W, half, W - half);
	const a = centre - half, b = centre + half;
	const length = Number(pointerLength) || 0;

	const out = [];
	const fmt = (n) => String(Math.round(n * 1000) / 1000);
	const point = (u, v) => place(u, v).map(fmt).join(" ");
	let last;
	const move = (u, v) => { out.push(`M${point(u, v)}`); last = [u, v]; };
	const line = (u, v) => { if (!same(last, [u, v])) out.push(`L${point(u, v)}`); last = [u, v]; };
	const arc = (u, v) => { if (!same(last, [u, v])) out.push(`A${fmt(r)} ${fmt(r)} 0 0 1 ${point(u, v)}`); last = [u, v]; };

	// The bottom side's outline at u: on a corner's curve, or flat at H.
	const bottom = (u) => {
		if (u < r) return H - r + Math.sqrt(Math.max(0, r * r - (r - u) ** 2));
		if (u > W - r) return H - r + Math.sqrt(Math.max(0, r * r - (u - (W - r)) ** 2));
		return H;
	};
	// Walk the bottom side right to left, from where we are (u = from) to u = to.
	const along = (from, to) => {
		if (from > W - r && to < W - r) arc(W - r, H);
		if (from > r && to < r) { line(r, H); }
		if (to < r || to > W - r) arc(to, bottom(to));
		else line(to, H);
	};

	move(r, 0);
	line(W - r, 0);
	arc(W, r);
	line(W, H - r);
	if (half > 0 && length !== 0) {
		along(W, b);
		line(a + ((skew + 1) / 2) * (b - a), H + length);
		line(a, bottom(a));
		along(a, 0);
	} else along(W, 0);
	line(0, r);
	arc(r, 0);
	out.push("Z");
	return out.join("");
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const same = (p, q) => p && Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;

export const handle = (inputs, data) => boxHandle({ ...data, ...inputs });
