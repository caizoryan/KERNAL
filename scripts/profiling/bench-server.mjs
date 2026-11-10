// Times the server's Document service (read-only import from the repo) on copies of documents,
// and the websocket round trip against the private server on :4190.
import { createDocumentService } from "../../server/document-service.js";
import WebSocket from "ws";
import { stat } from "node:fs/promises";
const dir = (process.env.BENCH_DOCS ?? (() => { throw new Error("BENCH_DOCS (a scratch copy of documents/) is required"); })()).replace(/\/?$/, "/");
const svc = createDocumentService({ dir, snapshotInterval: 1e9 });
const st = (a) => { const s = [...a].sort((x, y) => x - y); return { median: +s[Math.floor(s.length / 2)].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), max: +s.at(-1).toFixed(2) }; };
const out = {};
for (const name of process.argv.slice(2)) {
	const r = {};
	const size = async (f) => (await stat(`${dir}${name}/${f}`)).size;
	r.documentJsonBytes = await size("document.json");
	r.logBytesBefore = await size("log.jsonl");
	let t = performance.now();
	await svc.open(name);
	r.openMs = +(performance.now() - t).toFixed(1);
	const doc = await svc.read(name);
	r.logEntries = (await svc.log(name)).length;
	r.nodes = Object.keys(doc.nodes).length;
	r.docBytes = JSON.stringify(doc).length;
	const id = Object.keys(doc.nodes)[0];
	const times = [];
	for (let i = 0; i < 50; i++) {
		t = performance.now();
		await svc.apply(name, { id: `b${i}`, name: "move", author: "bench", operations: [{ type: "set", path: ["nodes", id, "x"], value: i }] });
		times.push(performance.now() - t);
	}
	r.applyMs = st(times);
	const snaps = [];
	for (let i = 0; i < 5; i++) { t = performance.now(); await svc.snapshot(name); snaps.push(performance.now() - t); }
	r.snapshotMs = st(snaps);
	r.logBytesAfter = await size("log.jsonl");
	r.bytesPerLogEntry = Math.round((r.logBytesAfter - r.logBytesBefore) / 50);
	out[name] = r;
}
svc.close();
// websocket round trip on the running private server (documents in docs-copy)
async function rtt(name) {
	const ws = new WebSocket(`ws://127.0.0.1:${process.env.PORT ?? 4190}/ws`);
	await new Promise((r) => ws.on("open", r));
	const pending = new Map();
	let subscribed;
	const ready = new Promise((r) => (subscribed = r));
	let docMsgBytes = 0;
	ws.on("message", (raw) => {
		const m = JSON.parse(raw);
		if (m.type === "document") (docMsgBytes = raw.length), subscribed(m.document);
		if (m.type === "transaction") pending.get(m.entry.id)?.(raw.length);
	});
	let t = performance.now();
	ws.send(JSON.stringify({ type: "subscribe", document: name, viewer: "bench", headless: true }));
	const doc = await ready;
	const subscribeMs = performance.now() - t;
	const id = Object.keys(doc.nodes)[0];
	const times = [];
	let entryBytes = 0;
	for (let i = 0; i < 50; i++) {
		const tid = `rt${Date.now()}${i}`;
		t = performance.now();
		const p = new Promise((r) => pending.set(tid, r));
		ws.send(JSON.stringify({ type: "transaction", transaction: { id: tid, name: "move", author: "bench", operations: [{ type: "set", path: ["nodes", id, "x"], value: i }] } }));
		entryBytes = await p;
		times.push(performance.now() - t);
	}
	ws.close();
	return { subscribeMs: +subscribeMs.toFixed(1), documentMessageBytes: docMsgBytes, transactionRoundTripMs: st(times), broadcastEntryBytes: entryBytes };
}
for (const name of process.argv.slice(2)) out[name].ws = await rtt(name).catch((e) => String(e));
console.log(JSON.stringify(out, null, 1));
