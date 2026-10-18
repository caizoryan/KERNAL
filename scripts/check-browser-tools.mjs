// Opt-in browser integration check: runs a separate server and temporary Document, never live files.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "publisher-browser-tools-"));
const artifacts = join(dir, "screenshots");
await mkdir(artifacts);
const probe = `ticket15-probe-${randomUUID().slice(0, 8)}`;
const probePath = join(root, "components", `${probe}.js`);
const helperPath = join(root, "core", `${probe}-helper.js`);
const port = Number(process.env.TEST_PORT ?? 0);
let origin;
const document = {
	nodes: {
		n: { component: "number", x: 20, y: 20, data: { value: 30 } },
		c: { component: "circle", x: 280, y: 20, data: { x: 50, y: 60, fill: "red" } },
		f: { component: "frame", x: 560, y: 20, data: { width: 300, height: 200 } },
		t: { component: "time", x: 20, y: 300, data: {} },
	},
	edges: {
		a: { from: { node: "n", output: "value" }, to: { node: "c", input: "radius" } },
		b: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
	},
	variables: {},
	functions: {},
};
await mkdir(join(dir, "sketch"));
await writeFile(join(dir, "sketch", "document.json"), JSON.stringify({ logPosition: 0, document }));
const server = spawn(process.execPath, ["server/main.js"], {
	cwd: root,
	env: { ...process.env, PORT: String(port), DOCUMENTS_DIR: dir },
	stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
server.stdout.on("data", (chunk) => (output += chunk));
server.stderr.on("data", (chunk) => (output += chunk));
let browser, client;
async function call(name, args = {}) {
	const result = await client.callTool({ name, arguments: { document: "sketch", ...args } });
	assert.ok(!result.isError, `${name}: ${result.content?.find((c) => c.type === "text")?.text}`);
	return result;
}
async function json(name, args) {
	return JSON.parse((await call(name, args)).content.find((c) => c.type === "text").text);
}
async function screenshot(target, source, width, height, viewer) {
	const result = await call("screenshot", { target, ...(target === "frame" ? { node: "f" } : {}), ...(viewer ? { viewer } : {}) });
	const image = result.content.find((c) => c.type === "image"),
		metadata = JSON.parse(result.content.find((c) => c.type === "text").text);
	assert.equal(metadata.source, source);
	assert.equal(image.mimeType, "image/png");
	const bytes = Buffer.from(image.data, "base64");
	assert.equal(bytes.subarray(1, 4).toString(), "PNG");
	assert.equal(bytes.readUInt32BE(16), width);
	assert.equal(bytes.readUInt32BE(20), height);
	await writeFile(join(artifacts, `${source}-${target}${viewer ? `-${viewer}` : ""}.png`), bytes);
	return image.data;
}
try {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (server.exitCode !== null) throw Error(output);
		const address = output.match(/local-publisher on http:\/\/localhost:(\d+)/);
		if (address) {
			origin = `http://127.0.0.1:${address[1]}`;
			break;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.ok(origin, `isolated test server did not start: ${output}`);
	client = new Client({ name: "browser-tools-check", version: "1.0.0" });
	await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
	const names = (await client.listTools()).tools.map((t) => t.name);
	for (const name of ["get_outputs", "screenshot", "reload_components"]) assert.ok(names.includes(name));
	const options = { headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) };
	try {
		browser = await chromium.launch(options);
	} catch (error) {
		if (process.env.CHROME_PATH) throw error;
		browser = await chromium.launch({ ...options, channel: "chrome" });
	}
	const page = await browser.newPage({ viewport: { width: 900, height: 650 } });
	const pageErrors = [];
	page.on("pageerror", (error) => pageErrors.push(error.message));
	await page.goto(`${origin}/d/sketch`);
	await page.waitForFunction(() => window.__publisherReady);
	await page.evaluate(async () => {
		const { clock } = await import("/app/clock.js");
		clock.seek(7);
	});
	const time = await json("get_outputs", { node: "t" });
	assert.equal(time.source, "browser");
	assert.equal(time.time, 7);
	assert.equal((await client.callTool({ name: "get_outputs", arguments: { document: "sketch", node: "missing" } })).isError, true);
	const result = await json("get_outputs", { node: "c" });
	assert.equal(result.source, "browser");
	assert.equal(result.outputs.marks[0].radius, 30);
	assert.ok(result.inputs && Array.isArray(result.wired));
	const frame = await screenshot("frame", "browser", 300, 200);
	const framePixel = await page.evaluate(async (data) => {
		const img = new Image();
		img.src = `data:image/png;base64,${data}`;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = 300;
		canvas.height = 200;
		const context = canvas.getContext("2d");
		context.drawImage(img, 0, 0);
		return [...context.getImageData(50, 60, 1, 1).data];
	}, frame);
	assert.deepEqual(framePixel, [255, 0, 0, 255]);
	const view = await screenshot("view", "browser", 900, 650);
	const coloured = await page.evaluate(async (data) => {
		const img = new Image();
		img.src = `data:image/png;base64,${data}`;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = 900;
		canvas.height = 650;
		const context = canvas.getContext("2d");
		context.drawImage(img, 0, 0);
		const pixels = context.getImageData(0, 0, 900, 650).data;
		const colours = new Set();
		for (let i = 0; i < pixels.length; i += 400) colours.add([...pixels.slice(i, i + 4)].join());
		return colours.size;
	}, view);
	assert.ok(coloured > 5, `view screenshot must contain rendered content, got ${coloured} colours`);
	console.log("open browser: outputs and both PNG captures verified");
	await json("apply_transaction", {
		name: "choose SVG",
		operations: [{ type: "insert", path: ["nodes", "f", "data", "renderer"], value: "svg" }],
	});
	await page.waitForSelector('[data-id="f"] .frame svg');
	await page.evaluate(() => document.querySelector('[data-id="f"] .frame svg circle').setAttribute("fill", "blue"));
	const svgCapture = await screenshot("frame", "browser", 300, 200);
	const svgPixel = await page.evaluate(async (data) => {
		const img = new Image();
		img.src = `data:image/png;base64,${data}`;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = 300;
		canvas.height = 200;
		const context = canvas.getContext("2d");
		context.drawImage(img, 0, 0);
		return [...context.getImageData(50, 60, 1, 1).data];
	}, svgCapture);
	assert.deepEqual(svgPixel, [0, 0, 255, 255], "Frame capture must use the displayed SVG, not re-evaluate or render marks through Canvas");
	await json("apply_transaction", {
		name: "choose Canvas",
		operations: [{ type: "set", path: ["nodes", "f", "data", "renderer"], value: "canvas" }],
	});

	await writeFile(
		probePath,
		`export const id=${JSON.stringify(
			probe
		)};export const schema={};export const inputs={};export const outputs={value:{kind:'number'}};export const transform=()=>({value:123});`
	);
	const reloaded = await json("reload_components");
	assert.ok(reloaded.viewers.some((v) => v.components.includes(probe)));
	await json("apply_transaction", {
		name: "add new component",
		operations: [{ type: "insert", path: ["nodes", "probe"], value: { component: probe, x: 20, y: 450, data: {} } }],
	});
	assert.equal((await json("get_outputs", { node: "probe" })).outputs.value, 123);
	await writeFile(
		probePath,
		`export const id=${JSON.stringify(
			probe
		)};export const schema={};export const inputs={};export const outputs={value:{kind:'number'}};export const transform=()=>({value:456});`
	);
	await json("reload_components");
	assert.equal((await json("get_outputs", { node: "probe" })).outputs.value, 456);
	await writeFile(helperPath, "export const value = 123;");
	await writeFile(
		probePath,
		`import {value} from '../core/${probe}-helper.js'; export const id=${JSON.stringify(
			probe
		)}; export const schema={}; export const inputs={}; export const outputs={value:{kind:'number'}}; export const transform=()=>({value});`
	);
	await json("reload_components");
	assert.equal((await json("get_outputs", { node: "probe" })).outputs.value, 123);
	await writeFile(helperPath, "export const value = 789;");
	await json("reload_components");
	assert.equal((await json("get_outputs", { node: "probe" })).outputs.value, 789);

	assert.equal(await page.locator(`[data-id="probe"]`).count(), 1);
	console.log("component hot reload: new and modified modules evaluate without page reload");
	assert.deepEqual(pageErrors, []);
	await page.close();
	await browser.close();
	browser = null;
	const fallback = await json("get_outputs", { node: "probe" });
	assert.equal(fallback.source, "headless");
	assert.equal(fallback.outputs.value, 789);
	assert.equal((await json("get_outputs", { node: "t" })).time, 0);
	await screenshot("frame", "headless", 300, 200);
	await screenshot("view", "headless", 900, 650);
	// A real viewer must win even after a managed client already exists.
	try {
		browser = await chromium.launch(options);
	} catch (error) {
		if (process.env.CHROME_PATH) throw error;
		browser = await chromium.launch({ ...options, channel: "chrome" });
	}
	const secondPage = await browser.newPage({ viewport: { width: 700, height: 500 } });
	await secondPage.goto(`${origin}/d/sketch`);
	await secondPage.waitForFunction(() => window.__publisherReady);
	const secondViewer = await json("get_outputs", { node: "c" });
	assert.equal(secondViewer.source, "browser");
	await secondPage.close();
	await browser.close();
	browser = null;
	await Promise.all([screenshot("view", "headless", 900, 650, time.viewer), screenshot("view", "headless", 700, 500, secondViewer.viewer)]);
	console.log("viewer routing: live browser preference and concurrent offline-view captures verified");

	await writeFile(probePath, "invalid component javascript !");
	await json("reload_components");
	const failed = await json("get_outputs", { node: "probe" });
	assert.match(failed.error, /failed to load/);
	assert.equal((await json("get_outputs", { node: "c" })).outputs.marks[0].radius, 30);
	assert.equal((await json("get_log", { limit: 100 })).length, 3, "inspection and reload must not append Document transactions");
	assert.deepEqual((await json("get_document")).nodes.probe.data, {});
	console.log("headless fallback: outputs, PNGs and isolated component-load errors verified");
	console.log(`screenshots: ${artifacts}`);
} finally {
	if (client) await client.close();
	if (browser) await browser.close();
	if (server.exitCode === null) {
		server.kill("SIGTERM");
		await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 5000))]);
		if (server.exitCode === null) server.kill("SIGKILL");
	}
	await rm(probePath, { force: true });
	await rm(helperPath, { force: true });
	if (output.includes("Error")) console.log("server output:", output);
}
