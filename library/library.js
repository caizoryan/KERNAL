// The Library (ADRs 0017, 0019): an Account's components, platform-free. Per component it holds a
// Draft (its files as they are now, freely written) and the Component versions the Account knows.
// The Worker wraps one of these in a Durable Object per Account (worker/library-object.js).
//
// Paths are `owner/name/…`, relative to the component's folder:
//
//   aaryan/ribbon/ribbon.js          a file of the Draft (writable)
//   aaryan/ribbon@<version id>/…     the same component as of one version (read-only)
//   core/add/add.svg                 Core (read-only; every Library includes it, as its newest version)
//
// File commands: ls, find, read, write, mkdir, cp, mv, rm. Writing never makes a version; `take`
// does (one version from the Draft, none when it is unchanged since the last), and `reload` takes
// the Drafts of the components a Document uses and says what its `components` section must become.
//
// Layout. A version's file paths mirror the repo's `components/` layout, because modules import
// `../../core/…` by depth (ticket 16): `add/add.js` for a folder component, `clamp.js` for one file.
// Draft paths are relative to the component's own folder, so the Draft of `core/add` has `add.js`
// and `add.svg`, and `core/clamp` has `clamp.js`. A version is laid out as a single file when the
// Draft is exactly `<name>.js`, and as a folder (`<name>/…`) otherwise. A component that grows a
// second file therefore moves a level deeper: its imports of `../core/…` must become `../../core/…`.
//
// Helper folders shared between components (`shader/`, `preview/`, `icons/`, cross-component
// imports) belong to no version yet (open question, ticket 21). Nothing here treats them specially:
// a component's version holds only the component's own files, so a helper a Draft imports from
// another folder is not in the version. Whichever way that is settled, versions keep mirroring
// `components/`, so shared folders can become versions of their own, or be copied into each one.
//
// The Account is a parameter (`account`: the username that owns what the Library makes); accounts
// (ticket 07) hand in the real one. `storage` is a text key/value seam (library/memory-blobs.js:
// `get(key)`, `put(key, text)`); `versions` is the version store; `core()` resolves the newest
// Core versions, `{ "core/add": id }`.

import { componentName, holdComponent, isOwned } from "../core/component-versions.js";
import { handleEdgesOf, removeEdges } from "../core/edits.js";

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SEGMENT = /^[A-Za-z0-9._@-]+$/;
const VERSION = /^[0-9a-f]{64}$/;
const INDEX = "library/index";
const DESCENT_LIMIT = 100_000;

// What a sync checks a component's record against before writing it (putDrafts): the sha256 of its JSON, "null" when absent.
export async function fingerprint(rec) {
	const bytes = new TextEncoder().encode(JSON.stringify(rec ?? null));
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createLibrary({ account, storage, versions, core }) {
	const json = async (key, fallback) => {
		const text = await storage.get(key);
		return text === null ? fallback : JSON.parse(text);
	};
	const names = () => json(INDEX, []);
	const record = (component) => json(`library/c/${component}`, null);
	const save = (component, rec) => storage.put(`library/c/${component}`, JSON.stringify(rec));

	// --- paths ---

	// "owner/name[@version]/rest…" → { owner, name, component, version, nameSegment, rest }.
	function parse(path, { need = 0 } = {}) {
		const segments = path === "" ? [] : typeof path === "string" ? path.split("/") : null;
		if (segments === null || segments.some((segment) => segment === "." || segment === ".." || !SEGMENT.test(segment))) throw new Error(`bad path "${path}"`);
		if (segments.length < need) throw new Error(`bad path "${path}": expected ${need === 2 ? "owner/name" : "owner/name/file"}`);
		const [owner, nameSegment, ...rest] = segments;
		const [name, version] = nameSegment === undefined ? [] : nameSegment.split("@");
		if (owner !== undefined && !NAME.test(owner)) throw new Error(`bad path "${path}": owner`);
		if (name !== undefined && !NAME.test(name)) throw new Error(`bad path "${path}": name`);
		if (version !== undefined && !VERSION.test(version)) throw new Error(`unknown version in "${path}"`);
		return { owner, name, version, nameSegment, rest, component: name === undefined ? undefined : `${owner}/${name}`, depth: segments.length };
	}
	const underComponent = (parsed) => `${parsed.owner}/${parsed.nameSegment}`;

	// --- layout between a version's paths and a Draft's ---

	const draftPaths = (name, files) => {
		const prefix = `${name}/`;
		return Object.keys(files).every((path) => path.startsWith(prefix))
			? Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(prefix.length), text]))
			: { ...files };
	};
	const versionPaths = (name, draft) => {
		const paths = Object.keys(draft);
		if (paths.length === 1 && paths[0] === `${name}.js`) return { ...draft };
		return Object.fromEntries(Object.entries(draft).map(([path, text]) => [`${name}/${path}`, text]));
	};

	async function versionFiles(id) {
		const found = await versions.version(id);
		const files = {};
		for (const path of Object.keys(found.files)) files[path] = await versions.file(id, path);
		return { found, files: draftPaths(found.component.slice(found.component.indexOf("/") + 1), files) };
	}

	// --- what a path points into ---

	// { files: { rel: text }, folders: [rel], exists, readonly: why | null, rec? } for the component
	// (or version) a parsed path names.
	async function open(parsed) {
		if (parsed.owner === "core" || parsed.version !== undefined) {
			const latest = await core();
			let id = parsed.version;
			if (id === undefined) id = latest[parsed.component];
			if (id === undefined) return { exists: false, files: {}, folders: [], readonly: "core components are read-only: copy one to make your own" };
			const found = await versions.version(id);
			const known = found && found.component === parsed.component && (parsed.owner === "core" || (await record(parsed.component))?.versions.includes(id));
			if (!known) throw new Error(`unknown version ${id} of ${parsed.component}`);
			return { exists: true, files: (await versionFiles(id)).files, folders: [], readonly: parsed.version === undefined ? "core components are read-only: copy one to make your own" : "an earlier version is read-only: copy a file out of it to the Draft" };
		}
		const rec = await record(parsed.component);
		if (!rec || !(await names()).includes(parsed.component)) return { exists: false, files: {}, folders: [], readonly: null };
		return { exists: true, files: rec.draft, folders: rec.folders, readonly: null, rec };
	}

	// The Draft of a component to change: refuses Core and versions, makes the component when it is the Account's own.
	async function draftToChange(parsed, { create = false } = {}) {
		if (parsed.owner === "core") throw new Error("core components are read-only: copy one to make your own");
		if (parsed.version !== undefined) throw new Error("an earlier version is read-only: copy a file out of it to the Draft");
		const found = await open(parsed);
		if (found.exists) return found.rec;
		if (!create) throw new Error(`no such component ${parsed.component}`);
		if (parsed.owner !== account) throw new Error(`a component can only be made under your own name "${account}", not "${parsed.owner}"`);
		return { draft: {}, folders: [], versions: [], taken: null };
	}

	async function saveDraft(parsed, rec) {
		const index = await names();
		if (!index.includes(parsed.component)) await storage.put(INDEX, JSON.stringify([...index, parsed.component].sort()));
		await save(parsed.component, rec);
	}

	const relOf = (parsed) => parsed.rest.join("/");
	const isFolder = (found, rel) => rel === "" || Object.keys(found.files).some((path) => path.startsWith(`${rel}/`)) || found.folders.some((folder) => folder === rel || folder.startsWith(`${rel}/`));

	// Files and empty folders under `rel` (or the file itself), keyed relative to it.
	function collect(found, rel) {
		if (rel !== "" && rel in found.files) return { file: true, files: { "": found.files[rel] }, folders: [] };
		if (!isFolder(found, rel)) return null;
		const prefix = rel === "" ? "" : `${rel}/`;
		return {
			file: false,
			files: Object.fromEntries(Object.entries(found.files).filter(([path]) => path.startsWith(prefix)).map(([path, text]) => [path.slice(prefix.length), text])),
			folders: found.folders.filter((folder) => folder.startsWith(prefix)).map((folder) => folder.slice(prefix.length)),
		};
	}

	function putFile(rec, rel, text) {
		if (typeof text !== "string") throw new Error("a file's text must be a string");
		if (isFolder({ files: rec.draft, folders: rec.folders }, rel)) throw new Error(`${rel} is a folder`);
		const parts = rel.split("/");
		for (let i = 1; i < parts.length; i++) if (parts.slice(0, i).join("/") in rec.draft) throw new Error(`${parts.slice(0, i).join("/")} is a file`);
		rec.draft[rel] = text;
	}
	function putFolder(rec, rel) {
		if (rel in rec.draft) throw new Error(`${rel} is a file`);
		const parts = rel.split("/");
		for (let i = 1; i < parts.length; i++) if (parts.slice(0, i).join("/") in rec.draft) throw new Error(`${parts.slice(0, i).join("/")} is a file`);
		if (!isFolder({ files: rec.draft, folders: rec.folders }, rel)) rec.folders.push(rel);
	}

	// --- file commands ---

	async function ls(path = "") {
		const parsed = parse(path);
		if (parsed.depth === 0) {
			const owners = new Set(["core", ...(await names()).map((component) => component.split("/")[0])]);
			return [...owners].sort().map((owner) => ({ path: owner, type: "folder" }));
		}
		if (parsed.depth === 1) {
			const components = parsed.owner === "core" ? Object.keys(await core()) : (await names()).filter((component) => component.startsWith(`${parsed.owner}/`));
			return components.sort().map((component) => ({ path: component, type: "component" }));
		}
		const found = await open(parsed);
		if (!found.exists) throw new Error(`no such component ${parsed.component}`);
		const rel = relOf(parsed);
		const under = collect(found, rel);
		if (!under) throw new Error(`no such path ${path}`);
		if (under.file) return [{ path, type: "file" }];
		const children = new Map();
		for (const entry of [...Object.keys(under.files), ...under.folders]) {
			const [first, ...more] = entry.split("/");
			if (first === "") continue;
			children.set(first, children.get(first) === "folder" || more.length || under.folders.includes(entry) ? "folder" : "file");
		}
		return [...children].map(([name, type]) => ({ path: `${path}/${name}`, type })).sort((a, b) => (a.path < b.path ? -1 : 1));
	}

	// Every file path in the Library: Core (as its newest version) and every Draft.
	async function everyFile() {
		const paths = [];
		for (const component of Object.keys(await core())) {
			const found = await open(parse(component));
			for (const rel of Object.keys(found.files)) paths.push(`${component}/${rel}`);
		}
		for (const component of await names()) for (const rel of Object.keys((await record(component)).draft)) paths.push(`${component}/${rel}`);
		return paths.sort();
	}

	// `pattern` is a glob (`*` within a folder, `**` across folders, `?`), matched against the whole path
	// when it contains a "/", else against the file's name; with no wildcard, part of the path.
	async function find(pattern, { path = "" } = {}) {
		if (typeof pattern !== "string" || pattern === "") throw new Error("a pattern is required");
		const scope = parse(path);
		const prefix = scope.depth === 0 ? "" : `${path}/`;
		const wild = /[*?]/.test(pattern);
		const matches = wild
			? (() => {
					const source = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*|\*|\?/g, (token) => ({ "**": ".*", "*": "[^/]*", "?": "[^/]" })[token]);
					const regexp = new RegExp(`^${source}$`);
					return pattern.includes("/") ? (full) => regexp.test(full) : (full) => regexp.test(full.slice(full.lastIndexOf("/") + 1));
				})()
			: (full) => full.includes(pattern);
		return (await everyFile()).filter((full) => (prefix === "" || full.startsWith(prefix)) && matches(full));
	}

	async function read(path) {
		const parsed = parse(path, { need: 3 });
		const found = await open(parsed);
		if (!found.exists) throw new Error(`no such component ${parsed.component}`);
		const rel = relOf(parsed);
		if (!(rel in found.files)) throw new Error(isFolder(found, rel) ? `${path} is a folder` : `no such file ${path}`);
		return found.files[rel];
	}

	async function write(path, text) {
		const parsed = parse(path, { need: 3 });
		const rec = await draftToChange(parsed, { create: true });
		putFile(rec, relOf(parsed), text);
		await saveDraft(parsed, rec);
	}

	async function mkdir(path) {
		const parsed = parse(path, { need: 3 });
		const rec = await draftToChange(parsed, { create: true });
		putFolder(rec, relOf(parsed));
		await saveDraft(parsed, rec);
	}

	// Copies a file, a folder, or a whole component (to a component not yet there). Source may be anything readable.
	async function cp(from, to) {
		const source = parse(from, { need: 2 });
		const target = parse(to, { need: 2 });
		const found = await open(source);
		if (!found.exists) throw new Error(`no such component ${source.component}`);
		const under = collect(found, relOf(source));
		if (!under) throw new Error(`no such path ${from}`);
		const rec = await draftToChange(target, { create: true });
		if (target.rest.length === 0 && source.rest.length === 0 && Object.keys(rec.draft).length + rec.folders.length > 0) throw new Error(`${target.component} already exists`);
		if (under.file && target.rest.length === 0) throw new Error(`cannot copy a file over a component: ${to}`);
		const base = relOf(target);
		const into = (rel) => [base, rel].filter((part) => part !== "").join("/");
		for (const [rel, text] of Object.entries(under.files)) putFile(rec, into(rel), text);
		for (const folder of under.folders) putFolder(rec, into(folder));
		if (!under.file && base !== "") putFolder(rec, base);
		await saveDraft(target, rec);
	}

	async function mv(from, to) {
		const source = parse(from, { need: 2 });
		if (source.rest.length === 0) throw new Error("a component is not renamed: copy it to make a new component of your own");
		if (to === from || to.startsWith(`${from}/`)) throw new Error("cannot move something into itself");
		await draftToChange(source); // refuses Core and versions before anything is copied
		await cp(from, to);
		await rm(from);
	}

	async function rm(path) {
		const parsed = parse(path, { need: 2 });
		const rec = await draftToChange(parsed);
		const rel = relOf(parsed);
		if (rel === "") {
			await storage.put(INDEX, JSON.stringify((await names()).filter((component) => component !== parsed.component)));
			return;
		}
		if (!collect({ files: rec.draft, folders: rec.folders }, rel)) throw new Error(`no such path ${path}`);
		const gone = (entry) => entry === rel || entry.startsWith(`${rel}/`);
		rec.draft = Object.fromEntries(Object.entries(rec.draft).filter(([entry]) => !gone(entry)));
		rec.folders = rec.folders.filter((entry) => !gone(entry));
		await saveDraft(parsed, rec);
	}

	// --- versions ---

	async function chain(id) {
		const out = [];
		for (let found = await versions.version(id); found && out.length < DESCENT_LIMIT; found = found.parent ? await versions.version(found.parent) : null) out.unshift(found);
		return out;
	}

	// The versions of a component this Library knows, oldest first. Core's are the chain back from its newest.
	async function versionsOf(component) {
		const parsed = parse(component, { need: 2 });
		if (parsed.owner === "core") {
			const id = (await core())[component];
			return id === undefined ? [] : chain(id);
		}
		const rec = await record(component);
		if (!rec || !(await names()).includes(component)) throw new Error(`no such component ${component}`);
		return Promise.all(rec.versions.map((id) => versions.version(id)));
	}

	// Makes one version from the Draft, parent the last one taken, unless the Draft is as that version left it.
	async function take(component) {
		const parsed = parse(component, { need: 2 });
		if (parsed.rest.length || parsed.version) throw new Error(`take a component, not a path: ${component}`);
		if (parsed.owner === "core") {
			const id = (await core())[component];
			if (id === undefined) throw new Error(`no such component ${component}`);
			return { version: id, made: false };
		}
		const rec = await draftToChange(parsed);
		if (Object.keys(rec.draft).length === 0) throw new Error(`${component} has no files to make a version from`);
		if (rec.taken) {
			const last = await versionFiles(rec.taken);
			const same = Object.keys(rec.draft).length === Object.keys(last.files).length && Object.entries(rec.draft).every(([path, text]) => last.files[path] === text);
			if (same) return { version: rec.taken, made: false };
		}
		const made = await versions.makeVersion({ component, parent: rec.taken, author: account, files: versionPaths(parsed.name, rec.draft) });
		if (!rec.versions.includes(made.id)) rec.versions.push(made.id);
		rec.taken = made.id;
		await saveDraft(parsed, rec);
		return { version: made.id, made: true };
	}

	async function descends(id, ancestor) {
		for (let found = await versions.version(id), steps = 0; found && steps < DESCENT_LIMIT; found = found.parent ? await versions.version(found.parent) : null, steps++) {
			if (found.id === ancestor) return true;
		}
		return false;
	}

	// Takes the Drafts of the Account's components that `document` holds or places nodes of (a new
	// component an agent has just written is held for the first time), and says how its `components`
	// section must change: `operations` (a Transaction's), `updated` { component: version id }, `made`
	// (components given a new version now), `skipped` ({ component, reason }). A held version moves
	// only to one that descends from it (a sibling is a deliberate swap, ticket 18), and a Draft
	// unchanged since its last version makes none but still brings a Document that is behind up to it.
	// Core is left alone: its versions arrive with the app. Each component is dealt with on its own.
	async function reload(document) {
		const result = { operations: [], updated: {}, made: [], skipped: [] };
		let section = document;
		const used = new Set(Object.keys(document.components ?? {}));
		for (const node of Object.values(document.nodes ?? {})) if (isOwned(node.component)) used.add(node.component);
		for (const component of [...used].sort()) {
			const held = document.components?.[component];
			if (component.startsWith("core/")) continue;
			try {
				if (!(await names()).includes(component)) throw new Error("not in this Library");
				const taken = await take(component);
				if (taken.made) result.made.push(component);
				if (taken.version === held) continue;
				if (held !== undefined && !(await descends(taken.version, held))) throw new Error("the Draft's version does not descend from the version the Document holds");
				result.operations.push(...holdComponent(section, component, taken.version));
				section = { components: { ...section.components, [component]: taken.version } };
				result.updated[component] = taken.version;
			} catch (error) {
				result.skipped.push({ component, reason: error.message });
			}
		}
		return result;
	}

	// --- the version tree (ADR 0019) ---

	// Every version of `component` this Library knows, by id: the ones taken or added, and all their
	// ancestors (Core's are the chain back from its newest). Records, in no particular order.
	async function known(component) {
		const parsed = parse(component, { need: 2 });
		const roots = [];
		if (parsed.owner === "core") {
			const id = (await core())[component];
			if (id !== undefined) roots.push(id);
		} else {
			const rec = await record(component);
			if (rec && (await names()).includes(component)) roots.push(...rec.versions);
		}
		const all = new Map();
		for (const root of roots) for (const found of await chain(root)) all.set(found.id, found);
		return all;
	}

	// Of the versions this Library knows, how each stands to `id`: `descendants` (made from it, however
	// many steps), `siblings` (neither it, nor above it, nor below it: another branch, such as another
	// Account's change to the same component). Newest first.
	async function relatives(component, id) {
		const all = await known(component);
		if (!all.has(id)) throw new Error(`unknown version ${id} of ${component}`);
		const above = new Set((await chain(id)).map((found) => found.id));
		const out = { descendants: [], siblings: [] };
		for (const found of all.values()) {
			if (above.has(found.id)) continue;
			(await descends(found.id, id) ? out.descendants : out.siblings).push(found);
		}
		for (const list of Object.values(out)) list.sort((a, b) => b.time - a.time || (a.id < b.id ? -1 : 1));
		return out;
	}
	const descendants = async (component, id) => (await relatives(component, id)).descendants;
	const siblings = async (component, id) => (await relatives(component, id)).siblings;

	// Brings a component into this Library from a Document that holds `version` of it, keeping its
	// `owner/name`, with the versions it came from. A component not here starts with that version's
	// files as its Draft (so a reload makes no new version until someone writes). Anyone holding it
	// can then make versions of it (they are authored by this Account). Core is always here.
	async function add(component, version) {
		const parsed = parse(component, { need: 2 });
		if (parsed.rest.length || parsed.version) throw new Error(`add a component, not a path: ${component}`);
		if (parsed.owner === "core") throw new Error("core components are in every Library already");
		const found = await versions.version(version);
		if (!found || found.component !== component) throw new Error(`${version} is not a version of ${component}`);
		const ids = (await chain(version)).map((entry) => entry.id);
		const existing = (await names()).includes(component) ? await record(component) : null;
		const rec = existing ?? { draft: (await versionFiles(version)).files, folders: [], versions: [], taken: version };
		for (const id of ids) if (!rec.versions.includes(id)) rec.versions.push(id);
		await saveDraft(parsed, rec);
		return { component, version, added: existing === null };
	}

	// A new component under this Account's name from another's code: `from` is a component (its Draft,
	// or Core's newest) or one version of it (`owner/name@id`, even one this Library never added, as
	// held by a Document). It has no versions, and no link back: updates to the original are never offered.
	async function duplicate(from, name) {
		const source = parse(from, { need: 2 });
		if (source.rest.length) throw new Error(`duplicate a component, not a path: ${from}`);
		if (!NAME.test(name ?? "")) throw new Error(`bad component name "${name}"`);
		const target = parse(`${account}/${name}`, { need: 2 });
		if ((await names()).includes(target.component)) throw new Error(`${target.component} already exists`);
		let files;
		if (source.version !== undefined) {
			const found = await versions.version(source.version);
			if (!found || found.component !== source.component) throw new Error(`unknown version in "${from}"`);
			files = (await versionFiles(source.version)).files;
		} else {
			const found = await open(source);
			if (!found.exists) throw new Error(`no such component ${source.component}`);
			files = found.files;
		}
		await saveDraft(target, { draft: { ...files }, folders: [], versions: [], taken: null });
		return { component: target.component };
	}

	// --- sync (ticket 20: library/library-sync.js merges, the Worker moves the records) ---

	// Every component's record in the index, by name: what a sync reads. Core is not here.
	async function drafts() {
		const out = {};
		for (const component of await names()) out[component] = await record(component);
		return out;
	}

	// Throws why `rec` is not a record this Library may hold as `component`.
	async function checkRecord(component, rec) {
		const parsed = parse(component, { need: 2 });
		if (parsed.rest.length || parsed.version || parsed.owner === "core") throw new Error(`not a component of an Account: ${component}`);
		if (!rec || typeof rec !== "object" || !rec.draft || typeof rec.draft !== "object" || !Array.isArray(rec.folders) || !Array.isArray(rec.versions)) throw new Error(`${component}: not a component record`);
		const paths = Object.keys(rec.draft);
		for (const path of [...paths, ...rec.folders]) parse(`${component}/${path}`, { need: 3 });
		for (const path of paths) if (typeof rec.draft[path] !== "string") throw new Error(`${component}: ${path} is not text`);
		for (const path of paths) {
			const parts = path.split("/");
			for (let i = 1; i < parts.length; i++) if (parts.slice(0, i).join("/") in rec.draft) throw new Error(`${component}: ${parts.slice(0, i).join("/")} is both a file and a folder`);
		}
		for (const id of [...rec.versions, ...(rec.taken ? [rec.taken] : [])]) {
			const found = await versions.version(id);
			if (!found || found.component !== component) throw new Error(`${component}: unknown version ${id}`);
		}
		if (rec.taken !== null && rec.taken !== undefined && typeof rec.taken !== "string") throw new Error(`${component}: taken`);
		if (parsed.owner !== account && rec.versions.length === 0) throw new Error(`a component can only be made under your own name "${account}", not "${parsed.owner}"`);
	}

	// Replaces components' records (null removes one from the index), each only if its record now still
	// fingerprints as `expect[component]` (the one the caller merged from). Says which were { applied },
	// which were { stale } (changed since: the caller merges again), and which were { rejected } (why).
	async function putDrafts(set, expect = {}) {
		const out = { applied: [], stale: [], rejected: {} };
		for (const component of Object.keys(set).sort()) {
			const rec = set[component];
			try {
				if (rec !== null) await checkRecord(component, rec);
				else parse(component, { need: 2 });
			} catch (error) {
				out.rejected[component] = error.message;
				continue;
			}
			// From here to the write nothing waits on anything but this object's own storage.
			const index = await names();
			const current = index.includes(component) ? await record(component) : null;
			if ((await fingerprint(current)) !== expect[component]) {
				out.stale.push(component);
				continue;
			}
			if (rec === null) await storage.put(INDEX, JSON.stringify(index.filter((name) => name !== component)));
			else {
				if (!index.includes(component)) await storage.put(INDEX, JSON.stringify([...index, component].sort()));
				await save(component, { draft: rec.draft, folders: rec.folders, versions: rec.versions, taken: rec.taken ?? null });
			}
			out.applied.push(component);
		}
		return out;
	}

	// --- update prompts ---

	const dismissedKey = (document) => `library/notnow/${document}`;

	// The updates a Document is offered: for each component it holds, the newest version in this Library
	// that descends from the held one. Only an editor is offered anything (`canEdit`), and a Document
	// the person said "not now" to offers nothing (`document` is its id).
	async function offers(document, { id, canEdit } = {}) {
		if (!canEdit) return [];
		const refused = await json(dismissedKey(id), []);
		const out = [];
		for (const [component, held] of Object.entries(document.components ?? {})) {
			if (refused.includes(component)) continue;
			let ahead;
			try {
				ahead = await descendants(component, held);
			} catch {
				continue; // a version this Library does not know, or a component it does not hold: nothing to offer
			}
			if (ahead.length) out.push({ component, from: held, to: ahead[0].id, author: ahead[0].author, time: ahead[0].time });
		}
		return out;
	}

	// "Not now": this Account is not asked again about `components` for the Document `id`.
	async function notNow(id, components) {
		const refused = await json(dismissedKey(id), []);
		for (const component of components) if (!refused.includes(component)) refused.push(component);
		await storage.put(dismissedKey(id), JSON.stringify(refused.sort()));
	}

	// The operations that make `document` hold `to` of `component`. Updating goes only to a version
	// descending from the held one; swapping goes to any other version of it this Library knows (a
	// sibling, say). Apply them as one Transaction so they undo.
	async function move(document, component, to, { update }) {
		const held = document.components?.[component];
		if (held === undefined) throw new Error(`the Document does not hold ${component}`);
		const all = await known(component);
		if (!all.has(to)) throw new Error(`unknown version ${to} of ${component}`);
		if (to === held) throw new Error(`the Document holds that version already`);
		if (update && !(await descends(to, held))) throw new Error("an update goes to a version that descends from the one the Document holds: swap to move to a sibling");
		const operations = holdComponent(document, component, to);
		// A version with no `handle` port carries its Handles with its marks (ADR 0028): the same
		// edit removes the Handle edges that fed or left it, so undoing it brings them back.
		const dropped = (await declaresHandlePort(component, to)) ? [] : handleEdgesOf(document, component);
		return dropped.length ? [...operations, ...removeEdges(document, dropped).operations] : operations;
	}

	// Whether a version's main file declares a `handle` port (true when it can't be read, so nothing is dropped).
	async function declaresHandlePort(component, id) {
		const name = componentName(component);
		const found = await versions.version(id);
		const main = [`${name}.js`, `${name}/${name}.js`].find((path) => path in (found?.files ?? {}));
		const text = main ? await versions.file(id, main) : null;
		return text === null || /kind:\s*"handle"/.test(text);
	}
	const update = (document, component, to) => move(document, component, to, { update: true });
	const swap = (document, component, to) => move(document, component, to, { update: false });

	// A component's files for a person to download: its Draft (Core's newest version), keyed by path in its folder.
	async function download(component) {
		const parsed = parse(component, { need: 2 });
		const found = await open(parsed);
		if (!found.exists) throw new Error(`no such component ${component}`);
		return { name: parsed.name, files: { ...found.files } };
	}

	return { ls, find, read, write, mkdir, cp, mv, rm, take, versions: versionsOf, reload, download, add, duplicate, relatives, descendants, siblings, offers, notNow, update, swap, drafts, putDrafts };
}
