// The Trust gate a tab runs before loading a Document's components: asks once about untrusted makers,
// remembers the answer (in the cloud for a signed-in person, for the tab otherwise), and says which
// components may run and which were declined.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrustGate } from "../core/trust.js";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const held = { "core/add": A, "bob/ribbon": B, "bob/wave": C };
const authors = { [A]: "core", [B]: "bob", [C]: "bob" };

function gate({ answer = true, trusted = [], me = "me", canChange = true } = {}) {
	const asked = [];
	const remembered = [];
	const created = createTrustGate({
		me,
		canChange,
		trusted,
		ask: async (makers) => (asked.push(makers), answer),
		remember: async (account) => remembered.push(account),
	});
	return { gate: created, asked, remembered };
}

test("nothing untrusted: nobody is asked and everything runs", async () => {
	const { gate: g, asked } = gate({ trusted: ["bob"] });
	assert.deepEqual(await g.decide({ held, authors }), { run: held, declined: {} });
	assert.deepEqual(asked, []);
});

test("an untrusted maker is asked about once, naming them and their components", async () => {
	const { gate: g, asked } = gate();
	const decision = await g.decide({ held, authors });
	assert.deepEqual(asked, [[{ account: "bob", components: ["bob/ribbon", "bob/wave"] }]]);
	assert.deepEqual(decision.run, held);
});

test("agreeing is remembered for a signed-in person: saved, and not asked again in any Document", async () => {
	const { gate: g, asked, remembered } = gate();
	await g.decide({ held, authors });
	await g.decide({ held: { "bob/other": B }, authors });
	assert.equal(asked.length, 1);
	assert.deepEqual(remembered, ["bob"]);
});

test("declining marks only that maker's components as declined; the rest still run", async () => {
	const { gate: g, remembered } = gate({ answer: false });
	const decision = await g.decide({ held, authors });
	assert.deepEqual(decision.run, { "core/add": A });
	assert.deepEqual(Object.keys(decision.declined).sort(), ["bob/ribbon", "bob/wave"]);
	assert.equal(decision.declined["bob/ribbon"].account, "bob");
	assert.deepEqual(remembered, [], "a decline is not saved");
});

test("a decline holds for the tab: the same maker is not asked again", async () => {
	const { gate: g, asked } = gate({ answer: false });
	await g.decide({ held, authors });
	const again = await g.decide({ held, authors });
	assert.equal(asked.length, 1);
	assert.deepEqual(Object.keys(again.declined).sort(), ["bob/ribbon", "bob/wave"]);
});

test("a signed-out visitor's answer lasts for the tab only: nothing saved", async () => {
	const { gate: g, asked, remembered } = gate({ me: null, canChange: false });
	await g.decide({ held, authors });
	await g.decide({ held, authors });
	assert.equal(asked.length, 1);
	assert.deepEqual(remembered, []);
});

test("a newly untrusted maker (another version swapped in later) is asked about on its own", async () => {
	const { gate: g, asked } = gate();
	await g.decide({ held, authors });
	await g.decide({ held: { ...held, "carol/x": D() }, authors: { ...authors, [D()]: "carol" } });
	assert.deepEqual(asked[1], [{ account: "carol", components: ["carol/x"] }]);
});

function D() {
	return "d".repeat(64);
}
