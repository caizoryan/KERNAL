// A pasted SVG drawn as vector marks: the `svg` source read into path, rect, circle, line and
// polygon marks (core/svg-marks.js), its viewBox fitted to a box whose top-left (before turning)
// is at (x, y), `width` points wide (its height follows the viewBox's aspect), turned `rotation`
// degrees about its centre. Strokes scale with it, as in SVG.

import { applyMatrix, drag, groupMatrix, innerOffset, IDENTITY, matrixScale, mountBox, mountDots, moveXY, multiply } from "../core/handles.js";
import { marksOfTree, parseXML, rootSvg, serializeXML, viewBoxOf } from "../core/svg-marks.js";
import { elementAt, insertElement, moveElement, newPathElement, removeElement, renameElement, setAttrs, styleOf, svgElements } from "../core/svg-tree.js";
import { pathAnchors } from "../core/path-edit.js";
import { formatPoints, parsePoints } from "../core/polygon-edit.js";
import { mountPointEditor } from "../core/point-editor.js";

export const id = "svg";
export const icon = "./icons/svg.svg";

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#d46883"/><rect x="30" y="30" width="40" height="40" fill="#161616"/></svg>`;

export const schema = {
	svg: { kind: "string", default: SAMPLE, multiline: true },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 100, min: 0, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
	// The drawing as a parsed element tree (ADR 0033), and the `svg` text it was made from. The text is
	// an import: when `svg` is no longer `treeOf` it was typed or wired, and is parsed afresh.
	tree: { kind: "object", default: null, hidden: true },
	treeOf: { kind: "string", default: "", hidden: true },
};

export const inputs = {
	svg: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	rotation: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	height: { kind: "number" },
};

// The last source parsed and the last tree read, kept so moving, scaling and turning (and the
// Handle) don't parse or walk again.
let last = { source: null, tree: null };
const parsed = (source) => {
	if (last.source !== source) last = { source, tree: parseXML(source) };
	return last.tree;
};
let lastRead = { tree: null, read: null };
const readTree = (tree) => {
	if (lastRead.tree !== tree) lastRead = { tree, read: marksOfTree(tree) };
	return lastRead.read;
};

// The tree to draw and edit: the node's own (hand edits) while the text is the one it was written
// as, else the text parsed (it was typed, pasted or wired in: an import, ADR 0033).
export function treeFor(text, data, wired = false) {
	return !wired && data?.tree && data.treeOf === text ? data.tree : parsed(text);
}

export const transform = (inputs, data = {}, ctx = {}) => {
	const text = String(inputs.svg ?? "");
	const { marks, viewBox } = readTree(treeFor(text, data, ctx.wired?.includes("svg")));
	const { width, x, y, rotation = 0 } = inputs;
	const aspect = viewBox ? viewBox.height / viewBox.width : 1;
	const height = width * aspect;
	if (!viewBox || !marks.length) return { height, handle: handle(inputs, aspect), marks: [] };
	// The viewBox mapped onto the box: one scale keeps its aspect, as the box already does.
	const s = width / viewBox.width;
	return {
		height,
		handle: handle(inputs, aspect),
		marks: [{ type: "group", x, y, rotation, originX: width / 2, originY: height / 2, marks: [{ type: "group", matrix: [s, 0, 0, s, -viewBox.x * s, -viewBox.y * s], marks }] }],
	};
};

// The matrix carrying the drawing's own units (its viewBox) to the Frame's points: the viewBox
// fitted to the box, then turned about the box's centre and moved, as the marks are.
export function placementMatrix({ x = 0, y = 0, width = 0, rotation = 0 }, viewBox) {
	const s = width / viewBox.width;
	const height = width * (viewBox.height / viewBox.width);
	return multiply(groupMatrix({ x, y, rotation, originX: width / 2, originY: height / 2 }), [s, 0, 0, s, -viewBox.x * s, -viewBox.y * s]);
}

// The address of the root <svg> in a tree (the #root's child, else deeper), or null.
export function rootAddress(tree) {
	const root = rootSvg(tree);
	const walk = (el, address) => {
		if (el === root) return address;
		for (let i = 0; i < el.children.length; i++) {
			const found = walk(el.children[i], [...address, i]);
			if (found) return found;
		}
		return null;
	};
	return root ? walk(tree, []) : null;
}

// Where a new path goes: the end of the root <svg>. Returns the new tree and the element's address.
export function withNewPath(tree, d, style) {
	const root = rootAddress(tree);
	if (!root) return null;
	const parent = elementAt(tree, root);
	return { tree: insertElement(tree, root, undefined, newPathElement(d, style)), address: [...root, parent.children.length] };
}

// The paint a new path gets: the last selected element's, else a black 1pt stroke and no fill.
export function newPathStyle(tree, address) {
	if (!address || !elementAt(tree, address)) return { stroke: "black", "stroke-width": "1", fill: "none" };
	const { fill, stroke, "stroke-width": width } = styleOf(tree, address);
	return { fill, stroke, "stroke-width": width };
}

// The element's geometry as the point editor holds it: a path's `d`, or a polygon's / polyline's points.
export const geometryOf = (el) => (el?.name === "path" ? String(el.attrs.d ?? "") : parsePoints(el?.attrs.points ?? ""));
export const editableName = (name) => name === "path" || name === "polygon" || name === "polyline";

// The tree with a new geometry written to the element at `address`; `closed` (a polyline joining up,
// or a polygon cut open) renames it. A path left with no anchors is removed (null address back).
export function writeGeometry(tree, address, geometry, change) {
	const el = elementAt(tree, address);
	if (!el) return tree;
	if (el.name === "path") return pathAnchors(geometry).length ? setAttrs(tree, address, { d: geometry }) : removeElement(tree, address);
	const next = setAttrs(tree, address, { points: formatPoints(geometry) });
	return change && "closed" in change ? renameElement(next, address, change.closed ? "polygon" : "polyline") : next;
}

// The SVG's aspect ratio (height ÷ width): its viewBox's, else its width and height attributes',
// else square.
export function svgAspect(svg) {
	const root = rootSvg(parsed(String(svg ?? "")));
	if (!root) return 1;
	const viewBox = viewBoxOf(root);
	return viewBox.height / viewBox.width;
}

const turn = ({ x, y }, degrees) => {
	const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
	return { x: x * cos - y * sin, y: x * sin + y * cos };
};

// The box's centre, and a point given as fractions of the box (0–1 across, 0–1 down) carried
// through the turn, in the Frame's points.
const centreOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });
const boxPoint = (fields, fx, fy) => {
	const centre = centreOf(fields);
	const at = turn({ x: (fx - 0.5) * fields.width, y: (fy - 0.5) * fields.height }, fields.rotation ?? 0);
	return { x: centre.x + at.x, y: centre.y + at.y };
};

// Whether a point in the Frame's points is on the (turned) box.
export function onBox(fields, point) {
	const centre = centreOf(fields);
	const local = turn({ x: point.x - centre.x, y: point.y - centre.y }, -(fields.rotation ?? 0));
	return Math.abs(local.x) <= fields.width / 2 && Math.abs(local.y) <= fields.height / 2;
}

const GRIP_AT = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

// Dragging a grip scales the box, aspect kept: the drag (turned into the box's own axes) is read
// along the line from the opposite grip to this one, and the opposite grip stays where it is.
// `fields` is { x, y, width, height, rotation }; only `width` and, to hold the anchor, `x`/`y` are
// edited. With `x` or `y` wired it scales from its top-left instead. A wired `width` edits nothing.
export function scaledSvg(fields, grip, dx, dy, wired) {
	if (wired.includes("width") || !fields.width) return {};
	const [fx, fy] = GRIP_AT[grip];
	const [ax, ay] = [1 - fx, 1 - fy];
	const reach = { x: (fx - ax) * fields.width, y: (fy - ay) * fields.height };
	const drawn = turn({ x: dx, y: dy }, -(fields.rotation ?? 0));
	const ratio = Math.max(0.01, 1 + (reach.x * drawn.x + reach.y * drawn.y) / (reach.x ** 2 + reach.y ** 2));
	const width = fields.width * ratio;
	if (wired.includes("x") || wired.includes("y")) return { width };
	const height = fields.height * ratio;
	const anchor = boxPoint(fields, ax, ay);
	const offset = turn({ x: (ax - 0.5) * width, y: (ay - 0.5) * height }, fields.rotation ?? 0);
	return { width, x: anchor.x - offset.x - width / 2, y: anchor.y - offset.y - height / 2 };
}

// Dragging the rotate dot turns the box about its centre by the angle the drag sweeps around it
// from `start`, kept within ±180°. The centre doesn't depend on `rotation`, so `x`/`y` stay put.
export function turnedSvg(fields, start, dx, dy, wired) {
	if (wired.includes("rotation")) return {};
	const centre = centreOf(fields);
	const swept = Math.atan2(start.y + dy - centre.y, start.x + dx - centre.x) - Math.atan2(start.y - centre.y, start.x - centre.x);
	const turned = ((((swept * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
	return { rotation: (fields.rotation ?? 0) + turned };
}

// The rotate dot sits this many client pixels above the box's top edge, whatever the zoom.
const ROTATE_GAP = 20;

// The Handle (ADR 0008, 0033; movable, ADR 0012), in three levels like Entering a group:
//   1. selected: a box turned with the SVG. Its body moves `x`/`y`, its edges and corners scale it
//      (aspect kept), and a dot above it turns `rotation`.
//   2. entered (double-click): each SVG element is outlined faintly. Click selects one, drag moves it,
//      Delete removes it, arrows nudge it, P draws a new path. Escape goes back to 1.
//   3. point editing (double-click a path, polygon or polyline): core/point-editor.js on that element,
//      its pointer mapped through the element's matrix and the node's placement. Escape goes back to 2.
// Wired fields are left alone; with `svg` wired, levels 2 and 3 only look.
const handle = (inputs, aspect) => ({
	hit: (point) => onBox({ ...inputs, rotation: inputs.rotation ?? 0, height: inputs.width * aspect }, point),
	move: moveXY,
	mount(ctx) {
		const { wired } = ctx;
		const tree = () => treeFor(String(ctx.inputs().svg ?? ""), ctx.data(), wired().includes("svg"));
		const viewBox = () => {
			const root = rootSvg(tree());
			return root ? viewBoxOf(root) : null;
		};
		const current = () => {
			const fields = ctx.inputs();
			const box = viewBox();
			return { ...fields, rotation: fields.rotation ?? 0, height: fields.width * (box ? box.height / box.width : 1) };
		};
		const readOnly = () => wired().includes("svg");
		const placement = () => {
			const box = viewBox();
			return box ? placementMatrix(current(), box) : IDENTITY;
		};
		// A new tree written back as the node's data and, as text, its `svg` (the Inspector shows it).
		const writeTree = (next, live = false) => {
			if (readOnly()) return;
			const text = serializeXML(next);
			ctx.edit({ tree: next, svg: text, treeOf: text }, live);
		};

		let level = 1;
		let picked = null; // the selected element's address, at level 2
		let lastPicked = null; // the paint a new path takes
		let editor = null;
		const dragging = new Set();
		ctx.cleanup(() => [...dragging].forEach((stop) => stop()));

		const root = document.createElement("div");
		root.className = "svg-handle level-1";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				active: () => level === 1,
				resize: (grip) => (origin, dx, dy) => scaledSvg(origin, grip, dx, dy, wired()),
			},
		);
		box.style.transformOrigin = "50% 50%";
		ctx.track(() => (box.style.transform = `rotate(${current().rotation}deg)`));
		const rotateAt = (fields) => {
			const top = boxPoint(fields, 0.5, 0);
			const out = turn({ x: 0, y: -ROTATE_GAP / ctx.scale() }, fields.rotation);
			return { x: top.x + out.x, y: top.y + out.y };
		};
		const rotate = mountDots(
			{ ...ctx, current },
			{ dots: () => [{ key: "rotate", ...rotateAt(current()), fields: (origin, dx, dy) => turnedSvg(origin, rotateAt(origin), dx, dy, wired()) }] },
		);

		// Level 2: a catcher over the box (empty space deselects) and an outline per SVG element.
		const layer = document.createElement("div");
		layer.className = "svg-elements";
		const catcher = document.createElement("div");
		catcher.className = "svg-catcher";
		catcher.style.transformOrigin = "50% 50%";
		catcher.addEventListener("pointerdown", (event) => {
			if (event.button !== 0) return;
			event.stopPropagation();
			picked = null;
			render();
		});
		catcher.addEventListener("dblclick", (event) => event.stopPropagation());
		const outlines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		outlines.setAttribute("class", "svg-outlines");
		layer.append(catcher, outlines);
		const polygons = new Map();
		const keyOf = (address) => address.join(".");

		const setLevel = (next) => {
			if (next !== 3 && editor) (editor.api.destroy(), (editor = null));
			level = next;
			root.className = `svg-handle level-${level}${readOnly() ? " readonly" : ""}`;
			render();
		};

		const render = () => {
			root.classList.toggle("readonly", readOnly());
			if (level === 3 && !editor) level = 2;
			if (level !== 2) {
				layer.remove();
				return;
			}
			if (!layer.isConnected) root.append(layer);
			const { x, y, width, height, rotation } = current();
			Object.assign(catcher.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, transform: `rotate(${rotation}deg)` });
			const m = placement();
			const pad = 3 / (ctx.scale() * matrixScale(m));
			const seen = new Set();
			for (const { address, name, bounds } of svgElements(tree())) {
				const key = keyOf(address);
				seen.add(key);
				let polygon = polygons.get(key);
				if (!polygon) {
					polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
					polygon.addEventListener("pointerdown", (event) => elementDown(event, polygon.address));
					polygon.addEventListener("dblclick", (event) => (event.stopPropagation(), enterPoints(polygon.address, polygon.elementName)));
					polygons.set(key, polygon);
					outlines.append(polygon);
				}
				polygon.address = address;
				polygon.elementName = name;
				const corners = [[bounds.left - pad, bounds.top - pad], [bounds.right + pad, bounds.top - pad], [bounds.right + pad, bounds.bottom + pad], [bounds.left - pad, bounds.bottom + pad]];
				polygon.setAttribute("points", corners.map(([cx, cy]) => { const p = applyMatrix(m, { x: cx, y: cy }); return `${p.x},${p.y}`; }).join(" "));
				polygon.setAttribute("class", `svg-element${picked && keyOf(picked) === key ? " selected" : ""}`);
			}
			for (const [key, polygon] of polygons) if (!seen.has(key)) (polygon.remove(), polygons.delete(key));
			// Paint order: the topmost element is the last polygon, as it is in the drawing.
		};

		// Click selects, drag moves (root units: the pointer's offset taken through the placement).
		const elementDown = (event, address) => {
			if (event.button !== 0 || level !== 2) return;
			picked = address;
			lastPicked = address;
			render();
			if (readOnly()) return (event.preventDefault(), event.stopPropagation());
			const m = placement();
			drag(
				event,
				{ current: tree, point: ctx.point, edit: (fields, live) => writeTree(fields.tree, live), dragging },
				(origin, dx, dy) => {
					const [rx, ry] = innerOffset(m, dx, dy);
					return { tree: moveElement(origin, address, rx, ry) };
				},
			);
		};

		// Level 3 on the element at `address` (or, `fresh`, on a new path the pen draws: it joins the
		// tree with its first click).
		const enterPoints = (address, name, fresh = false) => {
			if (!fresh && (!editableName(name) || level !== 2)) return;
			const state = { address: fresh ? null : address };
			const kind = fresh || name === "path" ? "path" : "poly";
			let base = null; // the tree as a gesture began, so its live writes all build on the same ground
			let memo = null;
			const matrixFor = () => {
				const t = tree();
				const fields = current();
				const key = JSON.stringify([fields.x, fields.y, fields.width, fields.rotation, state.address]);
				if (memo?.t === t && memo.key === key) return memo.matrix;
				const box = viewBox();
				const found = state.address && svgElements(t).find((entry) => keyOf(entry.address) === keyOf(state.address));
				memo = { t, key, matrix: box ? multiply(placementMatrix(fields, box), found ? found.matrix : IDENTITY) : IDENTITY };
				return memo.matrix;
			};
			editor = mountPointEditor(ctx, {
				kind,
				closed: () => !!state.address && elementAt(tree(), state.address)?.name === "polygon",
				get: () => (state.address ? geometryOf(elementAt(tree(), state.address)) : ""),
				set: (geometry, live, change) => {
					if (readOnly()) return;
					base ??= tree();
					let next;
					if (!state.address || !elementAt(base, state.address)) {
						const added = withNewPath(base, geometry, newPathStyle(base, lastPicked));
						if (!added) return;
						state.address = added.address;
						next = added.tree;
					} else next = writeGeometry(base, state.address, geometry, change);
					if (!live) base = null;
					writeTree(next, live);
					// A path left with no points is gone from the tree: back to level 2.
					if (!live && !elementAt(next, state.address)) (picked = null, setLevel(2));
				},
				toFrame: (p) => applyMatrix(matrixFor(), p),
				readOnly,
				pen: fresh,
				exitWithPen: fresh,
				onExit: () => {
					picked = state.address && elementAt(tree(), state.address) ? state.address : null;
					if (picked) lastPicked = picked;
					setLevel(2);
				},
			});
			level = 3;
			root.className = `svg-handle level-3${readOnly() ? " readonly" : ""}`;
			root.append(editor);
			render();
		};

		// Keys at levels 1 and 2 (level 3 belongs to the point editor, which registers after this).
		const onKey = (event) => {
			if (level === 1 || level === 3 || event.target?.closest?.("input, textarea, select, [contenteditable]")) return;
			const eat = () => (event.preventDefault(), event.stopImmediatePropagation());
			if (event.key === "Escape") {
				eat();
				picked = null;
				setLevel(1);
				return;
			}
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			// Entered, Delete is for elements, never the node itself.
			if (event.key === "Delete" || event.key === "Backspace") {
				eat();
				if (picked && !readOnly()) {
					writeTree(removeElement(tree(), picked));
					picked = null;
					render();
				}
				return;
			}
			if (readOnly()) return;
			if (event.key.toLowerCase() === "p" && viewBox()) {
				eat();
				enterPoints(null, "path", true);
			} else if (picked && event.key.startsWith("Arrow")) {
				eat();
				const n = event.shiftKey ? 10 : 1;
				const [dx, dy] = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[event.key] ?? [0, 0];
				const [rx, ry] = innerOffset(placement(), dx, dy);
				writeTree(moveElement(tree(), picked, rx, ry));
			}
		};
		addEventListener("keydown", onKey, true);
		ctx.cleanup(() => removeEventListener("keydown", onKey, true));

		box.addEventListener("dblclick", (event) => (event.stopPropagation(), level === 1 && setLevel(2)));
		root.append(box, rotate);
		ctx.track(() => {
			current();
			tree();
			render();
		});
		return root;
	},
});

