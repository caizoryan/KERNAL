import { test } from "node:test";
import assert from "node:assert/strict";

// command-bar.js imports Solid, which only exists in the browser; the filter is pure, so load it by source.
const source = await (await import("node:fs/promises")).readFile(new URL("../app/command-bar.js", import.meta.url), "utf8");
const filterSource = source.slice(source.indexOf("export function filterCommands"), source.indexOf("export function CommandBar"));
const { filterCommands } = await import(`data:text/javascript,${encodeURIComponent(filterSource)}`);

const commands = ["rect", "circle", "Group selection", "Ungroup selection"].map((label) => ({ label }));

test("every typed word must appear in a command's label", () => {
	assert.deepEqual(filterCommands(commands, "group sel").map((c) => c.label), ["Group selection", "Ungroup selection"]);
	assert.deepEqual(filterCommands(commands, "").length, 4);
	assert.deepEqual(filterCommands(commands, "zzz"), []);
});

test("labels starting with the first word come first", () => {
	assert.deepEqual(filterCommands(commands, "group").map((c) => c.label), ["Group selection", "Ungroup selection"]);
	assert.deepEqual(filterCommands(commands, "c").map((c) => c.label)[0], "circle");
});
