import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrustGate } from "../core/trust.js";
import { createVersionedComponents } from "../app/versioned-components.js";
import { readHeldRestoreSchema, requestHistoryRestore } from "../app/history-restore.js";

const component = "alice/shape";
const historical = "1".repeat(64);
const live = "2".repeat(64);
const body = { position: 4, node: "target", expectedHeads: ["head-at-4"] };

function viewer({ agree = true, requiresSchema = true } = {}) {
	const events = [];
	const requests = [];
	const versionLoader = createVersionedComponents({
		fetchJson: async (url) => {
			assert.equal(url, `/api/versions/${live}`);
			return { id: live, author: "bob", main: "shape.js" };
		},
		importModule: async (url) => {
			events.push(url);
			return { schema: Object.fromEntries([["kept", { kind: "number" }]]), inputs: "ANY" };
		},
	});
	const trustGate = createTrustGate({
		me: "alice", trusted: [], canChange: false,
		ask: async (makers) => {
			events.push(makers);
			return agree;
		},
	});
	const request = async (path, init) => {
		assert.equal(path, "/api/documents/doc/restore-history");
		requests.push(JSON.parse(init.body));
		if (requiresSchema && requests.length === 1) return new Response("unknown Schema", {
			status: 422, headers: { "X-History-Schema-Required": "1" },
		});
		return Response.json({ dropped: ["retired"] });
	};
	const shown = { nodes: { target: { component } }, components: { [component]: historical } };
	const readSchema = (name) => readHeldRestoreSchema({ [component]: live }, name, { trustGate, versionLoader });
	return { events, requests, restore: () => requestHistoryRestore(request, "doc", body, shown, readSchema) };
}

test("Restore retries with only the live held version's keys after Trust from its maker", async () => {
	const { restore, events, requests } = viewer();
	assert.deepEqual(await restore(), { dropped: ["retired"] });
	assert.deepEqual(events, [[{ account: "bob", components: [component] }], `/versions/${live}/components/shape.js`]);
	assert.deepEqual(requests, [body, { ...body, schema: { component, version: live, fields: ["kept"], inputs: "ANY" } }]);
});

test("declining Trust neither runs the version nor retries Restore", async () => {
	const { restore, events, requests } = viewer({ agree: false });
	await assert.rejects(restore, /not trusted/);
	assert.deepEqual(events, [[{ account: "bob", components: [component] }]]);
	assert.deepEqual(requests, [body]);
});

test("a server-resolved Schema needs no browser import or Trust prompt", async () => {
	const { restore, events, requests } = viewer({ requiresSchema: false });
	await restore();
	assert.deepEqual(events, []);
	assert.deepEqual(requests, [body]);
});
