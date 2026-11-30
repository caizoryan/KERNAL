// SVG source turned into marks, DOM-free, so it runs on the server and in tests as in the browser.
//
// `svgMarks(source)` returns { marks, viewBox }: the drawing's marks in the SVG's own user units
// (place them with a group that maps `viewBox` onto the box you want) and its viewBox
// ({ x, y, width, height }; from the root's viewBox, else its width and height, else 100 × 100).
//
// Read: path, rect (rounded too), circle, ellipse, line, polyline and polygon; g, nested svg (as a
// group, its x/y applied) and `use` of an element by id; `transform` on any of them (as a group
// mark's `matrix`); fill, stroke, stroke-width, stroke-linecap, stroke-linejoin, stroke-dasharray,
// fill-rule, opacity and fill-opacity/stroke-opacity (folded into the mark's opacity when it only
// fills or only strokes), from presentation attributes, `style` and a <style> sheet's simple
// selectors (tag, .class, #id, comma-separated), inherited as in SVG. `currentColor` and paint
// servers (url(#…) gradients and patterns) fall back to black. Not read: text, images, clip paths,
// masks, filters, markers and percentages.

export const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
export const CONTAINERS = new Set(["svg", "g", "a", "switch"]);
export const INHERITED = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "fill-rule", "fill-opacity", "stroke-opacity"];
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
	const attrs = {};
	for (const [, name, , value] of text.matchAll(/([^\s=]+)\s*=\s*(["'])([\s\S]*?)\2/g)) attrs[local(name)] = decode(value);
	return attrs;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) =>
	text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, code) =>
		code[0] === "#" ? String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : (ENTITIES[code] ?? all),
	);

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
export function parseSheet(text) {
	const rules = [];
	const css = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
	for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
		const props = declarations(body);
		for (const selector of selectors.split(",").map((s) => s.trim())) {
			const m = selector.match(/^([a-z][\w-]*)?((?:[.#][\w-]+)*)$/i);
			if (!m || !selector) continue;
			const parts = [...m[2].matchAll(/([.#])([\w-]+)/g)];
			rules.push({ tag: m[1], classes: parts.filter((p) => p[1] === ".").map((p) => p[2]), id: parts.find((p) => p[1] === "#")?.[2], props });
		}
	}
	return rules;
}

const matches = (rule, el) => {
	if (rule.tag && rule.tag !== el.name) return false;
	if (rule.id && rule.id !== el.attrs.id) return false;
	const classes = (el.attrs.class ?? "").split(/\s+/);
	return rule.classes.every((c) => classes.includes(c));
};

// An element's own styles: presentation attributes, then the sheet, then its `style` attribute.
export function ownStyle(el, sheet) {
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

export const multiply = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
const IDENTITY = [1, 0, 0, 1, 0, 0];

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
			skewX: () => [1, 0, Math.tan(rad), 1, 0, 0],
			skewY: () => [1, Math.tan(rad), 0, 1, 0, 0],
		}[name]();
		m = multiply(m, step);
	}
	return m.every((v, i) => v === IDENTITY[i]) ? null : m;
}

// --- Marks ----------------------------------------------------------------------------------

export const DEFAULTS = { fill: "black", stroke: "none", "stroke-width": "1", "fill-rule": "nonzero", "fill-opacity": "1", "stroke-opacity": "1" };

// A paint value as a colour, or null for none. currentColor and paint servers fall back to black.
const paintOf = (value) => {
	const v = String(value ?? "none").trim();
	if (v === "none" || v === "transparent") return null;
	if (/^currentcolor$/i.test(v) || v.startsWith("url(")) return v.match(/\)\s*(.+)$/)?.[1]?.trim() ?? "black";
	return v;
};

// The style fields a mark carries, from its resolved style.
export function markStyle(style, { fills = true } = {}) {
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
const pointPairs = (text) => {
	const n = numbers(text);
	return Array.from({ length: Math.floor(n.length / 2) }, (_, i) => ({ x: n[2 * i], y: n[2 * i + 1] }));
};

// A shape element as a mark (without opacity), or null when it draws nothing.
export function shapeMark(el, style) {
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
			const points = pointPairs(a.points);
			if (points.length < 2) return null;
			const d = points.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join("");
			return [{ type: "path", d, x: 0, y: 0 }, paint()];
		}
		case "polygon": {
			const points = pointPairs(a.points);
			return points.length >= 3 ? [{ type: "polygon", points }, paint()] : null;
		}
	}
	return null;
}

// The marks an element draws, given its parent's inherited style. `seen` guards `use` cycles.
function walk(el, inherited, ctx, seen) {
	const own = ownStyle(el, ctx.sheet);
	if (own.display === "none") return [];
	const style = { ...inherited };
	for (const key of INHERITED) if (own[key] !== undefined && own[key] !== "inherit") style[key] = own[key];
	if (own.visibility !== undefined) style.visibility = own.visibility;
	const opacity = Math.min(1, Math.max(0, length(own.opacity, 1)));
	if (opacity === 0) return [];

	let matrix = parseTransform(el.attrs.transform);
	let marks;
	if (SHAPES.has(el.name)) {
		if (style.visibility === "hidden" || style.visibility === "collapse") return [];
		const made = shapeMark(el, style);
		if (!made) return [];
		const [mark, { style: paint, opacity: partOpacity }] = made;
		if (paint.fill == null && paint.stroke == null) return [];
		const markOpacity = (matrix ? 1 : opacity) * partOpacity;
		const shape = { ...mark, ...paint, ...(markOpacity < 1 && { opacity: markOpacity }) };
		if (shape.type === "line") delete shape.fill;
		if (!matrix) return [shape];
		marks = [shape];
	} else if (el.name === "use") {
		const id = (el.attrs.href ?? "").replace(/^#/, "");
		const target = ctx.ids.get(id);
		if (!target || seen.has(id)) return [];
		const [x, y] = [length(el.attrs.x), length(el.attrs.y)];
		if (x || y) matrix = multiply(matrix ?? IDENTITY, [1, 0, 0, 1, x, y]);
		const inner = target.name === "symbol" ? { ...target, name: "g" } : target;
		marks = walk(inner, style, ctx, new Set([...seen, id]));
	} else if (CONTAINERS.has(el.name)) {
		if (el.name === "svg" && el !== ctx.root) {
			const [x, y] = [length(el.attrs.x), length(el.attrs.y)];
			if (x || y) matrix = multiply(matrix ?? IDENTITY, [1, 0, 0, 1, x, y]);
		}
		marks = el.children.flatMap((child) => walk(child, style, ctx, seen));
	} else return [];

	if (!marks.length) return [];
	if (!matrix && opacity === 1) return marks;
	return [{ type: "group", ...(matrix && { matrix: matrix.map(f) }), ...(opacity < 1 && { opacity }), marks }];
}

// The root <svg>'s viewBox: its viewBox attribute, else 0 0 width height, else 0 0 100 100.
export function viewBoxOf(root) {
	const box = numbers(root?.attrs.viewBox);
	if (box.length === 4 && box[2] > 0 && box[3] > 0) return { x: box[0], y: box[1], width: box[2], height: box[3] };
	const [width, height] = [length(root?.attrs.width), length(root?.attrs.height)];
	return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : { x: 0, y: 0, width: 100, height: 100 };
}

// The root <svg> element of a parsed tree (the first one, depth first), or null.
export const rootSvg = (tree) => find(tree, (el) => el.name === "svg");

// The lookups a walk needs from a tree: its root <svg>, ids and <style> sheet.
export function styleContext(tree) {
	const root = rootSvg(tree);
	const ids = new Map();
	const sheets = [];
	if (root)
		visit(root, (el) => {
			if (el.attrs.id !== undefined && !ids.has(el.attrs.id)) ids.set(el.attrs.id, el);
			if (el.name === "style") sheets.push(el.text);
		});
	return { root, ids, sheet: parseSheet(sheets.join("\n")) };
}

// The marks and viewBox of a parsed element tree (see `parseXML`).
export function marksOfTree(tree) {
	const ctx = styleContext(tree);
	if (!ctx.root) return { marks: [], viewBox: null };
	return { marks: walk(ctx.root, DEFAULTS, ctx, new Set()), viewBox: viewBoxOf(ctx.root) };
}

export const svgMarks = (source) => marksOfTree(parseXML(source));

const escapeText = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const escapeAttr = (text) => escapeText(text).replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// An element tree back to SVG text.
export function serializeXML(tree) {
	const write = (el) => {
		const attrs = Object.entries(el.attrs ?? {}).map(([key, value]) => ` ${key}="${escapeAttr(String(value))}"`).join("");
		const text = el.text && el.text.trim() ? escapeText(el.text) : "";
		const inner = text + (el.children ?? []).map(write).join("");
		return inner ? `<${el.name}${attrs}>${inner}</${el.name}>` : `<${el.name}${attrs}/>`;
	};
	return tree.name === "#root" ? tree.children.map(write).join("") : write(tree);
}

function find(el, test) {
	if (test(el)) return el;
	for (const child of el.children) {
		const found = find(child, test);
		if (found) return found;
	}
	return null;
}

function visit(el, fn) {
	fn(el);
	el.children.forEach((child) => visit(child, fn));
}
