import { call } from "./lp.mjs";

const TEXT_FONT = "OT Tonal Unlicensed Trial";

// Turns design specs into Board nodes: one path node per shape, one intersections node per
// overlap, text/image/clip nodes, all wired into a Frame in layer order. Re-publishing a design
// replaces its nodes (everything whose id starts with `${design.id}-`).
export async function publish(document, designs, { replace = true } = {}) {
	const doc = JSON.parse((await call("get_document", { document })).content[0].text);
	const ids = new Set(designs.map((d) => d.id));
	const owned = (key) => [...ids].some((id) => key === id || key.startsWith(id + "-"));
	const ops = [];
	if (replace) {
		for (const [key, edge] of Object.entries(doc.edges ?? {}))
			if (owned(key) || owned(edge.from.node) || owned(edge.to.node)) ops.push({ type: "remove", path: ["edges", key] });
		for (const key of Object.keys(doc.nodes ?? {})) if (owned(key)) ops.push({ type: "remove", path: ["nodes", key] });
	}
	for (const design of designs) ops.push(...build(design));
	const r = await call("apply_transaction", { document, name: `publish ${designs.map((d) => d.id).join(", ")}`.slice(0, 120), operations: ops });
	return r;
}

function build(design) {
	const { id, w, h, bg, at = [0, 0] } = design;
	const [bx, by] = at;
	const ops = [];
	let e = 0, k = 0;
	const helperPos = () => {
		const perRow = Math.max(3, Math.floor((w + 24) / 190));
		const i = k++;
		return [bx + (i % perRow) * 190, by + h + 110 + Math.floor(i / perRow) * 150];
	};
	const node = (key, component, data, extra = {}) => {
		const [x, y] = helperPos();
		ops.push({ type: "insert", path: ["nodes", key], value: { component, x, y, data, ...extra } });
	};
	const edge = (from, output, to, input) =>
		ops.push({ type: "insert", path: ["edges", `${id}-e${e++}`], value: { from: { node: from, output }, to: { node: to, input } } });

	ops.push({
		type: "insert",
		path: ["nodes", id],
		value: { component: "frame", x: bx, y: by, width: w + 24, height: h + 78, data: { width: w, height: h, renderer: "svg" } },
	});
	const toFrame = [];
	const handles = [];
	if (bg) {
		node(`${id}-bg`, "rect", { x: 0, y: 0, width: w, height: h, fill: bg, strokeWeight: 0, stroke: null });
		toFrame.push(`${id}-bg`);
	}
	const key = (name) => `${id}-${name}`;
	let auto = 0;
	for (const item of design.items) {
		if (item.s) {
			node(key(item.s), "path", { d: item.d, x: 0, y: 0, fill: "fill" in item ? item.fill : "#000", strokeWeight: item.strokeWeight ?? 0, stroke: item.stroke ?? null });
			if (item.draw !== false) toFrame.push(key(item.s)), handles.push(key(item.s));
		} else if (item.o) {
			const name = key(item.id ?? `o${auto++}`);
			node(name, "intersections", { fill: item.fill, precision: item.precision ?? 0.5 });
			for (const src of item.o) edge(key(src), "marks", name, "marks");
			if (item.draw !== false) toFrame.push(name);
		} else if (item.text != null) {
			const name = key(item.id ?? `t${auto++}`);
			node(name, "text", {
				text: item.text, x: item.x, y: item.y, width: item.width ?? 600, height: item.height ?? 200,
				fontSize: item.fontSize ?? 40, fontFamily: item.fontFamily ?? TEXT_FONT, fill: item.fill ?? "#000",
				...(item.leading ? { leading: item.leading } : {}), ...(item.align ? { align: item.align } : {}),
				...(item.weight ? { weight: item.weight } : {}),
			});
			toFrame.push(name), handles.push(name);
		} else if (item.img) {
			const name = key(item.id ?? `i${auto++}`);
			node(name, "image", { src: item.img, x: item.x, y: item.y, width: item.width });
			if (item.clip) {
				const clip = `${name}-clip`;
				node(clip, "clip", {});
				edge(name, "marks", clip, "marks");
				for (const src of item.clip) edge(key(src), "marks", clip, "mask");
				toFrame.push(clip);
			} else toFrame.push(name);
			handles.push(name);
		}
	}
	for (const src of toFrame) edge(src, "marks", id, "marks");
	for (const src of handles) edge(src, "handle", id, "handle");
	return ops;
}

export const IMG = {
	// 1.5 : 1 — young woman laughing in a community room (face ≈ 0.66, 0.34)
	room: "https://d2w9rnfcy7mm78.cloudfront.net/52495562/original_368d06cad0c3f0088ffb5001dc6d346a.png?1794179239?bc=0",
	// 1.51 : 1 — two young men on grass (faces ≈ 0.29,0.55 and 0.66,0.2); watermark top-left
	grass: "https://d2w9rnfcy7mm78.cloudfront.net/52495535/original_2e4fa7dd24f85a44c0eeb925d3ed50b2.png?1794179229?bc=0",
	// 1.29 : 1 — grandfather hugging a laughing child (faces ≈ 0.47,0.4 and 0.68,0.3)
	hug: "https://d2w9rnfcy7mm78.cloudfront.net/52495516/original_9cc40be50e92d0ba0cd652f02c97d1f5.png?1794179222?bc=0",
};
export const ASPECT = { room: 320 / 480, grass: 318 / 480, hug: 372 / 480 };
