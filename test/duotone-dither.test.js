import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as duotone from "../components/duotone-dither/duotone-dither.js";

test("a duotone dither node passes Handles through and outputs no marks where there is no WebGL", () => {
	const document = { nodes: { d: { component: "duotone-dither", data: {} } }, edges: {} };
	const { d } = evaluate(document, { "duotone-dither": duotone });
	assert.deepEqual(d.outputs.marks, []);
	assert.equal(d.ownHandle, undefined, "it has no Handle of its own; those of the marks it receives pass through it (ADR 0028)");
});

test("the two colours are inputs and share the dither's patterns", () => {
	assert.equal(duotone.inputs.shadow.kind, "colour");
	assert.equal(duotone.inputs.highlight.kind, "colour");
	assert.deepEqual(duotone.schema.pattern.options, ["bayer2", "bayer4", "bayer8", "noise"]);
});

function withDocument(fn, makeContext = () => ({ fillStyle: "#000000" })) {
	const calls = { canvases: 0 };
	const fake = {
		createElement() {
			calls.canvases++;
			let style = "#000000";
			const table = { white: "#ffffff", red: "#ff0000", gray: "#808080", grey: "#808080", transparent: "rgba(0, 0, 0, 0)" };
			const context = makeContext() && {
				get fillStyle() { return style; },
				set fillStyle(v) { const k = String(v).trim().toLowerCase(); if (k in table) style = table[k]; else if (/^#[0-9a-f]{6}$/.test(k)) style = k; },
			};
			return { getContext: () => context };
		},
	};
	const before = globalThis.document;
	globalThis.document = fake;
	try { fn(calls); } finally { if (before === undefined) delete globalThis.document; else globalThis.document = before; }
}

test("rgbOf reads hex directly and falls back headless for names and invalid input", () => {
	assert.deepEqual(duotone.rgbOf("#ff0000", 0), [1, 0, 0]);
	assert.deepEqual(duotone.rgbOf("white", 0), [0, 0, 0]);
	assert.deepEqual(duotone.rgbOf("white", 1), [1, 1, 1]);
	assert.deepEqual(duotone.rgbOf(undefined, 1), [1, 1, 1]);
	assert.deepEqual(duotone.rgbOf(12, 0), [0, 0, 0]);
});

test("named colours share one parser context, and directly parsed colours allocate none", () => {
	withDocument((calls) => {
		duotone.rgbOf("#123456", 0);
		duotone.rgbOf("rgb(1,2,3)", 0);
		assert.equal(calls.canvases, 0);
		for (let i = 0; i < 20; i++) duotone.rgbOf("white", 0);
		assert.equal(calls.canvases, 1);
	});
});

test("reuse does not leak a previous colour through invalid names, case or whitespace", () => {
	withDocument(() => {
		assert.deepEqual(duotone.rgbOf("red", 0), [1, 0, 0]);
		assert.deepEqual(duotone.rgbOf("nonsense", 0), [0, 0, 0]);
		assert.deepEqual(duotone.rgbOf("nonsense", 1), [1, 1, 1]);
		assert.deepEqual(duotone.rgbOf("  WHITE ", 0), [1, 1, 1]);
		assert.deepEqual(duotone.rgbOf("red", 0), [1, 0, 0]);
		assert.deepEqual(duotone.rgbOf("gray", 0), [128 / 255, 128 / 255, 128 / 255]);
		// Existing behaviour, unchanged: "grey" resolves to the sentinel and so takes the fallback.
		assert.deepEqual(duotone.rgbOf("grey", 1), [1, 1, 1]);
	});
});

test("an unavailable 2D context falls back safely and is not retried", () => {
	withDocument((calls) => {
		assert.deepEqual(duotone.rgbOf("white", 1), [1, 1, 1]);
		assert.deepEqual(duotone.rgbOf("white", 0), [0, 0, 0]);
		assert.equal(calls.canvases, 1);
	}, () => null);
});
