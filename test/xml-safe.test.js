// Markup the screenshot serializes must stay well-formed XML, whatever characters the DOM held.

import { test } from "node:test";
import assert from "node:assert/strict";
import { xmlSafe } from "../core/xml-safe.js";

test("drops control characters XML 1.0 forbids, such as a <select>'s \\u0000 sentinel value", () => {
	assert.equal(xmlSafe('<option value="\u0000custom">\u0001a\u0008b\u000Bc\u000Cd\u001Fe</option>'), '<option value="custom">abcde</option>');
});

test("keeps tab, newline and carriage return, and ordinary text", () => {
	assert.equal(xmlSafe("a\tb\nc\rd é 字"), "a\tb\nc\rd é 字");
});

test("keeps surrogate pairs and drops lone surrogates", () => {
	assert.equal(xmlSafe("x😀y"), "x😀y");
	assert.equal(xmlSafe("x\uD83Dy\uDE00z"), "xyz");
});
