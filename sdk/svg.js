// Imported SVG trees for Core SVG: one walk for marks, selectable elements, and normalized text.
import { IDENTITY, multiply, translation, markBounds, invert, applyMatrix } from "./geometry.js";
import { parsePoints } from "./polygon-points.js";

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const CONTAINERS = new Set(["svg", "g", "a", "switch"]);
const INHERITED = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "fill-rule", "fill-opacity", "stroke-opacity"];
const STYLED = [...INHERITED, "opacity", "display", "visibility"];

// --- XML ------------------------------------------------------------------------------------

// The element tree: { name, attrs, children, text }. Comments, processing instructions, doctypes
// and CDATA markers are skipped (CDATA's text is kept, for <style>). Namespace prefixes are dropped
// (`xlink:href` reads as `href`, `svg:path` as `path`).
export function parseXML(source) {
	const root = { name: "#root", attrs: {}, children: [], text: "" };
	const stack = [root];
	const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
	for (const [, cdata, close, open, attrs, selfClose, text] of String(source).matchAll(re)) {
		const top = stack.at(-1);
		if (cdata !== undefined) top.text += cdata;
		else if (text !== undefined) top.text += decode(text);
		else if (close !== undefined) {
			const name = local(close);
			const at = stack.findLastIndex((el) => el.name === name);
			if (at > 0) stack.length = at;
		} else if (open !== undefined) {
			const el = { name: local(open), attrs: parseAttrs(attrs), children: [], text: "" };
			top.children.push(el);
			if (!selfClose) stack.push(el);
		}
	}
	return root;
}

const local = (name) => name.slice(name.indexOf(":") + 1);

function parseAttrs(text) {
	return Object.fromEntries([...text.matchAll(/([^\s=]+)\s*=\s*(["'])([\s\S]*?)\2/g)].map(([, name, , value]) => [local(name), decode(value)]));
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, code) => {
	if (code[0] !== "#") return Object.hasOwn(ENTITIES, code) ? ENTITIES[code] : all;
	const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
	return point <= 0x10ffff ? String.fromCodePoint(point) : all;
});

// --- Styles ---------------------------------------------------------------------------------

// `prop: value; …` as an object.
const declarations = (text) =>
	Object.fromEntries(
		String(text ?? "")
			.split(";")
			.map((part) => part.split(":"))
			.filter((pair) => pair.length >= 2)
			.map(([key, ...value]) => [key.trim().toLowerCase(), value.join(":").replace(/!important/i, "").trim()]),
	);

// A <style> sheet's rules with simple selectors (tag, .class, #id, or a tag with classes), in order.
// Rules inside @-blocks and selectors with combinators are skipped.
function parseSheet(text) {
	const rules = [];
	const css = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
	for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
		const props = declarations(body);
		for (const selector of selectors.split(",").map((s) => s.trim())) {
			const m = selector.match(/^([a-z][\w-]*)?((?:[.#][\w-]+)*)$/i);
			if (!m || !selector) continue;
			const parts = [...m[2].matchAll(/([.#])([\w-]+)/g)];
			const classes = parts.filter((part) => part[1] === ".").map((part) => part[2]);
			const ids = parts.filter((part) => part[1] === "#").map((part) => part[2]);
			rules.push({ tag: m[1], classes, ids, specificity: ids.length * 10000 + classes.length * 100 + Number(Boolean(m[1])), props });
		}
	}
	return rules.sort((a, b) => a.specificity - b.specificity);
}

const matches = (rule, el) => {
	if (rule.tag && rule.tag !== el.name) return false;
	if (!rule.ids.every((id) => id === el.attrs.id)) return false;
	const classes = (el.attrs.class ?? "").split(/\s+/);
	return rule.classes.every((c) => classes.includes(c));
};

// An element's own styles: presentation attributes, then the sheet, then its `style` attribute.
function ownStyle(el, sheet) {
	const style = {};
	for (const key of STYLED) if (el.attrs[key] !== undefined) style[key] = el.attrs[key].trim();
	for (const rule of sheet) if (matches(rule, el)) Object.assign(style, pick(rule.props));
	Object.assign(style, pick(declarations(el.attrs.style)));
	return style;
}
const pick = (props) => Object.fromEntries(Object.entries(props).filter(([key]) => STYLED.includes(key)));

// --- Numbers and transforms -----------------------------------------------------------------

const numbers = (text) => (String(text ?? "").match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const length = (value, fallback = 0) => {
	const n = parseFloat(value);
	return Number.isFinite(n) && !String(value).trim().endsWith("%") ? n : fallback;
};

// A `transform` attribute as one affine matrix [a, b, c, d, e, f], or null when it is the identity
// or missing.
export function parseTransform(text) {
	let m = IDENTITY;
	for (const [, name, args] of String(text ?? "").matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi)) {
		const n = numbers(args);
		const rad = ((n[0] ?? 0) * Math.PI) / 180;
		const step = {
			matrix: () => (n.length >= 6 ? n.slice(0, 6) : IDENTITY),
			translate: () => [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0],
			scale: () => [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0],
			rotate: () => {
				const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
				const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
				return multiply(multiply([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
			},
			skewx: () => [1, 0, Math.tan(rad), 1, 0, 0],
			skewy: () => [1, Math.tan(rad), 0, 1, 0, 0],
		}[name.toLowerCase()]();
		m = multiply(m, step);
	}
	return m.every((v, i) => v === IDENTITY[i]) ? null : m;
}

// --- Marks ----------------------------------------------------------------------------------

const DEFAULTS = { fill: "black", stroke: "none", "stroke-width": "1", "fill-rule": "nonzero", "fill-opacity": "1", "stroke-opacity": "1" };

// A paint value as a colour, or null for none. currentColor and paint servers fall back to black.
const paintOf = (value) => {
	const v = String(value ?? "none").trim();
	if (v === "none" || v === "transparent") return null;
	if (/^currentcolor$/i.test(v) || v.startsWith("url(")) return v.match(/\)\s*(.+)$/)?.[1]?.trim() ?? "black";
	return v;
};

// The style fields a mark carries, from its resolved style.
function markStyle(style, { fills = true } = {}) {
	let fill = fills ? paintOf(style.fill) : null;
	let stroke = paintOf(style.stroke);
	const strokeWeight = length(style["stroke-width"], 1);
	if (!(strokeWeight > 0)) stroke = null;
	const fillOpacity = Math.min(1, Math.max(0, length(style["fill-opacity"], 1)));
	const strokeOpacity = Math.min(1, Math.max(0, length(style["stroke-opacity"], 1)));
	if (fillOpacity === 0) fill = null;
	if (strokeOpacity === 0) stroke = null;
	const out = { fill, stroke, strokeWeight };
	if (style["stroke-linecap"]) out.lineCap = style["stroke-linecap"];
	if (style["stroke-linejoin"] && ["miter", "round", "bevel"].includes(style["stroke-linejoin"])) out.lineJoin = style["stroke-linejoin"];
	const dashes = style["stroke-dasharray"] && style["stroke-dasharray"] !== "none" ? numbers(style["stroke-dasharray"]) : [];
	if (dashes.length && dashes.some((n) => n > 0)) out.strokeStyle = dashes.length % 2 ? [...dashes, ...dashes] : dashes;
	if (fill != null && style["fill-rule"] === "evenodd") out.fillRule = "evenodd";
	// One painted part with its own opacity: fold it into the mark's.
	const partOpacity = fill != null && stroke == null ? fillOpacity : stroke != null && fill == null ? strokeOpacity : Math.max(fillOpacity, strokeOpacity);
	return { style: out, opacity: partOpacity };
}

const f = (n) => +n.toFixed(4);
const ellipsePath = (cx, cy, rx, ry) => `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;

// A shape element as a mark (without opacity), or null when it draws nothing.
function shapeMark(el, style) {
	const a = el.attrs;
	const paint = (options) => markStyle(style, options);
	switch (el.name) {
		case "path": {
			const d = (a.d ?? "").trim();
			return d ? [{ type: "path", d, x: 0, y: 0 }, paint()] : null;
		}
		case "rect": {
			const [x, y, width, height] = [length(a.x), length(a.y), length(a.width), length(a.height)];
			if (!(width > 0 && height > 0)) return null;
			let rx = a.rx !== undefined ? length(a.rx) : undefined;
			let ry = a.ry !== undefined ? length(a.ry) : undefined;
			rx = Math.min(rx ?? ry ?? 0, width / 2);
			ry = Math.min(ry ?? rx, height / 2);
			if (rx > 0 && ry > 0 && Math.abs(rx - ry) > 1e-9) {
				const d = `M${f(x + rx)} ${f(y)}H${f(x + width - rx)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + width)} ${f(y + ry)}V${f(y + height - ry)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + width - rx)} ${f(y + height)}H${f(x + rx)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x)} ${f(y + height - ry)}V${f(y + ry)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + rx)} ${f(y)}Z`;
				return [{ type: "path", d, x: 0, y: 0 }, paint()];
			}
			return [{ type: "rect", x, y, width, height, ...(rx > 0 && { cornerRadius: rx }) }, paint()];
		}
		case "circle": {
			const r = length(a.r);
			return r > 0 ? [{ type: "circle", x: length(a.cx), y: length(a.cy), radius: r }, paint()] : null;
		}
		case "ellipse": {
			const [rx, ry] = [length(a.rx, length(a.ry)), length(a.ry, length(a.rx))];
			return rx > 0 && ry > 0 ? [{ type: "path", d: ellipsePath(length(a.cx), length(a.cy), rx, ry), x: 0, y: 0 }, paint()] : null;
		}
		case "line":
			return [{ type: "line", points: [{ x: length(a.x1), y: length(a.y1) }, { x: length(a.x2), y: length(a.y2) }] }, paint({ fills: false })];
		case "polyline": {
			const points = parsePoints(a.points);
			if (points.length < 2) return null;
			const d = points.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join("");
			return [{ type: "path", d, x: 0, y: 0 }, paint()];
		}
		case "polygon": {
			const points = parsePoints(a.points);
			return points.length >= 3 ? [{ type: "polygon", points }, paint()] : null;
		}
	}
	return null;
}

// Visits the actual children of a tree, or the visible children a consumer supplies for an SVG use.
function walk(el, address, operations, context, children = el.children) {
	const entered = operations.enter(el, address, context);
	if (!entered) return operations.empty;
	const branches = entered.children ?? children.map((child, index) => [child, [...address, index]]);
	const answers = branches.map(([child, childAddress, childContext]) => walk(child, childAddress, operations, childContext ?? entered));
	return operations.leave(el, entered, answers);
}

const boundsOf = (shape, matrix) => markBounds({ type: "group", matrix, marks: [shape] });
const opacityOf = (style) => Math.min(1, Math.max(0, length(style.opacity, 1)));

function carriedStyle(inherited, own) {
	const style = { ...inherited };
	for (const key of [...INHERITED, "visibility"]) {
		if (own[key] !== undefined && own[key] !== "inherit") style[key] = own[key];
	}
	return style;
}

function placed(el, root) {
	const matrix = parseTransform(el.attrs.transform);
	if (el.name !== "use" && !(el.name === "svg" && el !== root)) return matrix;
	const x = length(el.attrs.x);
	const y = length(el.attrs.y);
	return x || y ? multiply(matrix ?? IDENTITY, translation(x, y)) : matrix;
}

const indexes = new WeakMap();
function indexTree(tree) {
	if (indexes.has(tree)) return indexes.get(tree);
	const ids = new Map();
	const css = [];
	let root = null;
	let rootAddress = null;
	walk(tree, [], {
		enter(el, address, parent) {
			if (!root && el.name === "svg") {
				root = el;
				rootAddress = address;
			}
			const inSvg = parent?.inSvg || el === root;
			if (inSvg) {
				if (el.attrs.id !== undefined && !ids.has(el.attrs.id)) ids.set(el.attrs.id, el);
				if (el.name === "style") css.push(el.text);
			}
			return { inSvg };
		},
		leave() {},
	});
	const result = { root, rootAddress, ids, sheet: parseSheet(css.join("\n")) };
	indexes.set(tree, result);
	return result;
}

export function viewBoxOf(root) {
	const box = numbers(root?.attrs.viewBox);
	if (box.length === 4 && box[2] > 0 && box[3] > 0) return { x: box[0], y: box[1], width: box[2], height: box[3] };
	const [width, height] = [length(root?.attrs.width), length(root?.attrs.height)];
	return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : { x: 0, y: 0, width: 100, height: 100 };
}

const drawings = new WeakMap();

// Reads the drawable elements in paint order, with the same inherited styles and transforms as the marks.
export function walkSvgTree(tree) {
	if (drawings.has(tree)) return drawings.get(tree);
	const { root, rootAddress, ids, sheet } = indexTree(tree);
	const elements = [];
	const result = { marks: [], elements, rootAddress, viewBox: root && viewBoxOf(root) };
	if (root) {
		result.marks = walk(root, rootAddress, {
			empty: [],
			enter(el, address, parent) {
				const own = ownStyle(el, sheet);
				const opacity = opacityOf(own);
				if (own.display === "none" || opacity === 0) return null;
				const style = carriedStyle(parent.style, own);
				const local = placed(el, root);
				const matrix = local ? multiply(parent.matrix, local) : parent.matrix;
				const frame = { style, opacity, local, matrix, seen: parent.seen };
				if (SHAPES.has(el.name)) {
					if (style.visibility === "hidden" || style.visibility === "collapse") return null;
					const made = shapeMark(el, style);
					if (!made || (made[1].style.fill == null && made[1].style.stroke == null)) return null;
					const [mark, { style: paint, opacity: partOpacity }] = made;
					const markOpacity = (local ? 1 : opacity) * partOpacity;
					const shape = { ...mark, ...paint, ...(markOpacity < 1 && { opacity: markOpacity }) };
					if (shape.type === "line") delete shape.fill;
					const bounds = address ? boundsOf(shape, matrix) : null;
					if (bounds) elements.push({ address, name: el.name, matrix, bounds, style });
					return { ...frame, shape, children: [] };
				}
				if (el.name === "use") {
					const link = el.attrs.href?.startsWith("#") ? el.attrs.href.slice(1) : null;
					const target = ids.get(link);
					if (!target || parent.seen.has(link)) return null;
					const child = target.name === "symbol" ? { ...target, name: "g" } : target;
					return { ...frame, seen: new Set([...parent.seen, link]), children: [[child, null]] };
				}
				if (!CONTAINERS.has(el.name)) return null;
				return { ...frame, children: el.children.map((child, index) => [child, address && [...address, index]]) };
			},
			leave(_el, { shape, local, opacity }, children) {
				const marks = shape ? [shape] : children.flat();
				if (!marks.length || (!local && (shape || opacity === 1))) return marks;
				return [{ type: "group", ...(local && { matrix: local.map(f) }), ...(opacity < 1 && { opacity }), marks }];
			},
		}, { matrix: IDENTITY, style: DEFAULTS, seen: new Set() });
	}
	drawings.set(tree, result);
	return result;
}

const escapeText = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const escapeAttr = (text) => escapeText(text).replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function serializeSvg(tree) {
	return walk(tree, [], {
		enter: () => ({}),
		leave(el, _frame, branches) {
			const children = branches.join("");
			if (el.name === "#root") return children;
			const attrs = Object.entries(el.attrs).map(([key, value]) => ` ${key}="${escapeAttr(String(value))}"`).join("");
			const text = el.text.trim() ? escapeText(el.text) : "";
			const content = text + children;
			return content ? `<${el.name}${attrs}>${content}</${el.name}>` : `<${el.name}${attrs}/>`;
		},
	});
}

export const elementAt = (tree, address) => address.reduce((el, index) => el?.children[index], tree) ?? null;

export const elementAtPoint = (tree, { x, y }, tolerance = 0) =>
	walkSvgTree(tree).elements.findLast(({ bounds: { left, top, right, bottom } }) =>
		x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance,
	) ?? null;

export function updateElement(tree, address, edit) {
	if (!address.length) return edit(tree);
	const [index, ...rest] = address;
	const old = tree.children[index];
	if (!old) return tree;
	const next = updateElement(old, rest, edit);
	if (next === old) return tree;
	const children = [...tree.children];
	if (next) children[index] = next;
	else children.splice(index, 1);
	return { ...tree, children };
}

export function moveElement(tree, address, dx, dy) {
	const { root, rootAddress } = indexTree(tree);
	let matrix = IDENTITY;
	for (let depth = rootAddress.length; depth < address.length; depth++) {
		const local = placed(elementAt(tree, address.slice(0, depth)), root);
		if (local) matrix = multiply(matrix, local);
	}
	const inverse = invert([matrix[0], matrix[1], matrix[2], matrix[3], 0, 0]);
	if (!inverse) return tree;
	const { x, y } = applyMatrix(inverse, { x: dx, y: dy });
	return updateElement(tree, address, (el) => {
		const before = el.attrs.transform?.trim();
		const shift = translation(x, y);
		const next = before ? multiply(shift, parseTransform(before) ?? IDENTITY) : shift;
		return { ...el, attrs: { ...el.attrs, transform: `matrix(${next.map(f).join(" ")})` } };
	});
}
