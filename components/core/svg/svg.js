// An imported SVG fits its drawing tree into a movable Frame box and edits its elements in place.
import { applyMatrix, groupMatrix, IDENTITY, innerOffset, invert, markBounds, matrixScale, multiply } from "@lp/sdk/geometry.js";
import { inputsOf, position } from "@lp/sdk/schema.js";
import { mountBox, moveXY } from "@lp/sdk/handles.js";
import { elementAt, elementAtPoint, moveElement, parseXML, serializeSvg, updateElement, walkSvgTree } from "@lp/sdk/svg.js";
import { pathPointAdapter, polygonPointAdapter } from "@lp/sdk/point-adapters.js";
import { mountPointEditor } from "@lp/sdk/point-editor.js";

const SAMPLE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#d46883"/><rect x="30" y="30" width="40" height="40" fill="#161616"/></svg>';
const parsedTrees = new Map();
function parsed(text) {
	if (parsedTrees.has(text)) return parsedTrees.get(text);
	const tree = parseXML(text);
	if (parsedTrees.size >= 12) parsedTrees.delete(parsedTrees.keys().next().value);
	parsedTrees.set(text, tree);
	return tree;
}

const storedTree = (data) => data?.tree && data.treeSource === (data.svg ?? SAMPLE) ? data.tree : null;
const treeFor = (fields, wired) => (!wired && storedTree(fields)) || parsed(String(fields.svg ?? ""));
export const icon = "./svg.svg";
export const schema = {
	svg: {
		kind: "string", default: SAMPLE, multiline: true,
		reconcile: (svg) => ({ tree: parsed(svg), treeSource: svg }),
		displayValue: (data) => {
			const tree = storedTree(data);
			return tree ? serializeSvg(tree) : undefined;
		},
	},
	...position(50),
	width: { kind: "number", default: 100, min: 0, group: "Transform" },
	rotation: { kind: "number", default: 0, group: "Transform" },
	tree: { kind: "object", default: null, hidden: true, input: false },
	treeSource: { kind: "string", default: "", hidden: true, input: false },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" }, height: { kind: "number" } };

function drawing(fields, wired) {
	const tree = treeFor(fields, wired);
	const { marks, viewBox, elements } = walkSvgTree(tree);
	const box = viewBox ?? { x: 0, y: 0, width: 100, height: 100 };
	const { x, y, width, rotation } = fields;
	const scale = width / box.width;
	const height = box.height * scale;
	const turn = groupMatrix({ x, y, rotation, originX: width / 2, originY: height / 2 });
	const matrix = multiply(turn, [scale, 0, 0, scale, -box.x * scale, -box.y * scale]);
	const bounds = markBounds({ type: "group", matrix: turn, marks: [{ type: "rect", x: 0, y: 0, width, height }] });
	return { marks, elements, tree, matrix, width, height, bounds };
}

export function transform(inputs, data, context = {}) {
	const { marks, height, matrix } = drawing({ ...data, ...inputs }, context.wired?.includes("svg"));
	return { height, marks: marks.length ? [{ type: "group", matrix, marks }] : [] };
}

const dimensions = ({ left, right, top, bottom }) => ({ left, top, width: right - left, height: bottom - top });
const sameAddress = (a, b) => a.length === b.length && a.every((part, index) => part === b[index]);

export function handle(inputs, data, _outputs, context = {}) {
	const { bounds } = drawing({ ...data, ...inputs }, context.wired?.includes("svg"));
	return {
		bounds,
		hit: ({ x, y }) => bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
		move: moveXY,
		mount: mountDrawing,
	};
}

const pointsOf = {
	path: {
		adapter: pathPointAdapter,
		read: (element) => element.attrs.d ?? "",
		write: (element, d) => d ? { ...element, attrs: { ...element.attrs, d } } : null,
	},
	polygon: {
		adapter: polygonPointAdapter,
		read: (element) => ({ points: element.attrs.points ?? "", closed: element.name === "polygon" }),
		write: (element, { points, closed }) => ({ ...element, name: closed ? "polygon" : "polyline", attrs: { ...element.attrs, points } }),
	},
};
pointsOf.polyline = pointsOf.polygon;

function mountDrawing(base) {
	let level = 0;
	let selected = null;
	const root = document.createElement("div");
	const elements = document.createElement("div");
	elements.className = "svg-elements";
	elements.tabIndex = -1;
	elements.setAttribute("aria-label", "Edit SVG elements");
	const outline = document.createElement("div");
	outline.className = "svg-element-selection";
	elements.append(outline);
	const readOnly = () => base.connected().includes("svg");
	const current = () => drawing(base.inputs(), readOnly());
	const shape = () => selected && current().elements.find(({ address }) => sameAddress(address, selected));
	const element = () => selected && elementAt(current().tree, selected);
	const points = () => pointsOf[element()?.name];
	const patchTree = (tree, source = base.inputs().svg) => ({ tree, treeSource: source });
	const mode = (next, focus = true) => {
		level = next;
		render();
		editor.show();
		if (focus && level === 1) elements.focus({ preventScroll: true });
	};
	const editor = mountPointEditor(base, {
		adapter: () => points()?.adapter ?? pathPointAdapter,
		geometry: () => points()?.read(element()) ?? "",
		fields: (geometry) => {
			const spec = points();
			return spec && selected ? patchTree(updateElement(current().tree, selected, (element) => spec.write(element, geometry))) : {};
		},
		matrix: () => multiply(current().matrix, shape()?.matrix ?? IDENTITY),
		readOnly,
		active: () => level === 2 && Boolean(points()),
		exit: () => mode(1),
	});
	const box = mountBox(base, {
		bounds: () => dimensions(current().bounds ?? { left: 0, top: 0, right: 0, bottom: 0 }),
		move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
		resize: (grip) => (origin, dx, dy) => {
			if (base.wired().includes("width")) return {};
			const { bounds, width } = drawing(origin, readOnly());
			if (!bounds || width <= 0) return {};
			const horizontal = grip.includes("e") ? 1 : grip.includes("w") ? -1 : 0;
			const vertical = grip.includes("s") ? 1 : grip.includes("n") ? -1 : 0;
			const [x, y] = [horizontal * (bounds.right - bounds.left), vertical * (bounds.bottom - bounds.top)];
			const square = x * x + y * y;
			return square ? { width: Math.max(1, width * (1 + (x * dx + y * dy) / square)) } : {};
		},
	});

	function pick(event) {
		const { matrix, tree } = current();
		const inverse = invert(matrix);
		const position = base.point(event.clientX, event.clientY);
		return inverse && elementAtPoint(tree, applyMatrix(inverse, position), 3 / (base.scale() * matrixScale(matrix)));
	}

	function render() {
		const locked = readOnly();
		if (locked) level = 0;
		else if (level === 2 && !points()) level = 1;
		box.hidden = level !== 0;
		elements.hidden = level !== 1;
		const item = shape();
		outline.hidden = !item;
		if (!item) return;
		const { left, top, right, bottom } = item.bounds;
		const { matrix } = current();
		const bounds = markBounds({ type: "group", matrix, marks: [{ type: "rect", x: left, y: top, width: right - left, height: bottom - top }] });
		const { width, height } = dimensions(bounds);
		Object.assign(outline.style, { left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${width}px`, height: `${height}px` });
	}

	box.addEventListener("dblclick", (event) => {
		if (readOnly()) return;
		event.stopPropagation();
		selected = pick(event)?.address ?? null;
		mode(1);
	});
	elements.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || readOnly()) return;
		event.stopPropagation();
		elements.focus({ preventScroll: true });
		selected = pick(event)?.address ?? null;
		render();
		if (!selected) return;
		const { tree, matrix } = current();
		const address = selected;
		base.drag(event, (origin, dx, dy) => patchTree(moveElement(tree, address, ...innerOffset(matrix, dx, dy)), origin.svg));
	});
	elements.addEventListener("dblclick", (event) => {
		event.stopPropagation();
		selected = pick(event)?.address ?? null;
		if (points()) mode(2);
	});
	elements.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.stopPropagation();
			event.preventDefault();
			selected = null;
			mode(0);
		} else if ((event.key === "Delete" || event.key === "Backspace") && selected) {
			event.stopPropagation();
			event.preventDefault();
			base.commit(patchTree(updateElement(current().tree, selected, () => null)), "delete SVG element");
			selected = null;
			render();
		}
	});
	base.track(render);
	root.append(box, elements, editor.root);
	return root;
}
