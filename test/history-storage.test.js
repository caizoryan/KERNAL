import { test } from "node:test";
import assert from "node:assert/strict";
import * as Automerge from "@automerge/automerge";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

const storage = () => createAutomergeStorage(createMemoryPersistence());
const edit = (field, value) => ({ name: field, operations: [{ type: "set", path: [field], value }] });
const changeAt = (copy, time, field, value) => Automerge.change(copy, { time, message: JSON.stringify(edit(field, value)) }, (draft) => {
	draft[field] = value;
});

async function sync(a, b) {
	const left = a.peer();
	const right = b.peer();
	for (let round = 0; round < 20; round++) {
		const fromLeft = await left.generate();
		if (fromLeft) await right.receive(fromLeft);
		const fromRight = await right.generate();
		if (fromRight) await left.receive(fromRight);
		if (!fromLeft && !fromRight) return;
	}
	throw new Error("sync did not settle");
}

test("linear Log positions start at the original Document and count every Transaction", async () => {
	const document = storage();
	await document.create({ x: 1 });
	const original = await document.heads();
	await document.appendLog(edit("x", 2));
	const edited = await document.heads();
	await document.appendLog({ name: "nothing", operations: [] });
	const unchanged = await document.heads();
	await document.appendLog(edit("x", 3));
	const tip = await document.heads();

	assert.deepEqual([0, 1, 2, 3].map((n) => document.headsAtPosition(n)), [original, edited, unchanged, tip]);
	assert.deepEqual([0, 1, 2, 3].map((n) => document.documentAtPosition(n)), [{ x: 1 }, { x: 2 }, { x: 2 }, { x: 3 }]);
});

test("after syncing diverged copies, every prefix of the merged Log is a Document", async () => {
	const left = storage();
	const right = storage();
	const seed = Automerge.from({ x: 0, y: 0 });
	const original = Automerge.getHeads(seed);
	let x = changeAt(Automerge.clone(seed), 20, "x", 1);
	const [firstX] = Automerge.getHeads(x);
	x = changeAt(x, 5, "x", 2); // its earlier time cannot move it ahead of its dependency
	const [lastX] = Automerge.getHeads(x);
	let y = changeAt(Automerge.clone(seed), 10, "y", 1);
	const [firstY] = Automerge.getHeads(y);
	y = changeAt(y, 30, "y", 2);
	const [lastY] = Automerge.getHeads(y);
	await left.adopt(Automerge.save(x));
	await right.adopt(Automerge.save(y));
	await sync(left, right);

	const heads = [original, [firstY], [firstY, firstX].sort(), [firstY, lastX].sort(), [lastY, lastX].sort()];
	const documents = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }];
	for (const side of [left, right]) {
		const { log } = await side.load();
		assert.deepEqual(log, [edit("y", 1), edit("x", 1), edit("x", 2), edit("y", 2)]);
		assert.deepEqual(heads.map((_, n) => side.headsAtPosition(n).sort()), heads);
		assert.deepEqual(documents.map((_, n) => side.documentAtPosition(n)), documents);
	}
});

test("cached Documents and heads are isolated from callers and refreshed when a merge shifts positions", async () => {
	const left = storage();
	const right = storage();
	await left.create({ x: 0, y: 0, nested: { z: 0 } });
	const earlier = changeAt(Automerge.clone(left.copy()), 1, "y", 10);
	await right.adopt(Automerge.save(earlier));
	for (let n = 1; n <= 25; n++) await left.appendLog(edit("x", n));

	const tip = await left.heads();
	left.documentAtPosition(25).nested.z = 1;
	left.headsAtPosition(25).pop();
	assert.deepEqual(left.documentAtPosition(25), { x: 25, y: 0, nested: { z: 0 } });
	assert.deepEqual(left.headsAtPosition(25), tip);

	await sync(left, right);
	assert.deepEqual(left.documentAtPosition(25), { x: 24, y: 10, nested: { z: 0 } });
	assert.deepEqual(left.documentAtPosition(26), { x: 25, y: 10, nested: { z: 0 } });
});

test("position lookups throw RangeError synchronously outside the loaded Log", async () => {
	const document = storage();
	assert.throws(() => document.headsAtPosition(0), RangeError);
	assert.throws(() => document.documentAtPosition(0), RangeError);
	await document.create({ x: 0 });
	assert.deepEqual(document.documentAtPosition(0), { x: 0 });
	for (const n of [-1, 0.5, 1, NaN, Infinity, "0", null, undefined]) {
		assert.throws(() => document.headsAtPosition(n), RangeError);
		assert.throws(() => document.documentAtPosition(n), RangeError);
	}
	document.forget();
	assert.throws(() => document.documentAtPosition(0), RangeError);
	await document.load();
	assert.deepEqual(document.documentAtPosition(0), { x: 0 });
});
