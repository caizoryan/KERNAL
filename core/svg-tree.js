// Editing an SVG element tree (from `parseXML` in core/svg-marks.js) by hand. DOM-free and
// immutable: every edit returns a new tree sharing the subtrees it did not touch. An element's
// address is the array of child indices leading to it from the `#root` (e.g. [0, 2]).

import { SHAPES, CONTAINERS, INHERITED, DEFAULTS, parseTransform, ownStyle, shapeMark, markStyle, styleContext } from "./svg-marks.js";
import { multiply, applyMatrix, invert, IDENTITY, markBounds } from "./handles.js";

const length = (value) => {
	const n = parseFloat(value);
	return Number.isFinite(n) && !String(value).trim().endsWith("%") ? n : 0;
};

export function elementAt(tree, address) {
	if (!Array.isArray(address)) return null;
	let el = tree;
	for (const i of address) {
		el = el?.children?.[i];
		if (!el) return null;
	}
	return el;
}

// The matrix an element's own transform (and a nested svg's x/y) adds to its parent's coordinates.
function ownMatrix(el, ctx) {
	let m = parseTransform(el.attrs.transform) ?? IDENTITY;
	if (el.name === "svg" && el !== ctx.root) {
		const [x, y] = [length(el.attrs.x), length(el.attrs.y)];
		if (x || y) m = multiply(m, [1, 0, 0, 1, x, y]);
	}
	return m;
}

const cornersOf = ({ left, top, right, bottom }) => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];

// The drawable shape elements in paint order: { address, name, matrix, bounds }. `matrix` carries the
// element's own coordinates to the root's user units; `bounds` is its box there.
export function svgElements(tree) {
	const ctx = styleContext(tree);
	if (!ctx.root) return [];
	const rootAddress = [];
	const locate = (el, address) => {
		if (el === ctx.root) return address;
		for (let i = 0; i < el.children.length; i++) {
			const found = locate(el.children[i], [...address, i]);
			if (found) return found;
		}
		return null;
	};
	const start = locate(tree, rootAddress);
	const out = [];
	const walk = (el, address, inherited, parent) => {
		const own = ownStyle(el, ctx.sheet);
		if (own.display === "none") return;
		const style = { ...inherited };
		for (const key of INHERITED) if (own[key] !== undefined && own[key] !== "inherit") style[key] = own[key];
		if (own.visibility !== undefined) style.visibility = own.visibility;
		if (Number.parseFloat(own.opacity ?? "1") === 0) return;
		const matrix = multiply(parent, ownMatrix(el, ctx));
		if (SHAPES.has(el.name)) {
			if (style.visibility === "hidden" || style.visibility === "collapse") return;
			const made = shapeMark(el, style);
			if (!made) return;
			const paint = markStyle(style, el.name === "line" ? { fills: false } : undefined).style;
			if (paint.fill == null && paint.stroke == null) return;
			const box = markBounds(made[0]);
			if (!box) return;
			const moved = cornersOf(box).map((p) => applyMatrix(matrix, p));
			const xs = moved.map((p) => p.x);
			const ys = moved.map((p) => p.y);
			out.push({ address, name: el.name, matrix, bounds: { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) } });
		} else if (CONTAINERS.has(el.name)) el.children.forEach((child, i) => walk(child, [...address, i], style, matrix));
	};
	walk(ctx.root, start, DEFAULTS, IDENTITY);
	return out;
}

// The topmost shape element whose box (grown by `tolerance`) holds the point, as its address, or null.
export function elementAtPoint(tree, { x, y }, tolerance = 0) {
	const all = svgElements(tree);
	for (let i = all.length - 1; i >= 0; i--) {
		const { left, top, right, bottom } = all[i].bounds;
		if (x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance) return all[i].address;
	}
	return null;
}

// A copy of the tree with the element at `address` replaced by fn(element); null from fn removes it.
function updateAt(tree, address, fn) {
	if (!address.length) return fn(tree);
	const [i, ...rest] = address;
	const child = tree.children[i];
	if (!child) return tree;
	const next = updateAt(child, rest, fn);
	const children = [...tree.children];
	if (next === null) children.splice(i, 1);
	else children[i] = next;
	return { ...tree, children };
}

export function setAttrs(tree, address, attrs) {
	return updateAt(tree, address, (el) => {
		const next = { ...el.attrs };
		for (const [key, value] of Object.entries(attrs)) {
			if (value === undefined) delete next[key];
			else next[key] = String(value);
		}
		return { ...el, attrs: next };
	});
}

// The element at `address` renamed (a polyline closing into a polygon, or back); attributes kept.
export function renameElement(tree, address, name) {
	return updateAt(tree, address, (el) => ({ ...el, name }));
}

export function removeElement(tree, address) {
	return address.length ? updateAt(tree, address, () => null) : tree;
}

export function insertElement(tree, parentAddress, index, element) {
	return updateAt(tree, parentAddress, (parent) => {
		const children = [...parent.children];
		children.splice(index ?? children.length, 0, element);
		return { ...parent, children };
	});
}

// The matrix from the coordinates the element at `address` lives in (its parent's) to root user units.
function parentMatrix(tree, address) {
	const ctx = styleContext(tree);
	let m = IDENTITY;
	let el = tree;
	for (const i of address.slice(0, -1)) {
		el = el.children[i];
		if (!el) break;
		m = multiply(m, ownMatrix(el, ctx));
	}
	return m;
}

const clean = (n) => String(+n.toFixed(6));

// The element moved by (dx, dy) root user units: a translate prepended to its transform, taken
// through the inverse of its parent's matrix so it lands exactly there however the parent is scaled or turned.
export function moveElement(tree, address, dx, dy) {
	if (!address.length) return tree;
	const m = parentMatrix(tree, address);
	const inverse = invert([m[0], m[1], m[2], m[3], 0, 0]);
	if (!inverse) return tree;
	const { x: tx, y: ty } = applyMatrix(inverse, { x: dx, y: dy });
	return updateAt(tree, address, (el) => {
		const current = el.attrs.transform ?? "";
		const lead = current.match(/^\s*translate\s*\(([^)]*)\)\s*([\s\S]*)$/i);
		let transform;
		if (lead) {
			const [x = 0, y = 0] = (lead[1].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
			transform = `translate(${clean(x + tx)} ${clean(y + ty)})${lead[2] ? " " + lead[2] : ""}`;
		} else transform = `translate(${clean(tx)} ${clean(ty)})${current.trim() ? " " + current.trim() : ""}`;
		return { ...el, attrs: { ...el.attrs, transform } };
	});
}

// { fill, stroke, "stroke-width" } as they resolve on the element at `address`.
export function styleOf(tree, address) {
	const ctx = styleContext(tree);
	const style = { ...DEFAULTS };
	let el = tree;
	for (const i of address) {
		el = el?.children?.[i];
		if (!el) break;
		if (el.name === "#root") continue;
		const own = ownStyle(el, ctx.sheet);
		for (const key of INHERITED) if (own[key] !== undefined && own[key] !== "inherit") style[key] = own[key];
	}
	return { fill: style.fill, stroke: style.stroke, "stroke-width": style["stroke-width"] };
}

export const newPathElement = (d, style = {}) => ({ name: "path", attrs: { d, ...style }, children: [], text: "" });
