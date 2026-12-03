// History positions and branch comparisons read directly from the Automerge change graph.

import * as Automerge from "@automerge/automerge";
import { documentDiff } from "../engine/document-diff.js";

export function decodeHistory(copy) {
	const heads = new Set();
	const log = [];
	let initial = [];
	for (const change of Automerge.getAllChanges(copy)) {
		const { hash, deps, message } = Automerge.decodeChange(change);
		for (const dep of deps) heads.delete(dep);
		heads.add(hash);
		let entry;
		try {
			entry = JSON.parse(message ?? "");
		} catch {
			entry = null;
		}
		if (Array.isArray(entry?.operations)) log.push({ ...entry, hash, heads: [...heads] });
		else if (!log.length) initial = [...heads];
	}
	return { log, initial };
}

export const historyPosition = (value) => value === null ? undefined : /^\d+$/.test(value) ? Number(value) : value;

export function atPosition(copy, history, position) {
	if (typeof position === "string" && position.startsWith("version:")) {
		const versions = copy.namedVersions ?? {};
		const id = position.slice("version:".length);
		const version = Object.hasOwn(versions, id) && versions[id];
		if (!version) throw new Error("no named version there");
		return { heads: version.heads.slice(), document: Automerge.toJS(headsAt(copy, version.heads)) };
	}
	if (!Number.isInteger(position) || position < 0 || position > history.log.length) throw new Error("no Log position there");
	const heads = position === history.log.length ? Automerge.getHeads(copy) : position === 0 ? history.initial : history.log[position - 1].heads;
	return { heads, document: Automerge.toJS(Automerge.view(copy, heads)) };
}

export function headsAt(copy, heads) {
	if (!Array.isArray(heads) || !heads.length || !Automerge.hasHeads(copy, heads)) throw new Error("the Document does not have those heads");
	return Automerge.view(copy, heads);
}

// Web clients accept a preview only while both copies still have the previewed heads.
export function compareBranch(copy, bytes, branchHeads) {
	const source = Automerge.load(bytes);
	headsAt(copy, branchHeads);
	headsAt(source, branchHeads);
	const token = JSON.stringify([Automerge.getHeads(copy).sort(), Automerge.getHeads(source).sort()]);
	const next = Automerge.merge(Automerge.clone(copy), source);
	const operations = documentDiff(Automerge.toJS(copy), Automerge.toJS(next));
	return { next, token, operations, conflicts: conflictsOf(next) };
}

function conflictsOf(object, prefix = [], found = []) {
	for (const key of Object.keys(object)) {
		const at = [...prefix, key];
		const conflicts = Automerge.getConflicts(object, Array.isArray(object) ? Number(key) : key);
		if (conflicts) found.push({ path: at, values: Object.values(conflicts).map((value) => JSON.parse(JSON.stringify(value))) });
		const value = object[key];
		if (value && typeof value === "object") conflictsOf(value, at, found);
	}
	return found;
}
