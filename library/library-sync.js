// Merging an Account's Library between a Local server and the cloud (ADR 0017, 0022; ticket 20). Pure: no storage,
// no network; the Worker (worker/account-sync.js) fetches both sides, calls this, and writes the answer back.
//
// Inputs are snapshots of the Account's own (non-Core) components, `{ [component]: rec }` with
// `rec = { draft: { rel: text }, folders: [rel], versions: [id], taken }` (library/library.js), and `base`: each
// component's Draft files as they were at the last sync, `{ [component]: { rel: text } }`.
//
// Files are merged one by one (a file absent on a side is null), comparing local `l`, cloud `c` and base `b`:
//
//   l = c                       that
//   l = b                       the cloud's (only it changed)
//   c = b                       the local one (only it changed)
//   otherwise, one side deleted it       the side that changed it is kept (no copy: nothing is lost)
//   otherwise, both changed it           the cloud's text stays at the path and the local text is saved beside it,
//                                        `<dir>/<stem>.conflict-local-<YYYYMMDD-HHMMSS>.<ext>` (UTC, from `now`),
//                                        reported in `conflicts` so the person is told
//
// Folders are the union, minus any that is now a file. Versions are the union of both lists (they never conflict:
// a version is immutable and named by its content), oldest first. `taken` (the last version taken) is the one that
// descends from the other (`descends(a, b)`: is `a` made from `b`), else the newer by `timeOf(id)`.
//
// A component is in the result when its merged Draft has files, or it is on both sides, or it is on one side only and
// was never synced (a component made here, still empty). One on a single side that the base knows was removed on the
// other: it goes, unless this side changed a file since, which is kept (delete against edit keeps the edit).
//
// Returns { merged, changed: { local: [component], cloud: [component] }, base, conflicts }: `merged` is the new
// snapshot both sides should hold, `changed` the components whose record on that side must be replaced (or removed:
// the one absent from `merged`), `base` the Draft files of every component in `merged`, and `conflicts` is
// `[{ component, path, copy }]`. Merging `merged` against itself with `base` changes nothing.

const same = (a, b) => (a ?? null) === (b ?? null);
const stamp = (time) => new Date(time).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

// "dir/stem.ext" → "dir/stem.conflict-local-<stamp>.ext" (a name with no extension, or a dotfile, gets it appended).
function copyName(path, when, taken) {
	const slash = path.lastIndexOf("/") + 1;
	const dot = path.lastIndexOf(".");
	const [stem, ext] = dot > slash ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
	for (let n = 1; ; n++) {
		const name = `${stem}.conflict-local-${when}${n === 1 ? "" : `-${n}`}${ext}`;
		if (!taken.has(name)) return name;
	}
}

const fileSet = (rec) => rec?.draft ?? {};
const sorted = (list) => [...list].sort();
// A record as far as a side cares: the order of its versions and folders does not matter.
const shape = (rec) => JSON.stringify(rec && { draft: Object.fromEntries(Object.entries(rec.draft).sort(([a], [b]) => (a < b ? -1 : 1))), folders: sorted(rec.folders), versions: sorted(rec.versions), taken: rec.taken ?? null });

export async function mergeLibraries({ local, cloud, base = {}, now, descends, timeOf }) {
	const when = stamp(now);
	const merged = {};
	const conflicts = [];
	const changed = { local: [], cloud: [] };
	const nextBase = {};

	for (const component of [...new Set([...Object.keys(local), ...Object.keys(cloud), ...Object.keys(base)])].sort()) {
		const [l, c] = [local[component] ?? null, cloud[component] ?? null];
		const known = base[component] ?? {};
		const files = {};
		const copies = [];
		for (const path of [...new Set([...Object.keys(fileSet(l)), ...Object.keys(fileSet(c)), ...Object.keys(known)])].sort()) {
			const [lt, ct, bt] = [fileSet(l)[path] ?? null, fileSet(c)[path] ?? null, known[path] ?? null];
			let text;
			if (same(lt, ct)) text = lt;
			else if (same(lt, bt)) text = ct;
			else if (same(ct, bt)) text = lt;
			else if (lt === null || ct === null) text = lt ?? ct; // deleted on one side, changed on the other
			else {
				text = ct;
				copies.push({ path, text: lt });
			}
			if (text !== null) files[path] = text;
		}
		const taken = new Set(Object.keys(files));
		for (const { path, text } of copies) {
			const copy = copyName(path, when, new Set([...taken, ...Object.keys(fileSet(l)), ...Object.keys(fileSet(c))]));
			taken.add(copy);
			files[copy] = text;
			conflicts.push({ component, path, copy });
		}

		const onBoth = l !== null && c !== null;
		if (!(Object.keys(files).length > 0 || onBoth || ((l !== null || c !== null) && !(component in base)))) continue;

		const folders = sorted(new Set([...(l?.folders ?? []), ...(c?.folders ?? [])])).filter((folder) => !(folder in files));
		const ids = new Set([...(l?.versions ?? []), ...(c?.versions ?? [])]);
		const times = new Map();
		for (const id of ids) times.set(id, await timeOf(id));
		const versions = [...ids].sort((a, b) => times.get(a) - times.get(b) || (a < b ? -1 : 1));

		let last = null;
		const [lastLocal, lastCloud] = [l?.taken ?? null, c?.taken ?? null];
		if (lastLocal === lastCloud || lastCloud === null) last = lastLocal;
		else if (lastLocal === null) last = lastCloud;
		else if (await descends(lastLocal, lastCloud)) last = lastLocal;
		else if (await descends(lastCloud, lastLocal)) last = lastCloud;
		else {
			const [tl, tc] = [await timeOf(lastLocal), await timeOf(lastCloud)];
			last = tl > tc || (tl === tc && lastLocal > lastCloud) ? lastLocal : lastCloud;
		}

		merged[component] = { draft: files, folders, versions, taken: last };
		nextBase[component] = files;
	}

	for (const component of new Set([...Object.keys(local), ...Object.keys(cloud), ...Object.keys(merged)])) {
		for (const [side, recs] of [["local", local], ["cloud", cloud]]) {
			const [have, want] = [recs[component] ?? null, merged[component] ?? null];
			if (shape(have) !== shape(want)) changed[side].push(component);
		}
	}
	for (const list of Object.values(changed)) list.sort();
	return { merged, changed, base: nextBase, conflicts };
}
