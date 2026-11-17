// Tiny builder for local-publisher Documents over the MCP HTTP endpoint.
export const MCP = "http://localhost:4173/mcp";

export async function call(name, args) {
	const res = await fetch(MCP, {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
		body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } }),
	});
	const json = await res.json();
	if (json.error) throw new Error(JSON.stringify(json.error));
	const text = json.result?.content?.map((c) => c.text).join("\n");
	if (json.result?.isError) throw new Error(text);
	return text;
}

export function hexToHsl(hex) {
	const n = parseInt(hex.slice(1), 16);
	const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
	const max = Math.max(r, g, b), min = Math.min(r, g, b);
	const l = (max + min) / 2;
	let h = 0, s = 0;
	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		h *= 60;
	}
	const round = (v) => Math.round(v * 10) / 10;
	return { h: round(h), s: round(s * 100), l: round(l * 100) };
}

export class Builder {
	ops = [];
	clusters = {};
	n = 0;
	node(id, component, x, y, data = {}) {
		this.ops.push({ type: "insert", path: ["nodes", id], value: { component, x: Math.round(x), y: Math.round(y), data } });
		return id;
	}
	edge(from, output, to, input) {
		this.ops.push({ type: "insert", path: ["edges", `e${this.n++}-${to}-${input}`], value: { from: { node: from, output }, to: { node: to, input } } });
	}
	ref(variable, to, input) {
		this.ops.push({ type: "insert", path: ["edges", `r${this.n++}-${to}-${input}`], value: { from: { variable }, to: { node: to, input }, reference: true } });
	}
	cluster(id, label, nodes) {
		this.clusters[id] = { label, nodes };
	}
	finish() {
		if (Object.keys(this.clusters).length) this.ops.push({ type: "insert", path: ["clusters"], value: this.clusters });
		return this.ops;
	}
}
