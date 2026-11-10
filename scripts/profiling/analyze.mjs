// Summarises .cpuprofile files: self and total time per function (url:line), self time per file.
// Usage: node analyze.mjs <file.cpuprofile> [top=15]
import { readFile } from "node:fs/promises";

export async function summarize(path, top = 15) {
	const p = JSON.parse(await readFile(path, "utf8"));
	const byId = new Map(p.nodes.map((n) => [n.id, n]));
	const parent = new Map();
	for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
	const selfUs = new Map();
	for (let i = 0; i < p.samples.length; i++) selfUs.set(p.samples[i], (selfUs.get(p.samples[i]) ?? 0) + (p.timeDeltas[i] ?? 0));
	const short = (url) => url.replace(/^https?:\/\/[^/]+/, "").replace(/^file:\/\/.*local-publisher/, "") || "(native)";
	const key = (n) => { const f = n.callFrame; return `${f.functionName || "(anon)"} ${short(f.url)}:${f.lineNumber + 1}`; };
	const total = Object.values(Object.fromEntries([...selfUs])).reduce((a, b) => a + b, 0);
	const self = new Map(), incl = new Map(), file = new Map();
	for (const [id, us] of selfUs) {
		const n = byId.get(id);
		const k = key(n);
		self.set(k, (self.get(k) ?? 0) + us);
		const fk = n.callFrame.url ? short(n.callFrame.url) : n.callFrame.functionName;
		file.set(fk, (file.get(fk) ?? 0) + us);
		// inclusive: walk to root, count each distinct key once per sample stack
		const seen = new Set();
		for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
			const kk = key(byId.get(cur));
			if (seen.has(kk)) continue;
			seen.add(kk);
			incl.set(kk, (incl.get(kk) ?? 0) + us);
		}
	}
	const idle = [...self].filter(([k]) => k.startsWith("(idle)")).reduce((a, [, v]) => a + v, 0);
	const busy = total - idle;
	const fmt = (m, skip = () => false) => [...m].filter(([k]) => !skip(k)).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => ({ fn: k, ms: +(v / 1000).toFixed(1), pctBusy: +((100 * v) / busy).toFixed(1) }));
	const meta = (k) => /^\((idle|root|program|garbage collector)\)/.test(k);
	return {
		path, totalMs: +(total / 1000).toFixed(1), busyMs: +(busy / 1000).toFixed(1),
		programMs: +(([...self].find(([k]) => k.startsWith("(program)"))?.[1] ?? 0) / 1000).toFixed(1),
		gcMs: +(([...self].find(([k]) => k.startsWith("(garbage collector)"))?.[1] ?? 0) / 1000).toFixed(1),
		topSelf: fmt(self, (k) => k.startsWith("(idle)")),
		topTotal: fmt(incl, (k) => meta(k) || k.startsWith("(anon) :0")),
		byFile: fmt(file, (k) => k === "(idle)"),
	};
}

if (process.argv[2]) {
	const s = await summarize(process.argv[2], Number(process.argv[3] ?? 15));
	console.log(JSON.stringify(s, null, 1));
}
