import test from "node:test";
import assert from "node:assert/strict";
import { sharedImports } from "../worker/shared-imports.js";

const base = `/versions/${"a".repeat(64)}`;

test("a version's imports of the app's helpers point at the app's one URL for each", () => {
	const text = [
		`import { display } from "../core/display.js";`,
		`import h from "../../app/renderers/canvas.js";`,
		`export { gl } from '../shader/shader-gl.js';`,
		`import "../core/side-effect.js";`,
		`const later = await import("../core/bitmap.js");`,
	].join("\n");
	assert.equal(
		sharedImports(text, { base, path: "lens-blur/lens-blur.js", files: { "lens-blur/lens-blur.js": "h" } }),
		[
			`import { display } from "/components/core/display.js";`,
			`import h from "/app/renderers/canvas.js";`,
			`export { gl } from '/components/shader/shader-gl.js';`,
			`import "/components/core/side-effect.js";`,
			`const later = await import("/components/core/bitmap.js");`,
		].join("\n")
	);
});

test("a single-file component's helper import leaves the components folder", () => {
	const text = `import { display } from "../core/display.js";`;
	assert.equal(sharedImports(text, { base, path: "add.js", files: { "add.js": "h" } }), `import { display } from "/core/display.js";`);
});

test("imports of the version's own files are left as they are", () => {
	const files = { "wg-chain/wg-chain.js": "h", "wg-chain/person-geometry.js": "h", "wg-chain/parts/curve.js": "h" };
	const text = [`import { person } from "./person-geometry.js";`, `import { curve } from "./parts/curve.js";`, `import x from "https://example.com/x.js";`, `import { y } from "solid-js";`].join("\n");
	assert.equal(sharedImports(text, { base, path: "wg-chain/wg-chain.js", files }), text);
});

test("a path that climbs above the version's folder is left alone", () => {
	const text = `import x from "../../../../elsewhere.js";`;
	assert.equal(sharedImports(text, { base, path: "add.js", files: { "add.js": "h" } }), text);
});
