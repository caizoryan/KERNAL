// Every stylesheet the app serves closes each block it opens. A merge that drops a `}` makes the
// browser swallow every rule after it, silently (the trust prompt, link banner and loading bar did).

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const app = new URL("../app/", import.meta.url);

test("every app stylesheet has balanced braces", async () => {
	for (const file of (await readdir(app)).filter((name) => name.endsWith(".css"))) {
		const css = (await readFile(new URL(file, app), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
		let depth = 0;
		for (const [index, line] of css.split("\n").entries()) {
			// A top-level rule starting while a block is still open is where a `}` went missing.
			if (depth > 0 && /^[.#@a-z:[*]/i.test(line) && line.trimEnd().endsWith("{")) assert.fail(`${file}:${index + 1}: "${line.trim()}" opens inside an unclosed block`);
			depth += (line.match(/{/g) ?? []).length - (line.match(/}/g) ?? []).length;
		}
		assert.equal(depth, 0, `${file}: ${depth} unclosed block(s)`);
	}
});
