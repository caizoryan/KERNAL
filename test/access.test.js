// Access, platform-free: what a caller may do with a Document, as a table of callers against actions.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access } from "../worker/access.js";

const ACTIONS = ["view", "edit", "addPeople", "removePeople", "setLinkAccess", "handOver", "delete"];
const none = { owner: false, role: null, link: "off", signedIn: true, apiKey: false };
// The actions each caller may do; everything else is refused.
const table = [
	["the Owner", { owner: true }, ACTIONS],
	["the Owner with an API key", { owner: true, apiKey: true }, ["view", "edit"]],
	["someone with edit", { role: "edit" }, ["view", "edit", "addPeople"]],
	["someone with edit, by API key", { role: "edit", apiKey: true }, ["view", "edit"]],
	["someone with view", { role: "view" }, ["view"]],
	["someone with view, by API key", { role: "view", apiKey: true }, ["view"]],
	["someone removed (no Role, link off)", {}, []],
	["a stranger signed out", { signedIn: false }, []],
	["link view, signed in", { link: "view" }, ["view"]],
	["link view, signed out", { link: "view", signedIn: false }, ["view"]],
	["link edit, signed in", { link: "edit" }, ["view", "edit"]],
	["link edit, signed out", { link: "edit", signedIn: false }, ["view"]],
	["link edit, API key", { link: "edit", apiKey: true }, []],
	["link view, API key", { link: "view", apiKey: true }, []],
	["view Role beside link edit, signed in", { role: "view", link: "edit" }, ["view", "edit"]],
	["edit Role beside link off, signed out", { role: "edit", signedIn: false }, ["view", "edit", "addPeople"]],
];

for (const [who, caller, allowed] of table) {
	test(`${who} may ${allowed.join(", ") || "do nothing"}`, () => {
		const result = access({ ...none, ...caller });
		for (const action of ACTIONS) assert.equal(result[action], allowed.includes(action), action);
	});
}
