// One Durable Object per Account, named by the Account's name (ADR 0017, 0019): the Library. It holds a Draft per
// component (its files as they are now, freely written, in DO SQLite) and publishes immutable versions
// (server/versions.js) from them. The Worker calls the RPC methods directly.
//
// Paths are `owner/name/…`, relative to the component's folder:
//
//   aaryan/ribbon/ribbon.js         a file of the Draft (writable; `owner` must be this Account)
//   aaryan/ribbon@<version id>/…    the same component as of one version (read-only)
//   core/add/add.svg                Core, as its newest version (read-only)
//
// Commands: ls, find, read, write, mkdir, cp, mv, rm, duplicate, zip, publish. Writing never makes a
// version; `publish` does (one from the Draft, none new when its files are unchanged). A version's file paths
// are the Draft's, so its entry module is `<name>.js`, served at /versions/<id>/<name>.js. Files are bytes, so a
// component may carry icons, fonts and images; `read` answers { text } for UTF-8 and { base64 } for the rest.

import { DurableObject } from "cloudflare:workers";
import { createVersions, isVersionId, MAX_FILE, MAX_FILES } from "./versions.js";
import { zip } from "./zip.js";

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SEGMENT = /^[A-Za-z0-9._@-]+$/;
const MAX_LIBRARY = 20_000_000; // bytes of Draft files in one Library
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const toBase64 = (bytes) => {
	let binary = "";
	for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
	return btoa(binary);
};

// "owner/name[@version]/rest…" → { owner, name, version, component, rel, depth }.
function parse(path) {
	const segments = path === "" ? [] : typeof path === "string" ? path.split("/") : null;
	if (!segments || segments.some((segment) => segment === "." || segment === ".." || !SEGMENT.test(segment))) throw new Error(`bad path "${path}"`);
	const [owner, head, ...rest] = segments;
	const [name, version] = head === undefined ? [] : head.split("@");
	if ((owner !== undefined && !NAME.test(owner)) || (name !== undefined && !NAME.test(name)) || (version !== undefined && !isVersionId(version))) throw new Error(`bad path "${path}"`);
	return { owner, name, version, component: name && `${owner}/${name}`, rel: rest.join("/"), depth: segments.length };
}

const kindOf = (view, rel) => {
	if (view.paths.includes(rel)) return "file";
	const under = `${rel}/`;
	return rel === "" || view.paths.some((path) => path.startsWith(under)) || view.folders.some((folder) => folder === rel || folder.startsWith(under)) ? "folder" : null;
};

// Glob match: `*` within a folder, `**` across folders, `?` one character. Dynamic programming over the pattern's
// tokens, so no pattern can make it backtrack.
function globMatch(pattern, text) {
	let row = Array.from({ length: text.length + 1 }, (_, at) => at === 0);
	for (const token of pattern.replace(/\*{2,}/g, "**").match(/\*\*|./g) ?? []) {
		const next = new Array(text.length + 1).fill(false);
		next[0] = row[0] && token.startsWith("*");
		for (let at = 1; at <= text.length; at++) {
			const char = text[at - 1];
			if (token === "**") next[at] = row[at] || next[at - 1];
			else if (token === "*") next[at] = row[at] || (char !== "/" && next[at - 1]);
			else next[at] = row[at - 1] && (token === "?" ? char !== "/" : char === token);
		}
		row = next;
	}
	return row[text.length];
}

export class LibraryObject extends DurableObject {
	#versions;

	constructor(ctx, env) {
		super(ctx, env);
		this.#versions = createVersions(env.COMPONENT_FILES);
		ctx.storage.sql.exec("create table if not exists components (name text primary key, head text)");
		ctx.storage.sql.exec("create table if not exists draft_files (component text not null, path text not null, data blob not null, primary key (component, path))");
		ctx.storage.sql.exec("create table if not exists folders (component text not null, path text not null, primary key (component, path))");
		ctx.storage.sql.exec("create table if not exists sync_drafts (id integer primary key check (id = 1), revision integer not null)");
		ctx.storage.sql.exec("insert or ignore into sync_drafts values (1, 0)");
		ctx.storage.sql.exec("create table if not exists sync_baseline (component text primary key, draft text not null)");
		for (const table of ["components", "draft_files", "folders"]) for (const action of ["insert", "update", "delete"]) {
			ctx.storage.sql.exec(`create trigger if not exists sync_${table}_${action} after ${action} on ${table}
				begin update sync_drafts set revision = revision + 1 where id = 1; end`);
		}

	}

	get #owner() {
		return this.ctx.id.name;
	}
	#rows(query, ...bindings) {
		return [...this.ctx.storage.sql.exec(query, ...bindings)];
	}

	// What a parsed path points into: { exists, head, paths, folders, bytes(rel) }. `head` is the version the
	// component is at (a Draft's last published one).
	async #view(p) {
		if (p.owner === "core" || p.version) {
			const heads = await this.#versions.coreHeads();
			const id = p.version ?? (Object.hasOwn(heads, p.component) ? heads[p.component] : undefined);
			const record = id && (await this.#versions.get(id));
			if (!record || record.name !== p.component) throw new Error(`no such component ${p.component}${p.version ? `@${p.version}` : ""}`);
			return { exists: true, head: id, paths: Object.keys(record.files), folders: [], bytes: (rel) => this.#versions.file(id, rel) };
		}
		return this.#draft(p.component);
	}

	#draft(component) {
		const [row] = this.#rows("select head from components where name = ?", component);
		const paths = this.#rows("select path from draft_files where component = ?", component).map((file) => file.path);
		const folders = this.#rows("select path from folders where component = ?", component).map((folder) => folder.path);
		const bytes = async (rel) => {
			const [file] = this.#rows("select data from draft_files where component = ? and path = ?", component, rel);
			return file ? new Uint8Array(file.data) : null;
		};
		return { exists: Boolean(row), head: row?.head ?? null, paths, folders, bytes };
	}

	// The parsed path of a Draft this Account may change.
	#writable(path, depth = 2) {
		const p = parse(path);
		if (p.depth < depth) throw new Error(`bad path "${path}": expected ${depth === 2 ? "owner/name" : "owner/name/file"}`);
		if (p.owner === "core") throw new Error("core components are read-only: copy one to make your own");
		if (p.version) throw new Error("an earlier version is read-only: copy a file out of it to the Draft");
		if (p.owner !== this.#owner) throw new Error(`a component can only be made under your own name "${this.#owner}", not "${p.owner}"`);
		return p;
	}

	async #existing(p) {
		const view = await this.#view(p);
		if (!view.exists) throw new Error(`no such component ${p.component}`);
		return view;
	}

	// Writes a file (text or bytes) or, with null, a folder into the Draft, synchronously, so what was checked is still true
	// when it lands. A component holds a limited number of files and a Library a limited number of bytes.
	#put(component, rel, content) {
		const draft = this.#draft(component);
		const parts = rel.split("/");
		for (let i = 1; i < parts.length; i++) if (draft.paths.includes(parts.slice(0, i).join("/"))) throw new Error(`${parts.slice(0, i).join("/")} is a file`);
		if (content === null) {
			if (kindOf(draft, rel) === "file") throw new Error(`${rel} is a file`);
			if (kindOf(draft, rel) === null) this.ctx.storage.sql.exec("insert into folders values (?, ?)", component, rel);
			return;
		}
		const data = typeof content === "string" ? encoder.encode(content) : content;
		if (!(data instanceof Uint8Array)) throw new Error("a file's content must be text or bytes");
		if (data.length > MAX_FILE) throw new Error(`${rel} is too large`);
		if (kindOf(draft, rel) === "folder") throw new Error(`${rel} is a folder`);
		if (!draft.paths.includes(rel) && draft.paths.length >= MAX_FILES) throw new Error(`a component holds at most ${MAX_FILES} files`);
		const [{ held }] = this.#rows("select coalesce(sum(length(data)), 0) as held from draft_files where not (component = ? and path = ?)", component, rel);
		if (held + data.length > MAX_LIBRARY) throw new Error("the Library is full");
		this.ctx.storage.sql.exec("insert or ignore into components values (?, null)", component);
		this.ctx.storage.sql.exec("insert or replace into draft_files values (?, ?, ?)", component, rel, data);
	}

	async ls(path = "") {
		const p = parse(path);
		if (p.depth === 0) return ["core", this.#owner].map((owner) => ({ path: owner, type: "folder" }));
		if (p.depth === 1) {
			const names = p.owner === "core" ? Object.keys(await this.#versions.coreHeads()) : p.owner === this.#owner ? this.#rows("select name from components").map((row) => row.name) : [];
			return names.sort().map((name) => ({ path: name, type: "component" }));
		}
		const view = await this.#existing(p);
		const kind = kindOf(view, p.rel);
		if (!kind) throw new Error(`no such path ${path}`);
		if (kind === "file") return [{ path, type: "file" }];
		const prefix = p.rel && `${p.rel}/`;
		const children = new Map();
		for (const entry of [...view.paths, ...view.folders]) {
			if (!entry.startsWith(prefix)) continue;
			const [first, ...more] = entry.slice(prefix.length).split("/");
			children.set(first, children.get(first) === "folder" || more.length || view.folders.includes(entry) ? "folder" : "file");
		}
		return [...children].map(([name, type]) => ({ path: `${path}/${name}`, type })).sort((a, b) => (a.path < b.path ? -1 : 1));
	}

	// The paths of files in the Library (Core's newest and every Draft) under `path` that match `pattern`.
	async find(pattern, path = "") {
		if (typeof pattern !== "string" || !pattern || pattern.length > 200) throw new Error("find needs a pattern of up to 200 characters");
		parse(path);
		const all = [];
		for (const [component, id] of Object.entries(await this.#versions.coreHeads())) for (const rel of Object.keys((await this.#versions.get(id)).files)) all.push(`${component}/${rel}`);
		for (const { component, path: rel } of this.#rows("select component, path from draft_files")) all.push(`${component}/${rel}`);
		const wildcard = /[*?]/.test(pattern);
		const within = path === "" ? all : all.filter((file) => file.startsWith(`${path}/`));
		return within.filter((file) => (wildcard ? globMatch(pattern, pattern.includes("/") ? file : file.split("/").at(-1)) : file.includes(pattern))).sort();
	}

	async read(path) {
		const p = parse(path);
		if (p.depth < 3) throw new Error(`bad path "${path}": expected owner/name/file`);
		const bytes = await (await this.#existing(p)).bytes(p.rel);
		if (bytes === null) throw new Error(`no such file ${path}`);
		try {
			return { text: decoder.decode(bytes) };
		} catch {
			return { base64: toBase64(bytes) };
		}
	}

	write(path, content) {
		const p = this.#writable(path, 3);
		this.#put(p.component, p.rel, content);
		return { path };
	}

	mkdir(path) {
		const p = this.#writable(path);
		if (p.depth === 2) this.ctx.storage.sql.exec("insert or ignore into components values (?, null)", p.component);
		else this.#put(p.component, p.rel, null);
		return { path };
	}

	// Copies a file, a folder or a whole component (from anywhere readable) into a Draft. A new component starts at the version
	// it was copied from, so its first version descends from it.
	async cp(from, to) {
		const source = parse(from);
		const target = this.#writable(to);
		if (source.depth < 2) throw new Error(`bad path "${from}"`);
		const view = await this.#existing(source);
		const kind = kindOf(view, source.rel);
		if (!kind) throw new Error(`no such path ${from}`);
		if (kind === "file" && target.depth === 2) throw new Error(`copying a file needs a file path to copy to, not ${to}`);
		const under = source.rel && `${source.rel}/`;
		const base = kind === "file" ? "" : target.rel && `${target.rel}/`;
		const files = [];
		for (const path of kind === "file" ? [source.rel] : view.paths.filter((path) => path.startsWith(under))) files.push([kind === "file" ? target.rel : base + path.slice(under.length), await view.bytes(path)]);
		const folders = kind === "file" ? [] : view.folders.filter((folder) => folder.startsWith(under)).map((folder) => base + folder.slice(under.length));
		this.ctx.storage.transactionSync(() => {
			const draft = this.#draft(target.component);
			if (kind !== "file" && (target.depth === 2 ? draft.exists : kindOf(draft, target.rel) !== null)) throw new Error(`${to} already exists`);
			this.ctx.storage.sql.exec("insert or ignore into components values (?, null)", target.component);
			if (!draft.exists && source.depth === 2) this.ctx.storage.sql.exec("update components set head = ? where name = ?", view.head, target.component);
			for (const [rel, text] of files) this.#put(target.component, rel, text);
			for (const rel of folders) this.#put(target.component, rel, null);
		});
		return { path: to };
	}

	async mv(from, to) {
		this.#writable(from);
		if (to === from || to.startsWith(`${from}/`)) throw new Error(`cannot move ${from} into itself`);
		await this.cp(from, to);
		this.rm(from);
		return { path: to };
	}

	rm(path) {
		const p = this.#writable(path);
		const draft = this.#draft(p.component);
		const kind = p.depth === 2 ? "folder" : kindOf(draft, p.rel);
		if (!draft.exists || !kind) throw new Error(`no such path ${path}`);
		const under = `${p.rel}/`;
		this.ctx.storage.transactionSync(() => {
			for (const rel of draft.paths) if (p.depth === 2 || rel === p.rel || rel.startsWith(under)) this.ctx.storage.sql.exec("delete from draft_files where component = ? and path = ?", p.component, rel);
			for (const rel of draft.folders) if (p.depth === 2 || rel === p.rel || rel.startsWith(under)) this.ctx.storage.sql.exec("delete from folders where component = ? and path = ?", p.component, rel);
			if (p.depth === 2) this.ctx.storage.sql.exec("delete from components where name = ?", p.component);
		});
		return { path };
	}

	// A new component `name` under this Account's name, from `source` (a component of Core, an earlier version, or a Draft).
	async duplicate(source, name) {
		this.#writable(name);
		if (parse(source).depth !== 2) throw new Error("duplicate a whole component: owner/name");
		await this.cp(source, name);
		return { name };
	}

	// The Draft of `path` (owner/name, or owner/name@version) as a zip.
	async zip(path) {
		const p = parse(path);
		if (p.depth !== 2) throw new Error("zip a whole component: owner/name");
		const view = await this.#existing(p);
		return zip(Object.fromEntries(await Promise.all(view.paths.sort().map(async (rel) => [rel, await view.bytes(rel)]))));
	}

	// An atomic snapshot used only by authenticated synchronization, including empty folders.
	syncDrafts(withBaseline = false) {
		const rows = this.#rows("select name, head from components order by name");
		const drafts = Object.fromEntries(rows.map(({ name, head }) => [name, { head, files: {}, folders: [] }]));
		for (const { component, path, data } of this.#rows("select component, path, data from draft_files order by component, path")) {
			Object.defineProperty(drafts[component].files, path, { value: toBase64(new Uint8Array(data)), enumerable: true });
		}
		for (const { component, path } of this.#rows("select component, path from folders order by component, path")) drafts[component].folders.push(path);
		return {
			revision: this.#rows("select revision from sync_drafts where id = 1")[0].revision,
			drafts,
			...(withBaseline && { baseline: Object.fromEntries(this.#rows("select component, draft from sync_baseline").map(({ component, draft }) => [component, JSON.parse(draft)])) }),
		};
	}

	replaceSyncDrafts(revision, drafts, baseline) {
		if (!drafts || typeof drafts !== "object" || Array.isArray(drafts)) throw new Error("invalid Library drafts");
		const current = this.syncDrafts();
		if (current.revision !== revision) return { stale: true };
		const prepared = new Map();
		for (const [component, draft] of Object.entries(drafts)) {
			const p = this.#writable(component);
			if (p.depth !== 2 || !draft || !Array.isArray(draft.folders) || !draft.files || typeof draft.files !== "object" || Array.isArray(draft.files) || (draft.head !== null && !isVersionId(draft.head))) throw new Error("invalid Library draft");
			if (JSON.stringify(current.drafts[component]) === JSON.stringify(draft)) continue;
			for (const rel of [...draft.folders, ...Object.keys(draft.files)]) this.#writable(`${component}/${rel}`, 3);
			const files = Object.entries(draft.files).map(([path, data]) => {
				if (typeof data !== "string" || data.length > Math.ceil(MAX_FILE / 3) * 4) throw new Error(`${path} is too large`);
				return [path, Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))];
			});
			prepared.set(component, { ...draft, files });
		}
		this.ctx.storage.transactionSync(() => {
			for (const component of Object.keys(current.drafts)) if (!Object.hasOwn(drafts, component) || prepared.has(component)) {
				for (const table of ["draft_files", "folders"]) this.ctx.storage.sql.exec(`delete from ${table} where component = ?`, component);
				this.ctx.storage.sql.exec("delete from components where name = ?", component);
			}
			for (const [component, { head, files, folders }] of prepared) {
				this.ctx.storage.sql.exec("insert into components values (?, ?)", component, head);
				for (const folder of folders) this.#put(component, folder, null);
				for (const [path, data] of files) this.#put(component, path, data);
			}
			if (baseline) {
				this.ctx.storage.sql.exec("delete from sync_baseline");
				for (const [component, draft] of Object.entries(baseline)) this.ctx.storage.sql.exec("insert into sync_baseline values (?, ?)", component, JSON.stringify(draft));
			}
		});
		return { stale: false };
	}


	// Publishes the Draft of `name` ("owner/name") as a version with `manifest` (the caller read it from importing the module).
	// Unchanged files give the version the Draft is already at.
	async publish(name, manifest) {
		const p = this.#writable(name);
		const draft = this.#draft(p.component);
		if (!draft.exists) throw new Error(`no such component ${p.component}`);
		if (!draft.paths.includes(`${p.name}.js`)) throw new Error(`${p.name}.js is missing: a component's entry module is named after it`);
		const files = Object.fromEntries(await Promise.all(draft.paths.map(async (rel) => [rel, await draft.bytes(rel)])));
		const record = await this.#versions.publish({ name: p.component, files, manifest, parent: draft.head });
		this.ctx.storage.sql.exec("update components set head = ? where name = ?", record.id, p.component);
		return record;
	}
}
