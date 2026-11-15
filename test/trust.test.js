// Trust (ADR 0023): who needs asking before a Document's component versions run. Pure, so a table.
// Trust follows who made each version, never the owner/ in the component's name.

import { test } from "node:test";
import assert from "node:assert/strict";
import { whoNeedsAsking } from "../core/trust.js";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);

const cases = [
	{
		name: "Core and the person's own versions never need asking",
		held: { "core/add": A, "me/ribbon": B },
		authors: { [A]: "core", [B]: "me" },
		me: "me",
		trusted: [],
		expect: [],
	},
	{
		name: "someone else's version asks about them, naming their components",
		held: { "bob/ribbon": A, "bob/wave": B, "core/add": C },
		authors: { [A]: "bob", [B]: "bob", [C]: "core" },
		me: "me",
		trusted: [],
		expect: [{ account: "bob", components: ["bob/ribbon", "bob/wave"] }],
	},
	{
		name: "trust follows the maker, not the owner/: bob's version of alice/ribbon asks about bob",
		held: { "alice/ribbon": A },
		authors: { [A]: "bob" },
		me: "me",
		trusted: ["alice"],
		expect: [{ account: "bob", components: ["alice/ribbon"] }],
	},
	{
		name: "trusting the maker is enough, whatever the component is named",
		held: { "alice/ribbon": A },
		authors: { [A]: "bob" },
		me: "me",
		trusted: ["bob"],
		expect: [],
	},
	{
		name: "several untrusted makers are each named, in order of first appearance",
		held: { "carol/x": A, "bob/y": B, "carol/z": C, "dave/w": D },
		authors: { [A]: "carol", [B]: "bob", [C]: "carol", [D]: "dave" },
		me: "me",
		trusted: ["dave"],
		expect: [
			{ account: "carol", components: ["carol/x", "carol/z"] },
			{ account: "bob", components: ["bob/y"] },
		],
	},
	{
		name: "someone signed out (no username) has no own versions",
		held: { "bob/ribbon": A },
		authors: { [A]: "bob" },
		me: null,
		trusted: [],
		expect: [{ account: "bob", components: ["bob/ribbon"] }],
	},
	{
		name: "a version whose maker is not known is not asked about (it cannot load either)",
		held: { "bob/ribbon": A },
		authors: {},
		me: "me",
		trusted: [],
		expect: [],
	},
];

for (const { name, held, authors, me, trusted, expect } of cases) {
	test(name, () => assert.deepEqual(whoNeedsAsking({ held, authors, me, trusted }), expect));
}

test("a Document with no section (the Node server) asks nobody", () => {
	assert.deepEqual(whoNeedsAsking({ held: undefined, authors: {}, me: null, trusted: [] }), []);
});
