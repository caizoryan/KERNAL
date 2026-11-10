// Drives the app in Chrome via Playwright + CDP and records CPU profiles, frame timings, ws frames,
// evaluation stats per interaction. Usage: node profile.mjs <docName> [<docName>...]
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const NOPROF = !!process.env.NOPROF;
const COUNT_VIEWS = process.env.NODE_VIEWS === "1";
const TARGETS = JSON.parse(process.env.TARGETS ?? "{}");
const OUT = (process.env.OUTDIR ?? "out").replace(/\/?$/, "/");
const ORIGIN = `http://127.0.0.1:${process.env.PORT ?? "4190"}`;
const REPO = process.env.REPO ?? fileURLToPath(new URL("../../", import.meta.url));
const PORT = process.env.PORT ?? "4190";
const DOCS = process.env.DOCS_COPY ?? (() => { throw new Error("DOCS_COPY (a copy of documents/) is required; use run.mjs"); })();
const VW = 1600, VH = 1000, ZOOM = 0.6;
await mkdir(OUT, { recursive: true });

// ---- instrumented core/evaluate.js, served by route (the repo file is untouched)
const evalSrc = await readFile(`${REPO}/core/evaluate.js`, "utf8");
function patchEval(src) {
	const rep = (a, b) => {
		if (!src.includes(a)) throw new Error("patch anchor missing: " + a.slice(0, 40));
		src = src.replace(a, b);
	};
	rep("function tick() {", "function tick() { const __t0 = performance.now(); const __S = (globalThis.__evalStats ??= { ticks: [], nodes: 0, byComp: {} }); const __n0 = __S.nodes;");
	rep("\t\tonResults(results);\n\t}", "\t\tconst __t1 = performance.now(); onResults(results); __S.ticks.push({ at: __t0, run: __t1 - __t0, onResults: performance.now() - __t1, nodes: __S.nodes - __n0, dirty: dirty ? dirty.size : -1, total: Object.keys(latest.nodes).length });\n\t}");
	rep("\tconst component = components[node.component];\n\tif (!component) return { error", "\tconst component = components[node.component];\n\tif (globalThis.__evalStats) globalThis.__evalStats.nodes++;\n\tif (!component) return { error");
	rep("outputs: component.transform(inputs, data, {", "outputs: __timed(node.component, () => component.transform(inputs, data, {");
	rep("\t\t\t}),\n\t\t\tinputs,\n\t\t\twired,", "\t\t\t})),\n\t\t\tinputs,\n\t\t\twired,");
	return src + `\nfunction __timed(c, f) { const S = globalThis.__evalStats; if (!S) return f(); const t = performance.now(); try { return f(); } finally { const b = (S.byComp[c] ??= { n: 0, ms: 0 }); b.n++; b.ms += performance.now() - t; } }\n`;
}
const patchedEval = patchEval(evalSrc);
// Dev-only counters: prove that unrelated node DOM bindings stay quiet during a move.
let boardSrc = await readFile(`${REPO}/app/board.js`, "utf8");
for (const [anchor, replacement] of [
	['classList: () => ({\n\t\t\t\terrored:', 'classList: () => (globalThis.__nodeViewRun(id, "class"), {\n\t\t\t\terrored:'],
	['style: () => ({\n\t\t\t\tleft: `${position().x}px`,', 'style: () => (globalThis.__nodeViewRun(id, "style"), {\n\t\t\t\tleft: `${position().x}px`,'],
]) {
	if (!boardSrc.includes(anchor)) throw new Error("board counter anchor missing: " + anchor);
	boardSrc = boardSrc.replace(anchor, replacement);
}
let solidSrc = await readFile(`${REPO}/vendor/solid/solid.js`, "utf8");
for (const [a, b] of [["function runComputation(node, value, time) {", "function runComputation(node, value, time) { globalThis.__solid.runs++;"], ["function cleanNode(node) {", "function cleanNode(node) { globalThis.__solid.cleans++;"], ["function createComputation(fn, init, pure, state = STALE, options) {", "function createComputation(fn, init, pure, state = STALE, options) { globalThis.__solid.creates++;"]]) { if (!solidSrc.includes(a)) throw new Error("solid anchor " + a); solidSrc = solidSrc.replace(a, b); }

const INIT = `
(() => {
	window.__frames = [];
	const loop = (t) => { window.__frames.push(t); requestAnimationFrame(loop); };
	requestAnimationFrame(loop);
	window.__longtasks = [];
	try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longtasks.push({ start: e.startTime, dur: e.duration }); }).observe({ type: "longtask", buffered: true }); } catch {}
	window.__evalStats = { ticks: [], nodes: 0, byComp: {} };
	window.__solid = { runs: 0, cleans: 0, creates: 0 };
	window.__ev = [];
	window.__nodeViews = {};
	window.__nodeViewRun = (id, kind) => { const key = id + ":" + kind; __nodeViews[key] = (__nodeViews[key] ?? 0) + 1; };
	for (const type of ["pointermove", "pointerdown", "pointerup", "wheel", "keydown", "click"]) addEventListener(type, () => { const t0 = performance.now(); const before = { ...__nodeViews }; const ch = new MessageChannel(); ch.port1.onmessage = () => { const ms = performance.now() - t0; const nodeViews = {}; for (const [k, n] of Object.entries(__nodeViews)) if (n !== (before[k] ?? 0)) nodeViews[k] = n - (before[k] ?? 0); window.__ev.push({ type, t0, ms, nodeViews }); ch.port1.close(); ch.port2.close(); }; ch.port2.postMessage(0); }, { capture: true });
	const Native = WebSocket;
	window.WebSocket = class extends Native {
		constructor(...a) { super(...a); this.addEventListener("message", (e) => { const t0 = performance.now(); try { const m = JSON.parse(e.data); if (m.type === "document") { window.__lastDoc = m.document; window.__docAt = performance.now(); } if (m.type === "transaction") { const ch = new MessageChannel(); ch.port1.onmessage = () => { __ev.push({ type: "transaction-echo", t0, ms: performance.now() - t0, nodeViews: {} }); ch.port1.close(); ch.port2.close(); }; ch.port2.postMessage(0); } } catch {} }); }
	};
	sessionStorage.setItem("viewer", window.__VIEWER__);
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stats(arr) {
	if (!arr.length) return { n: 0 };
	const s = [...arr].sort((a, b) => a - b);
	const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
	return { n: s.length, median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +s.at(-1).toFixed(2), over16: s.filter((d) => d > 16.7 + 0.5).length, over50: s.filter((d) => d > 50).length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2) };
}

// Set this viewer's view state on the server before the page subscribes.
async function presetView(doc, viewer, view) {
	const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
	await new Promise((r) => ws.on("open", r));
	ws.send(JSON.stringify({ type: "subscribe", document: doc, viewer, headless: true }));
	await new Promise((r) => { let n = 0; ws.on("message", () => ++n >= 2 && r()); });
	ws.send(JSON.stringify({ type: "view", view }));
	await sleep(150);
	ws.close();
}

function loadDoc(name) {
	return (async () => {
		const dir = `${DOCS}/${name}/`;
		const snap = JSON.parse(await readFile(dir + "document.json", "utf8"));
		return snap.document; // positions only used for picking (log replay ignored: close enough for picking)
	})();
}

function downstreamCounts(doc) {
	const out = {};
	for (const e of Object.values(doc.edges)) (out[e.from?.node] ??= []).push(e.to.node);
	const count = (id) => { const seen = new Set(); const st = [id]; while (st.length) for (const n of out[st.pop()] ?? []) if (!seen.has(n)) seen.add(n), st.push(n); return seen.size; };
	return Object.fromEntries(Object.keys(doc.nodes).map((id) => [id, count(id)]));
}

async function run(docName, browser) {
	const R = { doc: docName, nodeViewCounters: COUNT_VIEWS, interactions: {} };
	const doc = await loadDoc(docName);
	const down = downstreamCounts(doc);
	R.nodes = Object.keys(doc.nodes).length;
	R.edges = Object.keys(doc.edges).length;

	// schema probe: which components have number fields
	const probe = await browser.newPage();
	await probe.goto(ORIGIN + "/");
	const numberComps = await probe.evaluate(async () => {
		const files = await (await fetch("/api/components")).json();
		const out = {};
		await Promise.all(files.map(async (f) => { try { const m = await import(`/components/${f}`); out[m.id] = Object.entries(m.schema ?? {}).filter(([, v]) => v.kind === "number").map(([k]) => k); } catch {} }));
		return out;
	}).catch(() => ({}));
	await probe.close();

	const candidates = Object.keys(doc.nodes).filter((id) => (numberComps[doc.nodes[id].component] ?? []).length > 0 && doc.nodes[id].component !== "frame").sort((a, b) => down[b] - down[a]);
	const target = TARGETS[docName] ?? candidates[0];
	R.target = { id: target, component: doc.nodes[target].component, downstream: down[target], numberFields: numberComps[doc.nodes[target].component] };
	const tn = doc.nodes[target];
	const pan = { x: VW * 0.35 - tn.x * ZOOM, y: VH * 0.4 - tn.y * ZOOM };
	const viewer = `prof-${docName}-${Date.now()}`;
	R.profiler = !NOPROF;
	await presetView(docName, viewer, { pan, zoom: ZOOM, selection: { nodes: [target], edges: [], ties: [] }, panels: { palette: false, inspector: true }, viewport: { width: VW, height: VH } });

	const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
	const page = await context.newPage();
	page.on("console", (m) => m.type() === "error" && (R.consoleErrors ??= []).push(m.text().slice(0, 200)));
	page.on("pageerror", (e) => { (R.pageErrors ??= []).push(String(e).slice(0, 200)); console.error(docName, "pageerror", e); });
	await page.route((url) => url.pathname === "/vendor/solid/solid.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: solidSrc }));
	if (COUNT_VIEWS) await page.route((url) => url.pathname === "/app/board.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: boardSrc }));
	await page.route((url) => url.pathname === "/core/evaluate.js" && !url.search, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: patchedEval }));
	await page.addInitScript(INIT.replace("window.__VIEWER__", JSON.stringify(viewer)));
	const cdp = await context.newCDPSession(page);
	await cdp.send("Performance.enable");
	await cdp.send("Network.enable");
	await cdp.send("Profiler.enable");
	await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
	let wsFrames = [];
	cdp.on("Network.webSocketFrameSent", (e) => wsFrames.push({ dir: "sent", t: e.timestamp, bytes: e.response.payloadData.length, data: e.response.payloadData.slice(0, 300) }));
	cdp.on("Network.webSocketFrameReceived", (e) => wsFrames.push({ dir: "recv", t: e.timestamp, bytes: e.response.payloadData.length, data: e.response.payloadData.slice(0, 300) }));

	const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
	const raf = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(performance.now()))));
	const now = () => page.evaluate(() => performance.now());
	const domCount = () => page.evaluate(() => document.getElementsByTagName("*").length);

	async function measure(name, fn, settle = 600) {
		await sleep(300);
		const m0 = await metrics();
		const t0 = await now();
		const solid0 = await page.evaluate(() => ({ ...__solid }));
		const evalBefore = await page.evaluate(() => ({ ticks: __evalStats.ticks.length, nodes: __evalStats.nodes, byComp: JSON.parse(JSON.stringify(__evalStats.byComp)) }));
		wsFrames = [];
		if (!NOPROF) await cdp.send("Profiler.start");
		const wall0 = Date.now();
		let info = {};
		let error = null;
		try { info = (await fn()) ?? {}; } catch (e) { error = String(e).slice(0, 300); }
		const wall = Date.now() - wall0;
		await sleep(settle);
		const file = NOPROF ? null : `${OUT}${docName}--${name}.cpuprofile`;
		if (!NOPROF) await writeFile(file, JSON.stringify((await cdp.send("Profiler.stop")).profile));
		const t1 = await now();
		const m1 = await metrics();
		const pageData = await page.evaluate(([t0, t1, b]) => {
			const fr = __frames.filter((t) => t >= t0 && t <= t1);
			const deltas = fr.slice(1).map((t, i) => t - fr[i]);
			const ticks = __evalStats.ticks.slice(b.ticks);
			const byComp = {};
			for (const [c, v] of Object.entries(__evalStats.byComp)) { const o = b.byComp[c] ?? { n: 0, ms: 0 }; if (v.n > o.n) byComp[c] = { n: v.n - o.n, ms: +(v.ms - o.ms).toFixed(2) }; }
			const ev = {};
			for (const e of __ev) if (e.t0 >= t0 && e.t0 <= t1) (ev[e.type] ??= []).push(e.ms);
			const nodeViews = {};
			for (const e of __ev) if (e.type === "pointermove" && e.t0 >= t0 && e.t0 <= t1) for (const [k, n] of Object.entries(e.nodeViews)) nodeViews[k] = (nodeViews[k] ?? 0) + n;
			return { deltas, ticks, byComp, ev, nodeViews, longtasks: __longtasks.filter((l) => l.start >= t0 && l.start <= t1) };
		}, [t0, t1, evalBefore]);
		const solid1 = await page.evaluate(() => ({ ...__solid }));
		const solidDelta = { runs: solid1.runs - solid0.runs, cleans: solid1.cleans - solid0.cleans, creates: solid1.creates - solid0.creates };
		const d = (k) => +((m1[k] ?? 0) - (m0[k] ?? 0)).toFixed(4);
		const sent = wsFrames.filter((f) => f.dir === "sent"), recv = wsFrames.filter((f) => f.dir === "recv");
		// server round-trip per transaction: sent transaction id -> received transaction entry with same id
		const rtt = [];
		for (const s of sent) {
			const id = s.data.match(/"transaction":\{"id":"([^"]+)"/)?.[1];
			if (!id) continue;
			const r = recv.find((f) => f.data.includes(id) && f.t >= s.t);
			if (r) rtt.push(+((r.t - s.t) * 1000).toFixed(2));
		}
		R.interactions[name] = {
			...info, error, wallMs: wall,
			nodeViewsDuringMoves: pageData.nodeViews,
			frames: stats(pageData.deltas),
			eventToNextTaskMs: Object.fromEntries(Object.entries(pageData.ev).map(([k, v]) => [k, stats(v)])),
			longTasks: { count: pageData.longtasks.length, totalMs: +pageData.longtasks.reduce((a, l) => a + l.dur, 0).toFixed(1), maxMs: +Math.max(0, ...pageData.longtasks.map((l) => l.dur)).toFixed(1) },
			cdp: { TaskDuration: d("TaskDuration"), ScriptDuration: d("ScriptDuration"), LayoutDuration: d("LayoutDuration"), RecalcStyleDuration: d("RecalcStyleDuration"), LayoutCount: d("LayoutCount"), RecalcStyleCount: d("RecalcStyleCount") },
			eval: { ticks: pageData.ticks.length, nodesEvaluated: pageData.ticks.reduce((a, t) => a + t.nodes, 0), runMs: stats(pageData.ticks.map((t) => t.run)), onResultsMs: stats(pageData.ticks.map((t) => t.onResults)), dirtyPerTick: stats(pageData.ticks.map((t) => t.dirty)), totalNodes: pageData.ticks[0]?.total, byComp: pageData.byComp },
			ws: { sent: sent.length, sentBytes: sent.reduce((a, f) => a + f.bytes, 0), recv: recv.length, recvBytes: recv.reduce((a, f) => a + f.bytes, 0), maxSent: Math.max(0, ...sent.map((f) => f.bytes)), maxRecv: Math.max(0, ...recv.map((f) => f.bytes)), kindsSent: count(sent.map((f) => f.data.match(/"type":"(\w+)"/)?.[1])), kindsRecv: count(recv.map((f) => f.data.match(/"type":"(\w+)"/)?.[1])), transactionRttMs: rtt },
			domNodes: await domCount(),
			solid: solidDelta,
			profile: file,
		};
		console.log(docName, name, JSON.stringify({ frames: R.interactions[name].frames, lt: R.interactions[name].longTasks, err: error }));
	}
	const count = (arr) => arr.reduce((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {});

	// ---- load
	if (!NOPROF) await cdp.send("Profiler.start");
	const loadT0 = Date.now();
	await page.goto(`${ORIGIN}/d/${docName}`);
	await page.waitForFunction(() => window.__publisherReady === true, null, { timeout: 60000 });
	const readyMs = Date.now() - loadT0;
	await page.waitForFunction(() => __evalStats.ticks.length > 0, null, { timeout: 60000 });
	await raf(); await raf();
	const firstRenderMs = Date.now() - loadT0;
	// settle: wait until no eval tick for 1.5s (max 20s)
	let last = -1, quietSince = Date.now();
	while (Date.now() - quietSince < 1500 && Date.now() - loadT0 < 25000) {
		const n = await page.evaluate(() => __evalStats.ticks.length);
		if (n !== last) (last = n), (quietSince = Date.now());
		await sleep(100);
	}
	if (!NOPROF) await writeFile(`${OUT}${docName}--load.cpuprofile`, JSON.stringify((await cdp.send("Profiler.stop")).profile));
	const loadData = await page.evaluate(() => ({ nav: performance.getEntriesByType("navigation")[0]?.toJSON(), ticks: __evalStats.ticks, docAt: __docAt, longtasks: __longtasks, byComp: __evalStats.byComp, frames: __frames }));
	const gl = await page.evaluate(() => { const c = document.createElement("canvas").getContext("webgl"); if (!c) return "no webgl"; const e = c.getExtension("WEBGL_debug_renderer_info"); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); });
	const fd = loadData.frames.slice(1).map((t, i) => t - loadData.frames[i]);
	R.load = {
		readyMs, firstRenderMs, settledMs: quietSince - loadT0, docMessageAtMs: +loadData.docAt?.toFixed(1),
		domContentLoaded: +loadData.nav?.domContentLoadedEventEnd?.toFixed(1),
		firstTick: loadData.ticks[0], ticks: loadData.ticks.length, tickRunMs: stats(loadData.ticks.map((t) => t.run)), tickOnResultsMs: stats(loadData.ticks.map((t) => t.onResults)),
		longTasks: { count: loadData.longtasks.length, totalMs: +loadData.longtasks.reduce((a, l) => a + l.dur, 0).toFixed(1), maxMs: +Math.max(0, ...loadData.longtasks.map((l) => l.dur)).toFixed(1) },
		byComp: Object.fromEntries(Object.entries(loadData.byComp).map(([k, v]) => [k, { n: v.n, ms: +v.ms.toFixed(1) }]).sort((a, b) => b[1].ms - a[1].ms)),
		frames: stats(fd), webgl: gl, domNodes: await domCount(),
		profile: `${OUT}${docName}--load.cpuprofile`,
	};
	console.log(docName, "load", JSON.stringify({ readyMs, firstRenderMs, settled: R.load.settledMs, ticks: R.load.ticks, gl }));
	await page.screenshot({ path: `${OUT}${docName}--loaded.png` });

	// ---- idle baseline
	await measure("idle-2s", async () => { await sleep(2000); });

	const rectOf = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
	const topIs = (x, y, sel) => page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, sel]);

	// ---- scrub a number field in the Inspector
	await measure("inspector-scrub-40", async () => {
		const box = await page.evaluate(() => {
			const ins = [...document.querySelectorAll(".inspector input[type=number]")].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top > 0 && r.bottom < innerHeight; });
			const i = ins[0];
			if (!i) return null;
			const r = i.getBoundingClientRect();
			const label = i.closest(".field, .slot, div")?.querySelector("label")?.textContent;
			return { x: r.left + r.width / 2, y: r.top + r.height / 2, label, n: ins.length };
		});
		if (!box) throw new Error("no visible number input in inspector");
		await page.mouse.move(box.x, box.y);
		await page.mouse.down();
		const lat = [];
		for (let i = 1; i <= 40; i++) { const a = Date.now(); await page.mouse.move(box.x + i * 4 + 4, box.y); await raf(); lat.push(Date.now() - a); }
		await page.mouse.up();
		return { field: box.label, stepLatencyMs: stats(lat) };
	});

	// ---- drag the target node by its title
	await measure("node-drag-50", async () => {
		const r = await rectOf(`.node[data-id="${target}"] .node-title`);
		if (!r) throw new Error("target title not found");
		const x = r.x + 20, y = r.y + r.h / 2;
		if (!(await topIs(x, y, `.node[data-id="${target}"] .node-title`))) throw new Error("target title covered");
		await page.mouse.move(x, y);
		await page.mouse.down();
		const lat = [];
		for (let i = 1; i <= 50; i++) { const a = Date.now(); await page.mouse.move(x + i * 3, y + i * 2); await raf(); lat.push(Date.now() - a); }
		await page.mouse.up();
		return { stepLatencyMs: stats(lat) };
	});

	// ---- also drag a frame node if present (heavy display)
	const frameId = await page.evaluate(() => { for (const n of document.querySelectorAll(".node.is-frame")) { const t = n.querySelector(".node-title").getBoundingClientRect(); if (t.top > 0 && t.left > 0 && t.right < innerWidth - 420 && t.bottom < innerHeight) { const e = document.elementFromPoint(t.left + 20, t.top + t.height / 2); if (e?.closest(".node-title") && e.closest(".node") === n) return n.dataset.id; } } return null; });
	if (frameId) await measure("frame-drag-50", async () => {
		const r = await rectOf(`.node[data-id="${frameId}"] .node-title`);
		const x = r.x + 20, y = r.y + r.h / 2;
		await page.mouse.move(x, y); await page.mouse.down();
		const lat = [];
		for (let i = 1; i <= 50; i++) { const a = Date.now(); await page.mouse.move(x + i * 3, y + i * 2); await raf(); lat.push(Date.now() - a); }
		await page.mouse.up();
		return { frame: frameId, stepLatencyMs: stats(lat) };
	});

	// ---- select: click 10 visible node titles
	await measure("select-click-10", async () => {
		const pts = await page.evaluate(() => {
			const out = [];
			for (const n of document.querySelectorAll(".node")) {
				const t = n.querySelector(".node-title")?.getBoundingClientRect();
				if (!t || t.width === 0) continue;
				const x = t.left + 20, y = t.top + t.height / 2;
				if (x < 0 || y < 0 || x > innerWidth - 420 || y > innerHeight - 60) continue;
				const e = document.elementFromPoint(x, y);
				if (e?.closest(".node-title") && e.closest(".node") === n) out.push({ id: n.dataset.id, x, y });
				if (out.length >= 10) break;
			}
			return out;
		});
		const lat = [];
		for (const p of pts) { const a = Date.now(); await page.mouse.click(p.x, p.y); await raf(); lat.push(Date.now() - a); await sleep(50); }
		return { clicked: pts.length, clickLatencyMs: stats(lat) };
	});

	// ---- connect: drag from an output port to another node's input, then undo
	await measure("connect-edge", async () => {
		const ports = await page.evaluate(() => {
			const vis = (e) => { const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return r.width > 0 && x > 0 && y > 0 && x < innerWidth - 420 && y < innerHeight - 60 && document.elementFromPoint(x, y) && e.contains(document.elementFromPoint(x, y)) ? { x, y, node: e.closest(".node").dataset.id } : null; };
			const outs = [...document.querySelectorAll(".port.output")].map(vis).filter(Boolean);
			const ins = [...document.querySelectorAll(".port.input:not(.connected)")].map((e) => ({ ...vis(e), input: e.dataset.input })).filter((p) => p.x);
			for (const o of outs) for (const i of ins) if (i.node !== o.node) return { o, i };
			return null;
		});
		if (!ports) throw new Error("no visible output/input port pair");
		const { o, i } = ports;
		await page.mouse.move(o.x, o.y); await page.mouse.down();
		for (let k = 1; k <= 20; k++) { await page.mouse.move(o.x + ((i.x - o.x) * k) / 20, o.y + ((i.y - o.y) * k) / 20); await raf(); }
		await page.mouse.up();
		await raf();
		return { from: o.node, to: i.node, input: i.input };
	});
	await measure("undo", async () => { await page.mouse.click(5, VH - 5).catch(() => {}); await page.keyboard.press("Meta+z"); await raf(); });

	// ---- add a node via the command bar, then delete it
	await measure("add-node-cmdk", async () => {
		await page.keyboard.press("Meta+k");
		await sleep(100);
		await page.keyboard.type("number", { delay: 20 });
		await page.keyboard.press("Enter");
		await raf(); await raf();
	});
	await measure("delete-node", async () => { await page.keyboard.press("Backspace"); await raf(); await raf(); });

	// ---- pan: drag empty background
	await measure("pan-drag-50", async () => {
		const pt = await page.evaluate(() => { for (let y = 120; y < innerHeight - 100; y += 37) for (let x = 60; x < innerWidth - 450; x += 41) { const e = document.elementFromPoint(x, y); if (e && (e.classList.contains("board") || e.classList.contains("board-content"))) return { x, y }; } return null; });
		if (!pt) throw new Error("no empty background spot");
		await page.mouse.move(pt.x, pt.y); await page.mouse.down();
		const lat = [];
		for (let i = 1; i <= 50; i++) { const a = Date.now(); await page.mouse.move(pt.x + i * 4, pt.y + i * 2); await raf(); lat.push(Date.now() - a); }
		await page.mouse.up();
		return { stepLatencyMs: stats(lat) };
	});

	// ---- wheel pan and ctrl-wheel zoom
	await measure("wheel-pan-30", async () => {
		await page.mouse.move(VW * 0.4, VH * 0.5);
		for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, 20); await raf(); }
	});
	await measure("zoom-ctrl-wheel-30", async () => {
		await page.mouse.move(VW * 0.4, VH * 0.5);
		for (let i = 0; i < 30; i++) { await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: VW * 0.4, y: VH * 0.5, deltaX: 0, deltaY: i < 15 ? -10 : 10, modifiers: 2 }); await raf(); }
	});

	// ---- tune mode + outline rows
	await measure("outline-tune", async () => {
		await page.mouse.click(5, VH - 5).catch(() => {});
		await page.keyboard.press("t");
		await sleep(400);
		const f = await page.evaluate(() => { for (const n of document.querySelectorAll(".node.is-frame")) { const r = n.getBoundingClientRect(); const l = Math.max(r.left, 0), t = Math.max(r.top, 0), rr = Math.min(r.right, innerWidth - 5), b = Math.min(r.bottom, innerHeight - 60); if (rr - l < 10 || b - t < 10) continue; for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.8], [0.2, 0.8], [0.8, 0.2]]) { const x = l + (rr - l) * fx, y = t + (b - t) * fy; if (document.elementFromPoint(x, y)?.closest(".node") === n) return { x, y, id: n.dataset.id }; } } return { none: true, frames: document.querySelectorAll(".node.is-frame").length }; });
		if (f.none) { await page.screenshot({ path: OUT + docName + "--tune.png" }); throw new Error("no frame visible in tune mode, frames=" + f.frames); }
		await page.mouse.click(f.x, f.y);
		await sleep(400);
		const rows = await page.evaluate(() => [...document.querySelectorAll(".outline-row")].slice(0, 12).map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2, ok: r.width > 0 && r.top > 0 && r.bottom < innerHeight }; }).filter((r) => r.ok));
		const lat = [];
		for (const r of rows) { const a = Date.now(); await page.mouse.click(r.x, r.y); await raf(); lat.push(Date.now() - a); await sleep(50); }
		return { frame: f.id, rowsClicked: rows.length, clickLatencyMs: stats(lat), outlineDisplays: await page.evaluate(() => document.querySelectorAll(".outline-display").length) };
	});
	await page.keyboard.press("Escape").catch(() => {});
	await page.keyboard.press("s").catch(() => {});

	// ---- evaluation in isolation (same page, separate evaluator / ephemeral resources)
	R.isolation = await page.evaluate(async ({ target }) => {
		const ev = await import("/core/evaluate.js");
		const ops = await import("/core/operations.js");
		const files = await (await fetch("/api/components")).json();
		const components = {};
		await Promise.all(files.map(async (f) => { try { const m = await import(`/components/${f}`); components[m.id] = m; } catch {} }));
		const doc = window.__lastDoc;
		const T = (f, n) => { const ts = []; for (let i = 0; i < n; i++) { const a = performance.now(); f(); ts.push(performance.now() - a); } ts.sort((a, b) => a - b); return { median: +ts[Math.floor(ts.length / 2)].toFixed(2), min: +ts[0].toFixed(2), max: +ts.at(-1).toFixed(2), n }; };
		const out = {};
		out.docJsonBytes = JSON.stringify(doc).length;
		out.structuredClone = T(() => structuredClone(doc), 30);
		out.applyTransactionMove = T(() => ops.applyTransaction(doc, { operations: [{ type: "set", path: ["nodes", target, "x"], value: 1 }] }), 30);
		// full evaluate (fresh ephemeral resources each time)
		__evalStats.byComp = {};
		out.fullEvaluate = T(() => ev.evaluate(doc, components), 3);
		out.fullEvaluateByComp = Object.fromEntries(Object.entries(__evalStats.byComp).map(([k, v]) => [k, { n: v.n, ms: +(v.ms / 3).toFixed(2) }]).sort((a, b) => b[1].ms - a[1].ms).slice(0, 12));
		// incremental evaluator
		let queued = null;
		const e = ev.createEvaluator(components, { schedule: (f) => (queued = f) });
		const tick = () => { const f = queued; queued = null; const a = performance.now(); f?.(); return performance.now() - a; };
		e.update(doc); out.incrementalFirst = +tick().toFixed(2);
		e.update(structuredClone(doc)); out.incrementalNoChangeClone = +tick().toFixed(2);
		// single param change on target
		const field = Object.entries(components[doc.nodes[target].component].schema ?? {}).find(([, v]) => v.kind === "number")?.[0];
		const times = [], nodes = [];
		let cur = doc;
		for (let i = 0; i < 10; i++) {
			const value = (cur.nodes[target].data?.[field] ?? 0) + 1;
			const op = field in (cur.nodes[target].data ?? {}) ? "set" : "insert";
			cur = ops.applyTransaction(cur, { operations: [{ type: op, path: ["nodes", target, "data", field], value }] });
			const n0 = __evalStats.nodes; e.update(cur); times.push(tick()); nodes.push(__evalStats.nodes - n0);
		}
		times.sort((a, b) => a - b);
		out.singleParamChange = { field, median: +times[5].toFixed(2), max: +times.at(-1).toFixed(2), nodesEvaluatedPerTick: nodes[5] };
		const mt = [];
		for (let i = 0; i < 10; i++) { cur = ops.applyTransaction(cur, { operations: [{ type: "set", path: ["nodes", target, "x"], value: i }] }); const n0 = __evalStats.nodes; e.update(cur); mt.push([tick(), __evalStats.nodes - n0]); }
		mt.sort((a, b) => a[0] - b[0]);
		out.positionOnlyChange = { median: +mt[5][0].toFixed(2), max: +mt.at(-1)[0].toFixed(2), nodesEvaluatedPerTick: mt[5][1] };
		e.dispose();
		return out;
	}, { target }).catch((err) => ({ error: String(err) }));
	console.log(docName, "isolation", JSON.stringify(R.isolation));
	await context.close();
	return R;
}

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED ? false : true, args: ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-precise-memory-info"] });
const all = [];
for (const d of process.argv.slice(2)) {
	try { all.push(await run(d, browser)); } catch (e) { console.error(d, e); all.push({ doc: d, fatal: String(e) }); }
	await writeFile(`${OUT}results-${process.env.TAG ?? "run"}.json`, JSON.stringify(all, null, 1));
}
await browser.close();
