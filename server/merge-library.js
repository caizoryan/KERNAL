// A three-way merge of Library Drafts. The cloud keeps its conflicting path and the Local
// bytes are written to a conflict copy beside it. Baselines hold hashes, never duplicate files.

import { sha256 } from "./versions.js";

const paths = (draft) => draft ? Object.fromEntries([
	...draft.folders.map((path) => [path, { folder: true }]),
	...Object.entries(draft.files).map(([path, data]) => [path, { data }]),
]) : {};
const keys = (...objects) => [...new Set(objects.flatMap(Object.keys))].sort();
const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;
const empty = { files: {}, folders: [], head: null };

async function fingerprint(entry) {
	return entry === undefined ? undefined : entry.folder ? "folder" : sha256(entry.data);
}

export async function draftBaseline(drafts) {
	return Object.fromEntries(await Promise.all(Object.entries(drafts).map(async ([name, draft]) => [name, {
		head: draft.head,
		paths: Object.fromEntries(await Promise.all(Object.entries(paths(draft)).map(async ([path, entry]) => [path, await fingerprint(entry)]))),
	}])));
}

export async function mergeDrafts(base, local, cloud, at = new Date()) {
	const drafts = {};
	let conflicts = 0;
	const stamp = at.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "-");
	for (const name of keys(base, local, cloud)) {
		const before = own(base, name);
		const ours = own(local, name);
		const theirs = own(cloud, name);
		const l = paths(ours);
		const r = paths(theirs);
		const old = before?.paths ?? {};
		const merged = new Map();
		const copies = [];
		const heads = [ours?.head ?? null, theirs?.head ?? null];
		const head = heads[1] === (before?.head ?? null) ? heads[0] : heads[1];
		for (const path of keys(old, l, r)) {
			const local = own(l, path);
			const remote = own(r, path);
			const [lh, rh] = await Promise.all([fingerprint(local), fingerprint(remote)]);
			const prior = own(old, path);
			if (lh === rh || lh === prior) {
				if (remote) merged.set(path, { ...remote, side: "remote" });
			} else if (rh === prior) {
				if (local) merged.set(path, { ...local, side: "local" });
			} else {
				if (remote) merged.set(path, { ...remote, side: "remote" });
				if (local && !local.folder) copies.push([path, local]);
				conflicts++;
			}
		}
		// One side can replace a folder with a file while the other edits below it.
		for (const [path, entry] of merged) {
			const pieces = path.split("/");
			for (let i = 1; i < pieces.length; i++) {
				const ancestor = pieces.slice(0, i).join("/");
				const above = merged.get(ancestor);
				if (!above || above.folder) continue;
				if (above.side === "local") {
					copies.push([ancestor, above]);
					merged.delete(ancestor);
				} else {
					if (!entry.folder) copies.push([path.slice(ancestor.length + 1).replaceAll("/", "-"), entry, ancestor]);
					merged.delete(path);
				}
				conflicts++;
				break;
			}
		}
		for (const [path, entry, prefix] of copies) {
			const key = prefix ? `${prefix}-${path}` : path;
			const extension = key.match(/\.[^./]+$/)?.[0] ?? "";
			const name = key.slice(0, key.length - extension.length) + `.conflict-local-${stamp}`;
			let copy = name + extension;
			let suffix = 1;
			while (merged.has(copy) && merged.get(copy).data !== entry.data) copy = `${name}-${suffix++}${extension}`;
			merged.set(copy, entry);
		}
		const present = ours && theirs || !before && (ours || theirs) || merged.size;
		if (!present) continue;
		drafts[name] = {
			...empty, head,
			files: Object.fromEntries([...merged].filter(([, entry]) => !entry.folder).map(([path, entry]) => [path, entry.data]).sort()),
			folders: [...merged].filter(([, entry]) => entry.folder).map(([path]) => path).sort(),
		};
	}
	return { drafts, conflicts };
}
