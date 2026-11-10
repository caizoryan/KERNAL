// For samples whose stack contains a function matching `pattern`, attribute the time to the nearest
// app/core/components frame *below* the reactive machinery (the code that subscribed), i.e. the
// innermost non-vendor frame in the stack. Usage: node callers.mjs file.cpuprofile [pattern]
import { readFile } from "node:fs/promises";
const [file, pattern = "show /app/channel.js"] = process.argv.slice(2);
const p = JSON.parse(await readFile(file, "utf8"));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const short = (u) => u.replace(/^https?:\/\/[^/]+/, "");
const key = (n) => `${n.callFrame.functionName || "(anon)"} ${short(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`;
const leafApp = new Map(); let tot = 0;
const selfUs = new Map();
for (let i = 0; i < p.samples.length; i++) selfUs.set(p.samples[i], (selfUs.get(p.samples[i]) ?? 0) + (p.timeDeltas[i] ?? 0));
for (const [id, us] of selfUs) {
	const stack = [];
	for (let c = id; c !== undefined; c = parent.get(c)) stack.push(byId.get(c));
	if (process.env.LEAF ? !key(stack[0]).includes(pattern) : !stack.some((n) => key(n).includes(pattern))) continue;
	tot += us;
	const app = stack.find((n) => /\/(app|core|components)\//.test(n.callFrame.url) && !/\/vendor\//.test(n.callFrame.url));
	const k = app ? key(app) : `[vendor/native only] ${key(stack[0])}`;
	leafApp.set(k, (leafApp.get(k) ?? 0) + us);
}
console.log("total under", pattern, (tot / 1000).toFixed(1), "ms");
for (const [k, v] of [...leafApp].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 25))) console.log(((100 * v) / tot).toFixed(1) + "%", (v / 1000).toFixed(1), k);
