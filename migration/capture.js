// Capture harness: runs the old app once, unmodified, in headless Chrome, and records the marks
// (the old app's command lists) each of its canvases received for a document. Nothing inside `old/` is
// written: the old app is served read-only by a small server here, with one extra page that
// loads it alongside a probe module, and its only network import (pdf.js from esm.sh, used to
// preview PDFs, never to make marks) is answered with a stub so the capture runs offline.
//
// Chrome is driven over the DevTools protocol with Node's built-in WebSocket. Set CHROME_PATH
// if Chrome is not at the usual macOS location.

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join, normalize, extname } from "node:path";
import { tmpdir } from "node:os";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FRAMES = ["canvas", "pdfCanvas", "canvasCollector"];
const SETTLE = 3000; // ms the canvases' marks must stay unchanged to count as evaluated
const TIMEOUT = 90_000;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".otf": "font/otf", ".ttf": "font/ttf", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };

// The old index.html, plus the probe. Both modules import /state.js, so they share its store.
const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body>
<script type="module" src="./script.js"></script><script type="module" src="./__probe.js"></script></body></html>`;

const PROBE = `import { store, registery } from "./state.js";
const FRAMES = ${JSON.stringify(FRAMES)};
window.__refresh = () => registery.refreshData();
window.__frames = () => {
	const frames = {};
	for (const node of store.get(["data", "nodes"])) {
		if (!FRAMES.includes(node.type)) continue;
		frames[node.id] = { component: node.type, draw: node.data?.draw ?? [] };
		if (node.type === "canvasCollector") frames[node.id].index = node.data?.index ?? 0;
	}
	return JSON.stringify(frames);
};`;

const PDFJS_STUB = "export const getDocument = () => ({ promise: new Promise(() => {}) }); export default {};";

// Returns { [name]: { frames } } for each named document in `<old>/fs`.
export async function captureOldMarks(old, names) {
	const server = await serveOldApp(old);
	const chrome = await launchChrome();
	try {
		const captured = {};
		for (const name of names) {
			captured[name] = { frames: await capture(chrome, `http://127.0.0.1:${server.address().port}/__capture.html#${name}`) };
			console.log(`captured ${name}: ${Object.keys(captured[name].frames).length} canvases`);
		}
		return captured;
	} finally {
		await chrome.close();
		server.close();
	}
}

function serveOldApp(old) {
	const roots = { "/fs/": join(old, "fs"), "/": join(old, "public") };
	const server = createServer(async (request, response) => {
		const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
		if (path === "/__capture.html") return send(response, 200, "text/html", PAGE);
		if (path === "/__probe.js") return send(response, 200, "text/javascript", PROBE);
		const prefix = Object.keys(roots).find((root) => path.startsWith(root));
		const file = normalize(join(roots[prefix], path.slice(prefix.length)));
		if (!file.startsWith(roots[prefix])) return send(response, 404, "text/plain", "not found");
		readFile(file).then(
			(body) => send(response, 200, TYPES[extname(file)] ?? "application/octet-stream", body),
			() => send(response, 404, "text/plain", "not found"),
		);
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function send(response, status, type, body) {
	response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
	response.end(body);
}

async function launchChrome() {
	const profile = await mkdtemp(join(tmpdir(), "capture-chrome-"));
	const process = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--window-size=1600,1000", "about:blank"], { stdio: "ignore" });
	const port = await devToolsPort(profile);
	const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
	const socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
	await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));

	let next = 0;
	const waiting = new Map();
	const listeners = [];
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		if (message.id !== undefined) {
			const { resolve, reject } = waiting.get(message.id);
			waiting.delete(message.id);
			message.error ? reject(new Error(message.error.message)) : resolve(message.result);
		} else for (const listener of listeners) listener(message);
	};
	const send = (method, params = {}) =>
		new Promise((resolve, reject) => {
			const id = ++next;
			waiting.set(id, { resolve, reject });
			socket.send(JSON.stringify({ id, method, params }));
		});

	// The old app's own errors are reported, since they shape what it drew.
	listeners.push(({ method, params }) => {
		if (method === "Runtime.exceptionThrown") console.error("  old app error:", params.exceptionDetails.exception?.description?.split("\n")[0] ?? params.exceptionDetails.text);
	});

	// Offline: esm.sh gets the pdf.js stub, every other remote request fails.
	listeners.push(({ method, params }) => {
		if (method !== "Fetch.requestPaused") return;
		if (params.request.url.startsWith("https://esm.sh/")) {
			send("Fetch.fulfillRequest", {
				requestId: params.requestId,
				responseCode: 200,
				responseHeaders: [{ name: "content-type", value: "text/javascript" }, { name: "access-control-allow-origin", value: "*" }],
				body: Buffer.from(PDFJS_STUB).toString("base64"),
			});
		} else send("Fetch.failRequest", { requestId: params.requestId, errorReason: "InternetDisconnected" });
	});
	await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] }); // the old app itself is served over http
	await send("Runtime.enable");

	return {
		send,
		async close() {
			socket.close();
			process.kill();
			await new Promise((resolve) => process.once("exit", resolve));
			await rm(profile, { recursive: true, force: true });
		},
	};
}

async function devToolsPort(profile) {
	for (let tries = 0; tries < 100; tries++) {
		const text = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
		if (text) return Number(text.split("\n")[0]);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`Chrome did not start (looked for ${CHROME})`);
}

// Loads one document and lets it settle, then re-evaluates it the way the old app's ⌘↵ did
// until its canvases' marks no longer change. (Loading alone can leave canvases empty: the old
// app's buffer sync drops delivered values while a document loads.)
async function capture(chrome, url) {
	await chrome.send("Page.navigate", { url: "about:blank" });
	await chrome.send("Page.navigate", { url });
	let frames = await settled(chrome, url);
	for (let round = 0; round < 5; round++) {
		await chrome.send("Runtime.evaluate", { expression: "window.__refresh()" });
		const again = await settled(chrome, url);
		if (JSON.stringify(again) === JSON.stringify(frames)) return frames;
		frames = again;
	}
	throw new Error(`the old app's marks kept changing on ${url}`);
}

async function settled(chrome, url) {
	const started = Date.now();
	let last = null;
	let since = Date.now();
	while (Date.now() - started < TIMEOUT) {
		await new Promise((resolve) => setTimeout(resolve, 250));
		const { result } = await chrome.send("Runtime.evaluate", { expression: "window.__frames?.()", returnByValue: true });
		const frames = result.value;
		if (frames === undefined || frames === "{}") continue;
		if (frames !== last) (last = frames), (since = Date.now());
		else if (Date.now() - since >= SETTLE) return JSON.parse(frames);
	}
	throw new Error(`the old app did not settle on ${url}`);
}
