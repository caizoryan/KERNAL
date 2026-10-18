// Opt-in browser integration check: runs a separate server and temporary Document, never live files.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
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
		c: { component: "circle", x: 280, y: 20, data: { x: 50, y: 60, fill: "#ff0000" } },
		f: { component: "frame", x: 560, y: 20, data: { width: 300, height: 200 } },
		tx: { component: "text", x: 1040, y: 700, data: { fontFamily: "serif", fill: "green" } },
		t: { component: "time", x: 20, y: 300, data: {} },
		sl: { component: "slider", x: 20, y: 400, data: { min: 0, max: 10, step: 1, value: 2 } },
		gh: { component: "ghost", x: 560, y: 400, data: { paragraphs: [{ text: "hello", x: 5, y: 5, width: 50, height: 20 }] } },
		fo: { component: "fold", x: 800, y: 400, data: {} },
		pc: { component: "circle", x: 20, y: 700, data: { x: 50, y: 50, fill: "blue", stroke: "black" } },
		ps: { component: "string", x: 280, y: 700, data: { value: "rgb(0, 255, 0)", key: "fill" } },
		pr: { component: "rect", x: 560, y: 700, data: { fill: "red", stroke: "black" } },
		pl: { component: "line", x: 800, y: 700, data: { stroke: "red" } },
		pt: { component: "slider2D", x: 280, y: 400, data: { point: { x: 100, y: 100 } } },
		pe: { component: "rect", x: 1040, y: 400, data: { fill: "red", stroke: "black" } },
		pn: { component: "number", x: 1040, y: 560, data: { value: null } },
	},
	edges: {
		a: { from: { node: "n", output: "value" }, to: { node: "c", input: "radius" } },
		pw: { from: { node: "ps", output: "fill" }, to: { node: "pc", input: "fill" } },
		b: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
		pe: { from: { node: "pn", output: "value" }, to: { node: "pe", input: "fill" } },
	},
	variables: {},
	functions: {},
};
await mkdir(join(dir, "sketch"));
await writeFile(join(dir, "sketch", "document.json"), JSON.stringify({ logPosition: 0, document }));
// An editable Frame: two circles with Handles wired in; the second has `x` fed by an edge.
const editing = {
	nodes: {
		a: { component: "circle", x: 20, y: 20, data: { x: 60, y: 70, radius: 30 } },
		b: { component: "circle", x: 20, y: 200, data: { x: 0, y: 150, radius: 20 } },
		n: { component: "number", x: 20, y: 400, data: { value: 200 } },
		f: { component: "frame", x: 400, y: 20, data: { width: 300, height: 250 } },
	},
	edges: {
		e1: { from: { node: "a", output: "marks" }, to: { node: "f", input: "marks" } },
		e2: { from: { node: "a", output: "handle" }, to: { node: "f", input: "handle" } },
		e3: { from: { node: "b", output: "marks" }, to: { node: "f", input: "marks" } },
		e4: { from: { node: "b", output: "handle" }, to: { node: "f", input: "handle" } },
		e5: { from: { node: "n", output: "value" }, to: { node: "b", input: "x" } },
	},
	variables: {},
	functions: {},
};
await mkdir(join(dir, "editing"));
await writeFile(join(dir, "editing", "document.json"), JSON.stringify({ logPosition: 0, document: editing }));
// More Handles: a circle to resize, a circle whose radius is wired, a rect, and a line.
const shapes = {
	nodes: {
		a: { component: "circle", x: 20, y: 20, data: { x: 100, y: 100, radius: 40 } },
		w: { component: "circle", x: 20, y: 200, data: { x: 250, y: 250, radius: 5 } },
		n: { component: "number", x: 20, y: 400, data: { value: 20 } },
		r: { component: "rect", x: 20, y: 500, data: { x: 30, y: 200, width: 80, height: 50 } },
		l: { component: "line", x: 20, y: 600, data: { x1: 20, y1: 20, x2: 260, y2: 20 } },
		p: { component: "line", x: 20, y: 700, data: { points: [{ x: 20, y: 280 }, { x: 140, y: 280 }, { x: 140, y: 200 }] } },
		f: { component: "frame", x: 400, y: 20, data: { width: 300, height: 300 } },
	},
	edges: {
		...Object.fromEntries(["a", "w", "r", "l", "p"].flatMap((id) => [[`m${id}`, { from: { node: id, output: "marks" }, to: { node: "f", input: "marks" } }], [`h${id}`, { from: { node: id, output: "handle" }, to: { node: "f", input: "handle" } }]])),
		nw: { from: { node: "n", output: "value" }, to: { node: "w", input: "radius" } },
	},
	variables: {},
	functions: {},
};
await mkdir(join(dir, "shapes"));
await writeFile(join(dir, "shapes", "document.json"), JSON.stringify({ logPosition: 0, document: shapes }));
// A shader: a red rect through a fragment shader that inverts red and blue, with green set by the Clock's time.
const glFragment = "precision mediump float; varying vec2 vUv; uniform sampler2D uTexture; uniform float uTime; void main() { vec4 c = texture2D(uTexture, vUv); gl_FragColor = vec4(1.0 - c.r, uTime >= 1.0 ? 1.0 : 0.0, 1.0 - c.b, 1.0); }";
const gl = {
	nodes: {
		r: { component: "rect", x: 20, y: 20, data: { x: 0, y: 0, width: 100, height: 100, fill: "red" } },
		t: { component: "time", x: 20, y: 200, data: {} },
		s: { component: "shader", x: 300, y: 20, data: { width: 100, height: 100, fragment: glFragment } },
		f: { component: "frame", x: 600, y: 20, data: { width: 100, height: 100 } },
		b: { component: "number", x: 20, y: 400, data: { value: 1 } },
	},
	edges: {
		a: { from: { node: "r", output: "marks" }, to: { node: "s", input: "marks" } },
		b: { from: { node: "t", output: "seconds" }, to: { node: "s", input: "time" } },
		c: { from: { node: "s", output: "marks" }, to: { node: "f", input: "marks" } },
	},
	variables: {},
	functions: {},
};
await mkdir(join(dir, "gl"));
await writeFile(join(dir, "gl", "document.json"), JSON.stringify({ logPosition: 0, document: gl }));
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
async function expectData(nodeData, id, expected) {
	for (let attempt = 0; attempt < 50; attempt++) {
		const data = await nodeData(id);
		if (Object.entries(expected).every(([key, value]) => data[key] === value)) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.deepEqual(await nodeData(id), { ...(await nodeData(id)), ...expected });
}
async function expectEventually(check, message) {
	for (let attempt = 0; attempt < 50; attempt++) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.fail(message);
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
	// ---- editing in a Frame: select by clicking, drag the Handle's box, one undo step
	{
		const editor = await browser.newPage({ viewport: { width: 1100, height: 650 } });
		const errors = [];
		editor.on("pageerror", (error) => errors.push(error.message));
		await editor.goto(`${origin}/d/editing`);
		await editor.waitForFunction(() => window.__publisherReady);
		await editor.waitForSelector('[data-id="f"] .frame canvas');
		const nodeData = async (id) => (await json("get_document", { document: "editing" })).nodes[id].data;
		const logLength = async () => (await json("get_log", { document: "editing", limit: 100 })).length;
		const stage = async () => (await editor.locator('[data-id="f"] .frame-stage').boundingBox());
		const selected = () => editor.locator(".node.selected").evaluateAll((nodes) => nodes.map((n) => n.dataset.id));
		assert.equal(await editor.locator(".handle-box").count(), 0, "no Handle mounts until its node is selected");
		let box = await stage();
		await editor.mouse.click(box.x + 60, box.y + 70);
		assert.deepEqual(await selected(), ["a"], "clicking a circle in the Frame selects it on the Board");
		const handleBox = editor.locator(".handle-box");
		await handleBox.waitFor();
		const rect = await handleBox.boundingBox();
		assert.ok(Math.abs(rect.x - (box.x + 30)) < 1.5 && Math.abs(rect.width - 60) < 1.5, "bounding box sits over the circle's marks");
		const before = await logLength();
		await editor.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
		await editor.mouse.down();
		await editor.mouse.move(rect.x + rect.width / 2 + 20, rect.y + rect.height / 2 + 10, { steps: 4 });
		await editor.mouse.move(rect.x + rect.width / 2 + 40, rect.y + rect.height / 2 + 20, { steps: 4 });
		const live = await editor.locator(".handle-box").boundingBox();
		assert.ok(Math.abs(live.x - rect.x - 40) < 1.5, "the box follows the pointer live");
		assert.equal(await logLength(), before, "nothing is sent while dragging");
		await editor.mouse.up();
		await editor.waitForFunction(() => true);
		await expectData(nodeData, "a", { x: 100, y: 90 });
		assert.equal(await logLength(), before + 1, "a drag is one Transaction");
		await editor.keyboard.press("Control+z");
		await expectData(nodeData, "a", { x: 60, y: 70 });
		assert.equal((await nodeData("a")).radius, 30);

		// zoomed: pointer movement still maps to points
		await editor.keyboard.down("Control");
		await editor.mouse.move(box.x + 60, box.y + 70);
		await editor.mouse.wheel(0, -70);
		await editor.keyboard.up("Control");
		await editor.waitForTimeout(100);
		box = await stage();
		const zoom = box.width / 300;
		assert.ok(zoom > 1.2, `the Board zoomed (${zoom})`);
		const zoomed = await editor.locator(".handle-box").boundingBox();
		assert.ok(Math.abs(zoomed.width - 60 * zoom) < 2, "the box stays over its marks at any zoom");
		await editor.mouse.move(zoomed.x + zoomed.width / 2, zoomed.y + zoomed.height / 2);
		await editor.mouse.down();
		await editor.mouse.move(zoomed.x + zoomed.width / 2 + 30 * zoom, zoomed.y + zoomed.height / 2, { steps: 5 });
		await editor.mouse.up();
		await editor.waitForTimeout(100);
		const moved = await nodeData("a");
		assert.ok(Math.abs(moved.x - 90) < 0.5 && moved.y === 70, `drag at zoom ${zoom} moved by points, got ${moved.x},${moved.y}`);
		await editor.keyboard.press("Control+z");
		await expectData(nodeData, "a", { x: 60, y: 70 });

		// a wired axis stays locked
		box = await stage();
		await editor.mouse.click(box.x + 200 * zoom, box.y + 150 * zoom);
		assert.deepEqual(await selected(), ["b"]);
		const wiredBox = await editor.locator(".handle-box").boundingBox();
		await editor.mouse.move(wiredBox.x + wiredBox.width / 2, wiredBox.y + wiredBox.height / 2);
		await editor.mouse.down();
		await editor.mouse.move(wiredBox.x + wiredBox.width / 2 + 30, wiredBox.y + wiredBox.height / 2 + 30, { steps: 5 });
		await editor.mouse.up();
		await editor.waitForTimeout(100);
		const locked = await nodeData("b");
		assert.equal(locked.x, 0, "a wired x is never edited");
		assert.ok(Math.abs(locked.y - (150 + 30 / zoom)) < 0.5, `y follows the drag, got ${locked.y}`);

		// ⇧ click toggles; empty space clears
		await editor.keyboard.down("Shift");
		await editor.mouse.click(box.x + 60 * zoom, box.y + 70 * zoom);
		await editor.keyboard.up("Shift");
		assert.deepEqual((await selected()).sort(), ["a", "b"]);
		await editor.mouse.click(box.x + 290 * zoom, box.y + 240 * zoom);
		assert.deepEqual(await selected(), [], "clicking empty Frame space clears the selection");
		assert.equal(await editor.locator(".handle-box").count(), 0);
		assert.deepEqual(errors, []);
		await editor.close();
		console.log("editable Frame: select by clicking, drag the Handle at any zoom, locked wired axis, one undo step verified");
	}

	// ---- more Handles: resize a circle, a wired radius, resize a rect, drag a line endpoint
	{
		const shapesPage = await browser.newPage({ viewport: { width: 1100, height: 650 } });
		const errors = [];
		shapesPage.on("pageerror", (error) => errors.push(error.message));
		await shapesPage.goto(`${origin}/d/shapes`);
		await shapesPage.waitForFunction(() => window.__publisherReady);
		await shapesPage.waitForSelector('[data-id="f"] .frame canvas');
		const nodeData = async (id) => (await json("get_document", { document: "shapes" })).nodes[id].data;
		const logLength = async () => (await json("get_log", { document: "shapes", limit: 100 })).length;
		const box = await shapesPage.locator('[data-id="f"] .frame-stage').boundingBox();
		const dragFrom = async (x, y, dx, dy) => {
			await shapesPage.mouse.move(box.x + x, box.y + y);
			await shapesPage.mouse.down();
			await shapesPage.mouse.move(box.x + x + dx / 2, box.y + y + dy / 2, { steps: 3 });
			await shapesPage.mouse.move(box.x + x + dx, box.y + y + dy, { steps: 3 });
			await shapesPage.mouse.up();
			await shapesPage.waitForTimeout(100);
		};

		await shapesPage.mouse.click(box.x + 100, box.y + 100);
		await shapesPage.locator(".handle-box").waitFor();
		let before = await logLength();
		await dragFrom(140, 100, 20, 0);
		await expectData(nodeData, "a", { radius: 60 });
		assert.equal((await nodeData("a")).x, 100, "resizing leaves x alone");
		assert.equal((await nodeData("a")).y, 100, "resizing leaves y alone");
		assert.equal(await logLength(), before + 1, "a resize is one Transaction");
		await shapesPage.keyboard.press("Control+z");
		await expectData(nodeData, "a", { radius: 40 });

		await shapesPage.mouse.click(box.x + 250, box.y + 250);
		await shapesPage.locator(".handle-box").waitFor();
		await dragFrom(270, 250, 30, 0);
		assert.equal((await nodeData("w")).radius, 5, "a wired radius can't be resized");

		await shapesPage.mouse.click(box.x + 60, box.y + 225);
		await shapesPage.locator(".handle-box").waitFor();
		before = await logLength();
		await dragFrom(110, 225, 10, 0);
		await expectData(nodeData, "r", { width: 90 });
		assert.equal(await logLength(), before + 1, "a rect resize is one Transaction");
		await dragFrom(60, 225, 15, 5);
		await expectData(nodeData, "r", { x: 45, y: 205 });
		assert.equal((await nodeData("r")).width, 90);

		await shapesPage.mouse.click(box.x + 140, box.y + 20);
		await shapesPage.locator(".handle-dot").first().waitFor();
		before = await logLength();
		await dragFrom(260, 20, -30, 40);
		await expectData(nodeData, "l", { x2: 230, y2: 60 });
		assert.equal((await nodeData("l")).x1, 20, "the other endpoint stays");
		assert.equal((await nodeData("l")).y1, 20);
		assert.equal(await logLength(), before + 1, "an endpoint drag is one Transaction");
		await shapesPage.keyboard.press("Control+z");
		await expectData(nodeData, "l", { x2: 260, y2: 20 });

		// a line drawn through points has no endpoint dots but is selected by its drawn segments
		await shapesPage.mouse.click(box.x + 280, box.y + 280);
		assert.equal(await shapesPage.locator(".node.selected").count(), 0, "empty space selects nothing");
		await shapesPage.mouse.click(box.x + 140, box.y + 240);
		assert.deepEqual(await shapesPage.locator(".node.selected").evaluateAll((nodes) => nodes.map((n) => n.dataset.id)), ["p"], "a points line is selected by clicking its drawn segment");
		await shapesPage.locator(".handle-dots").waitFor({ state: "attached" });
		assert.equal(await shapesPage.locator(".handle-dot").count(), 0, "a points line offers no endpoint dots");
		assert.deepEqual(errors, []);
		await shapesPage.close();
		console.log("more Handles: circle resize, wired radius locked, rect move and resize, line endpoint, one undo step each verified");
	}

	// Displays on components: a slider drag is live, then one undo step; the pad likewise; no duplicate Controls.
	const field = async (node, name) => (await json("get_document")).nodes[node].data[name];
	assert.equal(await page.locator('[data-id="sl"] input[type=range]').count(), 1, "slider Display renders exactly one range input");
	assert.equal(await page.locator('[data-id="pt"] .pad').count(), 1, "slider2D Display renders exactly one pad");
	assert.equal(await page.locator('[data-id="gh"] .ghost-layout').count(), 1, "ghost Display renders exactly one paper editor");
	assert.equal(await page.locator('[data-id="fo"] .fold-lines').count(), 1, "fold Display renders exactly one fold-line editor");
	assert.equal(await page.locator('[data-id="f"] .frame').count(), 1, "Frame Display renders its picture once");
	const exported = await page.evaluate(async () => {
		const out = {};
		for (const id of ["frame", "slider", "slider2D", "fold", "ghost"]) out[id] = typeof (await import(`/components/${id}/${id}.js`)).display;
		return out;
	});
	assert.deepEqual(exported, { frame: "function", slider: "function", slider2D: "function", fold: "function", ghost: "function" });
	// Preview Displays: fixed-size looks; a wired colour shows the received value.
	const preview = (id) => page.locator(`[data-id="${id}"] .preview`);
	for (const id of ["pc", "pr", "pl"]) assert.equal(await preview(id).count(), 1, `${id} shows one preview`);
	assert.equal(await preview("pc").locator("circle").getAttribute("fill"), "rgb(0, 255, 0)", "circle preview shows its wired fill");
	assert.equal(await preview("pc").locator("circle").getAttribute("stroke"), "black", "an unwired field shows the node's own data");
	assert.equal(await preview("pe").locator("rect").getAttribute("fill"), "none", "a wired field with no value shows none, not the node's own data");
	assert.equal(await preview("tx").count(), 1, "text shows one preview");
	assert.equal(await preview("tx").textContent(), "Aa");
	assert.match((await preview("tx").getAttribute("style")) ?? "", /serif/);
	assert.equal(await preview("tx").evaluate((el) => getComputedStyle(el).color), "rgb(0, 128, 0)");
	assert.equal(await preview("pr").locator("rect").getAttribute("fill"), "red");
	assert.equal(await preview("pl").locator("line").getAttribute("stroke"), "red");
	await page.locator('[data-id="sl"] input[type=range]').evaluate((input) => {
		input.value = "7";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});
	await expectEventually(async () => (await field("sl", "value")) === 7, "slider Display edits the node");
	const pad = await page.locator('[data-id="pt"] .pad').boundingBox();
	await page.mouse.move(pad.x + 5, pad.y + 5);
	await page.mouse.down();
	await page.mouse.move(pad.x + pad.width / 2, pad.y + pad.height / 2, { steps: 4 });
	await page.mouse.up();
	await expectEventually(async () => {
		const point = await field("pt", "point");
		return point.x > 400 && point.x < 600;
	}, "point pad Display edits the node");
	await page.keyboard.press("Control+z");
	await expectEventually(async () => {
		const point = await field("pt", "point");
		return point.x === 100 && (await field("sl", "value")) === 7;
	}, "pad drag is one undo step");
	// The Inspector: nodes carry no schema Controls; the panel shows the selected node's fields.
	assert.equal(await page.locator('[data-id="c"] .controls').count(), 0, "nodes render no schema Controls");
	assert.equal(await page.locator(".inspector-body").count(), 0, "Inspector starts hidden");
	await page.locator('[data-id="c"] .node-title').click();
	await page.keyboard.press("i");
	await page.waitForSelector(".inspector-body");
	const panelOf = async () => (await json("get_view_state", { viewer: time.viewer }))?.panels ?? {};
	await expectEventually(async () => (await panelOf()).inspector === true, "Inspector open state is in View state");
	// The colour Control is a swatch; clicking it floats a picker, and a click elsewhere removes it.
	const pickColour = async (swatch, hex) => {
		await swatch.click();
		const picker = page.locator(".colour-picker");
		await picker.waitFor();
		const input = picker.locator(".colour-hex");
		await input.fill(hex);
		await input.press("Enter");
		await page.waitForTimeout(200); // an edit that merges rows removes the swatch, and its picker with it
		if (await picker.count()) await page.keyboard.press("Escape");
		await picker.waitFor({ state: "detached" });
	};
	const fillSwatches = page.locator('.inspector label:text-is("fill") + .inspector-rows .swatch');
	assert.equal(await fillSwatches.first().evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 0, 0)", "a colour shows as a swatch");
	await pickColour(fillSwatches.first(), "#0000ff");
	await expectEventually(async () => (await field("c", "fill")) === "#0000ff", "Inspector edit changes the node");
	const blueFrame = await screenshot("frame", "browser", 300, 200);
	const bluePixel = await page.evaluate(async (data) => {
		const img = new Image();
		img.src = `data:image/png;base64,${data}`;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = 300;
		canvas.height = 200;
		const context = canvas.getContext("2d");
		context.drawImage(img, 0, 0);
		return [...context.getImageData(50, 60, 1, 1).data];
	}, blueFrame);
	assert.deepEqual(bluePixel, [0, 0, 255, 255], "the Frame shows the Inspector edit");
	await page.locator("body").click({ position: { x: 5, y: 640 } });
	await page.keyboard.press("Control+z");
	await expectEventually(async () => (await field("c", "fill")) === "#ff0000", "an Inspector edit is one undo step");
	// Kinds without a plain Control still show a fallback: nothing in the schema is hidden.
	await page.locator('[data-id="sl"] .node-title').click();
	await page.locator('.inspector label:text-is("value") + .inspector-rows input[type=number]').waitFor();
	await page.locator('[data-id="pt"] .node-title').click();
	await page.locator('.inspector label:text-is("point") + .inspector-rows textarea').waitFor();
	await page.locator('[data-id="fo"] .node-title').click();
	await page.locator('.inspector label:text-is("lines") + .inspector-rows textarea').waitFor();
	// Several nodes: the circles c (red) and c2 (blue) share one fill entry with a row each; a
	// row shared by both circles edits both in one undo step.
	await json("apply_transaction", {
		name: "add second circle",
		operations: [{ type: "insert", path: ["nodes", "c2"], value: { component: "circle", x: 280, y: 400, data: { fill: "blue" } } }],
	});
	await page.locator('[data-id="c"] .node-title').click();
	await page.locator('[data-id="c2"] .node-title').click({ modifiers: ["Shift"] });
	const fillRows = fillSwatches;
	await expectEventually(async () => (await fillRows.count()) === 2, "different fills give a row each");
	await pickColour(fillRows.nth(1), "#ff0000");
	await expectEventually(async () => (await field("c2", "fill")) === "#ff0000", "editing a row changes its node");
	await expectEventually(async () => (await fillRows.count()) === 1, "equal fills merge into one shared row");
	await pickColour(fillRows.first(), "#00ff00");
	await expectEventually(async () => (await field("c", "fill")) === "#00ff00" && (await field("c2", "fill")) === "#00ff00", "a shared row edits every linked node");
	await page.locator("body").click({ position: { x: 5, y: 640 } });
	await page.keyboard.press("Control+z");
	await expectEventually(async () => (await field("c", "fill")) === "#ff0000" && (await field("c2", "fill")) === "#ff0000", "a shared-row edit is one undo step");
	await page.keyboard.press("Control+z");
	await expectEventually(async () => (await field("c2", "fill")) === "blue", "the earlier row edit undoes on its own");
	await json("apply_transaction", {
		name: "wire x",
		operations: [{ type: "insert", path: ["edges", "wx"], value: { from: { node: "n", output: "value" }, to: { node: "c", input: "x" } } }],
	});
	await page.locator('[data-id="c"] .node-title').click();
	const xRow = page.locator('.inspector label:text-is("x") + .inspector-rows');
	await xRow.locator(".wired-mark").waitFor();
	assert.equal(await xRow.locator("input").count(), 0, "a wired field is read-only");
	assert.equal(await xRow.locator(".wired-value").innerText(), "30", "a wired field shows the value it receives");
	await page.keyboard.press("i");
	await expectEventually(async () => (await panelOf()).inspector === false, "the shortcut hides the Inspector");
	await page.locator('[data-id="c"] .node-title').click();
	await page.locator(".inspector-toggle").click();
	await page.waitForSelector(".inspector-body");
	console.log("inspector: toggle, edit, undo, wired fields and fallback controls verified");
	const nodeCount = () => page.locator("[data-id].node").count();
	const before = await nodeCount();
	await page.keyboard.press("Control+k");
	await page.waitForSelector(".command-bar input");
	await page.keyboard.type("circle");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".command-bar", { state: "detached" });
	await expectEventually(async () => (await nodeCount()) === before + 1, "the command bar adds the component it runs");
	await page.keyboard.press("Control+k");
	await page.keyboard.type("select all");
	await page.keyboard.press("Escape");
	await page.waitForSelector(".command-bar", { state: "detached" });
	console.log("command bar: opens, adds a component, closes on escape verified");
	// ---- a shader node: pixels stay in browser memory, outputs are descriptors, exports rasterise
	{
		const glPage = await browser.newPage({ viewport: { width: 900, height: 500 }, acceptDownloads: true });
		const errors = [];
		glPage.on("pageerror", (error) => errors.push(error.message));
		await glPage.goto(`${origin}/d/gl`);
		await glPage.waitForFunction(() => window.__publisherReady);
		await glPage.waitForSelector('[data-id="f"] .frame canvas');
		const outputs = async (node) => json("get_outputs", { document: "gl", node });
		const centre = (selector) =>
			glPage.evaluate((selector) => {
				const canvas = document.querySelector(selector);
				return [...canvas.getContext("2d").getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data];
			}, selector);
		const decode = (url) =>
			glPage.evaluate(async (url) => {
				const img = new Image();
				img.src = url;
				await img.decode();
				const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
				const context = canvas.getContext("2d");
				context.drawImage(img, 0, 0);
				return [...context.getImageData(img.width >> 1, img.height >> 1, 1, 1).data];
			}, url);
		const webgl = await glPage.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
		console.log(`WEBGL AVAILABLE IN TEST BROWSER: ${webgl}`);
		assert.ok(webgl, "WebGL is unavailable in this headless browser: the shader checks cannot run");
		const described = (await outputs("s")).outputs.marks[0];
		assert.deepEqual(described, { type: "image", x: 0, y: 0, width: 100, height: 100, source: "bitmap", sourceWidth: 100, sourceHeight: 100 });
		await expectEventually(async () => (await centre('[data-id="f"] .frame canvas')).join() === "0,0,255,255", "the Frame shows the shader's output");
		await glPage.evaluate(async () => (await import("/app/clock.js")).clock.seek(5));
		await expectEventually(async () => (await centre('[data-id="f"] .frame canvas')).join() === "0,255,255,255", "an animated shader redraws its Frame as the Clock moves");
		const downloadOf = async (format) => {
			const [download] = await Promise.all([glPage.waitForEvent("download"), glPage.locator('[data-id="f"] .frame-exports button', { hasText: format }).click()]);
			return readFile(await download.path());
		};
		const png = await downloadOf("PNG");
		assert.deepEqual(await decode(`data:image/png;base64,${png.toString("base64")}`), [0, 255, 255, 255], "the PNG export holds the shader's pixels");
		const svg = (await downloadOf("SVG")).toString();
		const href = svg.match(/<image href="(data:image\/png;base64,[^"]+)"/)?.[1];
		assert.ok(href, "the SVG export embeds the rasterised bitmap");
		assert.deepEqual(await decode(href), [0, 255, 255, 255]);
		await json("apply_transaction", { document: "gl", name: "break shader", operations: [{ type: "set", path: ["nodes", "s", "data", "fragment"], value: "void main() { nope }" }] });
		await expectEventually(async () => /fragment shader failed to compile/.test((await outputs("s")).error ?? ""), "a broken fragment errors only the shader node, with the GL log");
		assert.equal((await outputs("r")).outputs.marks[0].type, "rect");
		await json("apply_transaction", { document: "gl", name: "fix shader", operations: [{ type: "set", path: ["nodes", "s", "data", "fragment"], value: glFragment }] });
		await expectEventually(async () => (await outputs("s")).outputs?.marks?.[0]?.source === "bitmap", "fixing the fragment recovers the node");
		assert.deepEqual(errors, []);
		await glPage.close();
		console.log("shader: WebGL output in a Frame, animation, bitmap descriptor, PNG/SVG export and error isolation verified");
	}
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
	assert.equal((await json("get_log", { limit: 100 })).length, 15, "inspection and reload must not append Document transactions");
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
