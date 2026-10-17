// The editor's visual language lives in one tokens file (principle 9); everything else uses its tokens.
// The look itself is checked by eye against docs/reference/old-board/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\b(?:white|black)\b(?!-)/gi;

test("the tokens file holds the old colours and font", async () => {
	const tokens = await read("app/tokens.css");
	assert.match(tokens, /--blue:\s*#68a0d4/i);
	assert.match(tokens, /--red:\s*#d46883/i);
	assert.match(tokens, /@font-face\s*{[^}]*url\("?\/app\/font\.otf"?\)/);
});

test("the editor stylesheet takes every colour from the tokens file", async () => {
	const style = await read("app/style.css");
	assert.match(style, /@import\s+url\("?\/app\/tokens\.css"?\)/);
	assert.deepEqual(style.match(COLOUR) ?? [], []);
});
