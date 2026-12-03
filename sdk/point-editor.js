// Handle overlay for selecting, moving and drawing points using a geometry adapter.
import { applyMatrix, IDENTITY, innerOffset, invert } from "./geometry.js";
import { remapSelection } from "./point-adapters.js";

const SVG = "http://www.w3.org/2000/svg";
const NEAR = 7;
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const at = (matrix, point) => applyMatrix(matrix, point);

export function mountPointEditor(base, { adapter, geometry, fields, matrix = () => IDENTITY, readOnly = () => false, active, exit }) {
	const root = document.createElement("div");
	root.className = "point-editor";
	root.tabIndex = -1;
	root.setAttribute("aria-label", "Edit points");
	const lines = document.createElementNS(SVG, "svg");
	lines.setAttribute("class", "point-lines");
	lines.setAttribute("aria-hidden", "true");
	root.append(lines);

	const dots = new Map();
	let selected = new Set();
	let pen = false;
	let tail = null;
	let outgoing = null;

	const operations = () => typeof adapter === "function" ? adapter() : adapter;
	const model = () => operations().list(geometry());
	const selectedPoints = () => model().filter((point) => selected.has(point.key));
	const local = (event) => {
		const inverse = invert(matrix());
		return inverse && at(inverse, base.point(event.clientX, event.clientY));
	};
	const pixelsBetween = (a, b) => {
		const [p, q] = [at(matrix(), a), at(matrix(), b)];
		return Math.hypot(p.x - q.x, p.y - q.y) * base.scale();
	};
	const commit = (next, name) => {
		if (readOnly()) return;
		selected = remapSelection(selected, model(), operations().list(next));
		base.commit(fields(next), name);
		render();
	};

	function penPoint(next, point) {
		const added = operations().list(next).findLast((p) => p.kind === "anchor" && (p.first || p.last) && Math.hypot(p.x - point.x, p.y - point.y) < 0.002);
		if (added) {
			tail = added.key;
			selected = new Set([added.key]);
		}
	}

	function pressPoint(event, key) {
		if (event.button !== 0 || readOnly()) return;
		event.stopPropagation();
		event.preventDefault();
		root.focus({ preventScroll: true });
		const point = model().find((p) => p.key === key);
		if (!point) return;
		if (pen) {
			const anchors = model().filter((p) => p.kind === "anchor");
			const last = anchors.find((p) => p.key === tail);
			if (last && point.first && last.last && last.subpath === point.subpath && point !== last) {
				commit(operations().close(geometry(), point), "close path");
				pen = false;
				tail = null;
				outgoing = null;
			} else if (point.kind === "anchor" && !point.closed && (point.first || point.last)) {
				tail = point.key;
				selected = new Set([point.key]);
			}
			render();
			return;
		}
		if (event.shiftKey && selected.has(key)) {
			selected.delete(key);
			render();
			return;
		}
		if (!selected.has(key)) selected = event.shiftKey ? new Set([...selected, key]) : new Set([key]);
		render();
		const start = geometry();
		const axes = matrix();
		const moving = selectedPoints();
		base.drag(event, (_origin, dx, dy, now) => fields(operations().move(start, moving, ...innerOffset(axes, dx, dy), !now.altKey)));
	}

	function render() {
		root.hidden = active ? !active() : false;
		if (root.hidden) return;
		const points = model();
		const placement = matrix();
		const disabled = readOnly() || !invert(placement);
		root.classList.toggle("read-only", disabled);
		root.classList.toggle("pen", pen);
		const keys = new Set(points.map((point) => point.key));
		lines.replaceChildren();
		for (const point of points) {
			const position = at(placement, point);
			let dot = dots.get(point.key);
			if (!dot) {
				dot = document.createElement("button");
				dot.type = "button";
				dot.tabIndex = -1;
				dot.className = `handle-dot point-dot ${point.kind}`;
				dot.setAttribute("aria-label", point.kind === "anchor" ? "Anchor" : "Control point");
				dot.addEventListener("pointerdown", (event) => pressPoint(event, point.key));
				dot.addEventListener("dblclick", (event) => {
					event.stopPropagation();
					const anchor = model().find((p) => p.key === point.key);
					const smooth = operations().smooth;
					if (anchor?.kind === "anchor" && smooth && !readOnly()) commit(smooth(geometry(), anchor), "toggle smooth point");
				});
				dots.set(point.key, dot);
				root.append(dot);
			}
			dot.disabled = disabled;
			dot.classList.toggle("selected", selected.has(point.key));
			dot.classList.toggle("smooth", Boolean(point.smooth));
			Object.assign(dot.style, { left: `${position.x}px`, top: `${position.y}px` });
			for (const link of point.links ?? []) {
				const anchor = at(placement, link);
				const line = document.createElementNS(SVG, "line");
				for (const [name, value] of Object.entries({ x1: position.x, y1: position.y, x2: anchor.x, y2: anchor.y })) line.setAttribute(name, value);
				lines.append(line);
			}
		}
		for (const [key, dot] of dots) if (!keys.has(key)) {
			dot.remove();
			dots.delete(key);
		}
	}

	root.addEventListener("pointerdown", (event) => {
		if (event.target !== root || event.button !== 0 || readOnly()) return;
		event.stopPropagation();
		root.focus({ preventScroll: true });
		const point = local(event);
		if (!point || !pen) return;
		const start = geometry();
		const from = model().find((p) => p.key === tail);
		const startControl = outgoing;
		const axes = matrix();
		base.drag(event, (_origin, dx, dy) => {
			const [x, y] = innerOffset(axes, dx, dy);
			const control = { x: point.x + x, y: point.y + y };
			const next = operations().append(start, point, { from, control, startControl });
			penPoint(next, point);
			outgoing = control;
			return fields(next);
		});
	});

	root.addEventListener("click", (event) => {
		if (event.target !== root || readOnly()) return;
		event.stopPropagation();
		const point = local(event);
		if (!point) return;
		if (pen) {
			const from = model().find((p) => p.key === tail);
			const next = operations().append(geometry(), point, { from, startControl: outgoing });
			commit(next, "draw point");
			penPoint(next, point);
			outgoing = null;
			render();
		} else {
			const hit = operations().nearest(geometry(), point);
			if (hit && hit.t > 0.001 && hit.t < 0.999 && pixelsBetween(hit, point) <= NEAR) commit(operations().insert(geometry(), hit), "insert point");
			else {
				selected.clear();
				render();
			}
		}
	});
	root.addEventListener("dblclick", (event) => event.stopPropagation());
	root.addEventListener("keydown", (event) => {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const key = event.key.toLowerCase();
		if (key === "escape" || key === "enter") {
			event.stopPropagation();
			event.preventDefault();
			if (pen) {
				pen = false;
				tail = null;
				outgoing = null;
				render();
			} else exit?.();
			return;
		}
		if (readOnly()) return;
		const current = geometry();
		const editing = operations();
		const chosen = selectedPoints();
		const anchor = chosen.find((p) => p.kind === "anchor") ?? model().find((p) => p.kind === "anchor");
		if (key === "p") {
			pen = !pen;
			tail = pen && anchor && !anchor.closed && (anchor.first || anchor.last) ? anchor.key : null;
			outgoing = null;
			render();
		} else if (key === "backspace" || key === "delete") {
			if (chosen.length) commit(editing.remove(current, chosen), "delete points");
		} else if (key === "c" && anchor) commit(editing.close(current, anchor), "close path");
		else if (key === "o" && anchor) commit(editing.open(current, anchor), "open path");
		else if (arrows[event.key]) {
			const delta = arrows[event.key].map((value) => value * (event.shiftKey ? 10 : 1));
			if (chosen.length) commit(editing.move(current, chosen, ...innerOffset(matrix(), ...delta), true), "nudge points");
		} else return;
		event.stopPropagation();
		event.preventDefault();
	});

	base.track(render);
	return {
		root,
		show() {
			selected.clear();
			pen = false;
			tail = null;
			outgoing = null;
			render();
			if (!root.hidden) root.focus({ preventScroll: true });
		},
	};
}

// A shape's usual bounds Handle, with a second level for its points.
export function mountEditablePoints(base, box, options) {
	let active = false;
	const root = document.createElement("div");
	const points = mountPointEditor(base, { ...options, active: () => active, exit: () => switchMode(false) });
	function switchMode(next) {
		active = next;
		box.hidden = next;
		points.show();
		if (!next) root.closest(".frame-stage")?.focus({ preventScroll: true });
	}
	box.addEventListener("dblclick", (event) => {
		if (options.readOnly?.()) return;
		event.stopPropagation();
		switchMode(true);
	});
	root.append(box, points.root);
	return root;
}
