import assert from "node:assert/strict";
import { test } from "node:test";
import { mountHistoryActions } from "../app/history-actions.js";

function mount(handle, initial = {}) {
	class Element {
		constructor(tag) {
			this.tag = tag;
			this.ownerDocument = dom;
			this.children = [];
			this.attributes = {};
		}
		set textContent(value) { this.children = [value]; }
		get textContent() { return this.children.map((child) => typeof child === "string" ? child : child.textContent).join(""); }
		append(...children) { this.children.push(...children); }
		replaceChildren(...children) { this.children = children; }
		setAttribute(name, value) { this.attributes[name] = value; }
		querySelectorAll(tag) { return this.children.flatMap((child) => typeof child === "string" ? [] : [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]); }
		addEventListener() {}
		showModal() { this.open = true; }
		close() { this.open = false; }
		focus() {}
	}
	const dom = { createElement: (tag) => new Element(tag), location: { pathname: "/d/branch", search: "" } };
	const container = new Element("section");
	const state = { documentId: "branch", position: 2, livePosition: 4, document: { nodes: { old: {} } }, canEdit: true, selectedNode: "old", ...initial };
	const requests = [];
	const actions = [];
	const markers = [];
	const tree = {
		branches: [
			{ id: "root", name: "Current original name", canEdit: true },
			{ id: "branch", name: "Unchanged child name", canEdit: true, branchedFrom: { document: "root", heads: ["head"] } },
			{ id: "below", name: "Grandchild", canEdit: false, branchedFrom: { document: "branch", heads: ["another head"] } },
		],
		branchPosition: 1,
	};
	const refresh = mountHistoryActions(container, {
		getState: () => state,
		goLive: () => actions.push(["live"]),
		seek: (position) => actions.push(["seek", position]),
		navigate: (id) => actions.push(["navigate", id]),
		setMarkers: (versions) => markers.push(versions),
		request: async (url, { body }) => {
			const value = body === undefined ? undefined : JSON.parse(body);
			const [, , , id, endpoint] = url.split("/");
			requests.push({ id, endpoint, value });
			const response = await handle(endpoint, value, id);
			if (response instanceof Response) return response;
			return Response.json(response ?? (endpoint === "branches" ? tree : []));
		},
	});
	refresh();
	const dialog = container.querySelectorAll("dialog")[0];
	const findButton = (name, within = container) => within.querySelectorAll("button").find(({ textContent }) => textContent === name);
	const click = (name, within = container) => {
		const target = findButton(name, within);
		assert.ok(target && !target.disabled && !target.hidden, `${name} is available`);
		target.onclick();
	};
	const submit = (name) => {
		dialog.querySelectorAll("input")[0].value = name;
		dialog.querySelectorAll("form")[0].onsubmit({ preventDefault() {} });
	};
	return { container, state, requests, actions, markers, dialog, refresh, findButton, click, submit };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const posts = (requests) => requests.filter(({ value }) => value !== undefined);

test("Restore is offered to editors at a loaded past position and reports dropped fields", async () => {
	const ui = mount((endpoint) => endpoint === "restore-history" ? { dropped: ["removedField"] } : undefined, { canEdit: false });
	assert.equal(ui.findButton("Restore Document").hidden, true);
	assert.equal(ui.findButton("Restore node").hidden, true);
	assert.equal(ui.findButton("Branch from here").hidden, false);
	Object.assign(ui.state, { canEdit: true, pending: true });
	ui.refresh();
	assert.equal(ui.findButton("Restore Document").disabled, true);
	assert.equal(ui.findButton("Branch from here").disabled, true);
	ui.state.pending = false;
	ui.refresh();
	ui.click("Restore node");
	assert.match(ui.dialog.textContent, /node “old” from Log position 2/);
	assert.deepEqual(posts(ui.requests), []);
	ui.click("Restore", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).map(({ value }) => value), [{ position: 2, node: "old" }]);
	assert.deepEqual(ui.actions, [["live"]]);
	assert.match(ui.container.textContent, /Fields not in the current Schema: removedField/);
	ui.click("Restore Document");
	ui.click("Restore", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { position: 2 });
});

test("a viewer can follow the Branch tree and create a Branch from the displayed position", async () => {
	const ui = mount((endpoint, value) => endpoint === "branches" && value ? { id: "new-branch" } : undefined, { canEdit: false });
	await settle();
	assert.deepEqual(ui.markers.at(-1), [{ position: 1, label: "Branch point", kind: "branch" }]);
	ui.click("Branch from here");
	const root = ui.dialog.querySelectorAll("ul")[0];
	assert.equal(root.children.length, 1);
	assert.equal(root.children[0].querySelectorAll("ul").length, 2);
	assert.equal(ui.dialog.querySelectorAll("strong")[0].attributes["aria-current"], "page");
	assert.deepEqual(ui.dialog.querySelectorAll("a").map(({ href }) => href), ["/d/root", "/d/below"]);
	assert.match(ui.dialog.textContent, /Original: Current original name/);
	assert.equal(ui.findButton("Merge into original", ui.dialog).hidden, false);
	assert.equal(ui.findButton("Update from original", ui.dialog).hidden, true);
	ui.submit("  experiment  ");
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { name: "experiment", position: 2 });
	assert.deepEqual(ui.actions, [["navigate", "new-branch"]]);
});

test("a missing or inaccessible original leaves the Branch in the picker without merge controls", async () => {
	const ui = mount((endpoint) => endpoint === "branches" ? {
		branches: [{ id: "branch", name: "Still here", canEdit: true, parentUnavailable: true }], branchPosition: 0,
	} : undefined);
	await settle();
	ui.click("Branches");
	assert.match(ui.dialog.textContent, /Still here — Original unavailable \(deleted or not shared\)/);
	assert.ok(ui.findButton("Merge into original", ui.dialog).hidden);
	assert.deepEqual(ui.markers.at(-1), [{ position: 0, label: "Branch point", kind: "branch" }]);
});

test("merge/update previews show changed fields and conflicts; stale acceptance requires another preview", async () => {
	let previews = 0;
	const ui = mount((endpoint, value) => {
		if (endpoint !== "merge-history") return;
		if (value.token === "token-1") return new Response("stale", { status: 409 });
		if (value.token) return { ok: true };
		return {
			before: { nodes: { poster: { x: 2 } }, components: { "core/rect": "v1" } },
			after: { nodes: { poster: { x: 4 } }, components: { "core/rect": "v2" } },
			conflicts: [{ path: ["nodes", "poster", "x"], base: 1, target: 2, source: 4 }],
			token: `token-${++previews}`,
		};
	});
	await settle();
	ui.click("Branches");
	ui.click("Merge into original", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).map(({ value }) => value), [{ direction: "merge" }]);
	assert.match(ui.dialog.textContent, /components › core\/rect/);
	assert.match(ui.dialog.textContent, /Fields changed on both sides \(1\).*nodes › poster › x.*Branch point1Source4Target2/);
	ui.click("Accept", ui.dialog);
	await settle();
	assert.match(ui.dialog.textContent, /changed after this preview/);
	assert.equal(ui.findButton("Accept", ui.dialog).disabled, true);
	ui.click("Preview again", ui.dialog);
	await settle();
	ui.click("Accept", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).map(({ value }) => value), [
		{ direction: "merge" }, { direction: "merge", token: "token-1" }, { direction: "merge" }, { direction: "merge", token: "token-2" },
	]);
	assert.equal(ui.dialog.open, false);
	ui.click("Branches");
	ui.click("Update from original", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { direction: "update" });
	ui.click("Accept", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { direction: "update", token: "token-3" });
	assert.deepEqual(ui.actions, [["live"]]);
});

test("named version markers, jumping, adding and removing use the current Document", async () => {
	let versions = [{ name: "First proof", position: 1 }];
	const ui = mount((endpoint, value) => {
		if (endpoint !== "named-versions") return;
		if (value?.name) versions = [...versions, value];
		if (value?.remove) versions = versions.filter(({ name }) => name !== value.remove);
		return versions;
	}, { canEdit: false });
	await settle();
	assert.deepEqual(ui.markers.at(-1), [
		{ position: 1, label: "Branch point", kind: "branch" }, { position: 1, label: "First proof", kind: "named" },
	]);
	ui.click("Named versions");
	assert.equal(ui.findButton("Remove", ui.dialog), undefined);
	assert.deepEqual(posts(ui.requests), []);
	ui.click("First proof", ui.dialog);
	assert.deepEqual(ui.actions, [["seek", 1]]);
	ui.state.canEdit = true;
	ui.refresh();
	ui.click("Named versions");
	ui.submit("  Second proof  ");
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { name: "Second proof", position: 2 });
	assert.deepEqual(ui.markers.at(-1).at(-1), { position: 2, label: "Second proof", kind: "named" });
	ui.click("Remove", ui.dialog);
	await settle();
	assert.deepEqual(posts(ui.requests).at(-1).value, { remove: "First proof" });
	assert.equal(ui.findButton("First proof", ui.dialog), undefined);
});
