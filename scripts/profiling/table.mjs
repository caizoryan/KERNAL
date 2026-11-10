import { readFileSync } from "node:fs";
const f = process.argv[2];
const R = JSON.parse(readFileSync(f, "utf8"));
const n = (s) => (s && s.n ? `${s.median}/${s.p95}/${s.max}` : "-");
for (const r of R) {
	if (r.fatal) { console.log(r.doc, "FATAL", r.fatal); continue; }
	console.log(`\n### ${r.doc} (${r.nodes} nodes, ${r.edges} edges) target=${r.target.id} [${r.target.component}, downstream ${r.target.downstream}] profiler=${r.profiler}`);
	console.log(`load: ready ${r.load.readyMs}ms, firstRender ${r.load.firstRenderMs}ms, first eval tick ${r.load.firstTick?.run?.toFixed(0)}ms, longtasks ${r.load.longTasks.count} (max ${r.load.longTasks.maxMs}), dom ${r.load.domNodes}`);
	console.log("| interaction | frames med/p95/max | >16.7 | >50 | longtasks | per-event ms med/p95/max (type) | eval ticks / nodes eval | eval run med/max | onResults med/max | Script/Layout/Style s | ws sent (B) / recv (B) | solid runs/creates | dom |");
	for (const [k, v] of Object.entries(r.interactions)) {
		const evt = v.eventToNextTaskMs ? Object.entries(v.eventToNextTaskMs).filter(([t]) => ["pointermove", "wheel", "click", "keydown"].includes(t)).map(([t, s]) => `${t}:${n(s)}`).join(" ") : "";
		console.log(`| ${k}${v.error ? " (ERR " + v.error.slice(7, 40) + ")" : ""} | ${n(v.frames)} | ${v.frames.over16} | ${v.frames.over50} | ${v.longTasks.count}${v.longTasks.count ? " max " + v.longTasks.maxMs : ""} | ${evt} | ${v.eval.ticks} / ${v.eval.nodesEvaluated} | ${v.eval.runMs.median ?? "-"}/${v.eval.runMs.max ?? "-"} | ${v.eval.onResultsMs.median ?? "-"}/${v.eval.onResultsMs.max ?? "-"} | ${v.cdp.ScriptDuration.toFixed(2)}/${v.cdp.LayoutDuration.toFixed(3)}/${v.cdp.RecalcStyleDuration.toFixed(3)} | ${v.ws.sent} (${v.ws.sentBytes}) / ${v.ws.recv} (${v.ws.recvBytes}) | ${v.solid ? v.solid.runs + "/" + v.solid.creates : "-"} | ${v.domNodes} |`);
	}
	const i = r.isolation;
	if (i && !i.error) console.log(`isolation: full evaluate ${i.fullEvaluate.median}ms; incremental first ${i.incrementalFirst}; no-change clone ${i.incrementalNoChangeClone}; single param (${i.singleParamChange.field}) ${i.singleParamChange.median}/${i.singleParamChange.max}ms, ${i.singleParamChange.nodesEvaluatedPerTick} nodes; position-only ${i.positionOnlyChange.median}ms; structuredClone ${i.structuredClone.median}ms; top comps ${JSON.stringify(i.fullEvaluateByComp).slice(0, 200)}`);
}
