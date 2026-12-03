// Component versions (ADR 0018, 0019, 0036): immutable, content-addressed, kept in R2. Used by LibraryObject and the Worker.
//
//   files/<hash>            a file's text, stored once however many versions hold it
//   versions/<id>           the Version record { id, name, parent, files: { path: hash }, manifest, created }
//   children/<parent>/<id>  an empty marker per child, so a version's descendants can be listed
//   heads/core              { bundle, latest: { "core/<name>": id } }: what the app shipped with, and the id of each
//
// A version's id is the SHA-256 of its name and files (sorted paths with each content hash; ADR 0036), so the
// same files published as the same component have the same id on every server, whoever publishes them and
// whatever the parent, while the same files under another name are another version with its own record
// (nobody can take over another's name by publishing its files first). Records hold the manifest
// (engine/component-manifest.js) as given: the Worker never parses component code. Files are bytes (text,
// images, fonts alike); a file given as a string is stored as its UTF-8.

import { checkManifest } from "../engine/component-manifest.js";

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\/[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const ID = /^[0-9a-f]{64}$/;
export const MAX_FILE = 1_000_000; // bytes; a DO SQLite row holds at most 2 MB
export const MAX_FILES = 200; // per component
const encoder = new TextEncoder();
const bytesOf = (content) => (typeof content === "string" ? encoder.encode(content) : content);

export const isVersionId = (id) => typeof id === "string" && ID.test(id);

// SHA-256 as hex of a string or bytes.
export async function sha256(content) {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytesOf(content)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// { path: content } → { path: hash }, in path order.
export async function hashFiles(files) {
	const hashes = [];
	for (const path of Object.keys(files).sort()) hashes.push([path, await sha256(files[path])]);
	return Object.fromEntries(hashes);
}

export const idOfHashes = (name, hashes) => sha256(JSON.stringify([name, Object.keys(hashes).sort().map((path) => [path, hashes[path]])]));

export const versionIdOf = async (name, files) => idOfHashes(name, await hashFiles(files));

function checkFiles(files) {
	const paths = Object.keys(files ?? {});
	if (!paths.length) throw new Error("a version needs at least one file");
	if (paths.length > MAX_FILES) throw new Error(`a component holds at most ${MAX_FILES} files`);
	for (const path of paths) {
		if (typeof files[path] !== "string" && !(files[path] instanceof Uint8Array)) throw new Error(`${path} is not text or bytes`);
		if (bytesOf(files[path]).length > MAX_FILE) throw new Error(`${path} is too large`);
		if (path.split("/").some((part) => part === "." || part === ".." || !SEGMENT.test(part))) throw new Error(`bad file path "${path}"`);
	}
}

export function createVersions(bucket) {
	const json = async (key) => {
		const object = await bucket.get(key);
		return object === null ? null : JSON.parse(await object.text());
	};
	const seen = new Map(); // records are immutable, so a hit is always right

	const get = async (id) => {
		if (!isVersionId(id)) return null;
		if (!seen.has(id)) {
			const record = await json(`versions/${id}`);
			if (!record) return null;
			seen.set(id, record);
		}
		return seen.get(id);
	};

	// The bytes of one file of a version, or null.
	async function file(id, path) {
		const record = await get(id);
		const object = record && Object.hasOwn(record.files, path) && (await bucket.get(`files/${record.files[path]}`));
		return object ? new Uint8Array(await object.arrayBuffer()) : null;
	}

	// Stores `files` ({ path: text or bytes }) as a version of `name` ("owner/name") with `manifest`, and returns its record.
	// Files already held are not written again, and a version already held is returned as it was recorded.
	async function publish({ name, files, manifest, parent = null, created = new Date().toISOString() }) {
		if (typeof name !== "string" || !NAME.test(name)) throw new Error(`bad component name "${name}": expected owner/name`);
		checkFiles(files);
		checkManifest(manifest);
		if (parent !== null && !isVersionId(parent)) throw new Error("bad parent version");
		const hashes = await hashFiles(files);
		const id = await idOfHashes(name, hashes);
		const existing = await get(id);
		if (existing) {
			if (existing.name !== name) throw new Error(`version ${id} is recorded as ${existing.name}, not ${name}`);
			return existing;
		}
		for (const [path, hash] of Object.entries(hashes)) if ((await bucket.head(`files/${hash}`)) === null) await bucket.put(`files/${hash}`, bytesOf(files[path]));
		const record = { id, name, parent, files: hashes, manifest, created };
		await bucket.put(`versions/${id}`, JSON.stringify(record));
		if (parent) await bucket.put(`children/${parent}/${id}`, "");
		seen.set(id, record);
		return record;
	}

	// The versions made from `id`, directly or through others, nearest first.
	async function descendants(id) {
		const found = [];
		for (let queue = [id]; queue.length; ) {
			const children = [];
			for (const parent of queue) {
				for (const { key } of (await bucket.list({ prefix: `children/${parent}/` })).objects) children.push(key.split("/")[2]);
			}
			found.push(...children);
			queue = children;
		}
		return Promise.all(found.map(get));
	}

	async function byOwner(owner) {
		const found = [];
		let cursor;
		do {
			const page = await bucket.list({ prefix: "versions/", cursor });
			for (const { key } of page.objects) {
				const record = await get(key.slice("versions/".length));
				if (record?.name.split("/")[0] === owner) found.push(record);
			}
			cursor = page.truncated ? page.cursor : undefined;
		} while (cursor);
		return found;
	}

	const coreHeads = async () => (await json("heads/core"))?.latest ?? {};

	// Publishes the app's Core: `bundle` is { "core/<name>": { files, manifest } }. Each component whose files changed
	// since the last publish becomes a version whose parent is its previous one; the rest are left alone. Idempotent
	// (a version is written by its id, so deploys that overlap write the same things), and a no-op when nothing changed.
	// `heads/core` is replaced only if nobody else replaced it meanwhile; if somebody did, theirs stands. A version
	// under a Core name that is not Core's is refused by `publish`. Resolves { "core/<name>": id }.
	async function publishCore(bundle) {
		const ids = {};
		for (const name of Object.keys(bundle).sort()) ids[name] = await versionIdOf(name, bundle[name].files);
		const hash = await sha256(JSON.stringify(ids));
		const object = await bucket.get("heads/core");
		const heads = object && JSON.parse(await object.text());
		if (heads?.bundle === hash) return heads.latest;
		for (const name of Object.keys(ids)) {
			const previous = heads?.latest[name];
			await publish({ name, files: bundle[name].files, manifest: bundle[name].manifest, parent: previous && previous !== ids[name] ? previous : null });
		}
		const onlyIf = object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" };
		if ((await bucket.put("heads/core", JSON.stringify({ bundle: hash, latest: ids }), { onlyIf })) === null) return (await json("heads/core"))?.latest ?? ids;
		return ids;
	}

	return { get, file, publish, descendants, publishCore, coreHeads, byOwner };
}
