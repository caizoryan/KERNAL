// Prints the headline table from a profile2.mjs results JSON: per document, per-mouse-move cost
// (median / p95 / max ms, "event -> next task") for node drag, Inspector scrub and pan, plus Solid
// computations re-run per move. Usage: node summary.mjs <results.json> [--md]
import { readFileSync } from "node:fs";
const file = process.argv[2];
const md = process.argv.includes("--md");
const R = JSON.parse(readFileSync(file, "utf8"));
const COLS = [["node-drag-50", "node drag", 50], ["inspector-scrub-40", "Inspector scrub", 40], ["pan-drag-50", "pan", 50]];
const cell = (v) => {
	const s = v?.eventToNextTaskMs?.pointermove;
	return s?.n ? `${s.median} / ${s.p95} / ${s.max}` : v?.error ? "ERR" : "-";
};
const solid = (v, steps) => (v?.solid ? Math.round(v.solid.runs / steps).toLocaleString("en") : "-");
const head = ["document", "nodes", ...COLS.map((c) => c[1] + " ms (med/p95/max)"), "Solid runs/move: drag", "scrub", "pan"];
const rows = R.map((r) => r.fatal
	? [r.doc, "FATAL " + r.fatal.slice(0, 60), ...Array(head.length - 2).fill("")]
	: [r.doc, r.nodes, ...COLS.map(([k]) => cell(r.interactions[k])), ...COLS.map(([k, , n]) => solid(r.interactions[k], n))]);
if (md) {
	console.log(`| ${head.join(" | ")} |\n|${head.map(() => "---").join("|")}|`);
	for (const r of rows) console.log(`| ${r.join(" | ")} |`);
} else {
	console.log(head.join("\t"));
	for (const r of rows) console.log(r.join("\t"));
}
