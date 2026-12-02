// Component versions (ADR 0018, 0019): immutable, never deleted, stored over a blob store (see
// memory-blobs.js; R2 in the Worker). Platform-free.
//
//   version record   versions/<id>         { id, component, parent, author, time, files: { path: hash } }
//   file content     files/<hash>          the text, stored once however many versions hold it
//   Core heads       heads/core            { bundle, latest: { "core/<name>": id } }, and per component
//                    heads/core/<name>     the id of its newest version
//   Core by files    core-files/core/<name>/<hash of its files>   the id of the Core version holding exactly those files
//
// A version's id is a hash of its component, parent, author and files (not the time), so making the
// same version twice is making it once. A Core version's id leaves the parent out (ADR 0036): every
// server publishes Core from its own history (a Local server makes one at each edit under `wrangler dev`,
// the cloud one per deploy), so only without it do the same files have the same id everywhere.
// The paths of `files` are what a browser asks for under /versions/<id>/components/<path>.

const sha256 = async (text) =>
	[...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// A bounded memory of what was read: a version record and a file are immutable (the id and the hash
// are of their content), so a hit is always right and a repeat read costs no blob get. Misses are
// never remembered (a version may be imported a moment later). Oldest entries go first.
function remember(limit, sizeOf = () => 1) {
	const held = new Map();
	let size = 0;
	return {
		get: (key) => held.get(key),
		set(key, value) {
			if (held.has(key)) return;
			held.set(key, value);
			size += sizeOf(value);
			for (const [oldest, old] of held) {
				if (size <= limit) break;
				held.delete(oldest);
				size -= sizeOf(old);
			}
		},
	};
}

// The hash of every file of Core, per component, and of the whole: what publishCore compares with
// heads/core. scripts/component-manifest.js works it out at build time, so an isolate need not hash
// 640 KB of text to find that nothing changed.
export async function coreHashes(core) {
	const names = Object.keys(core).sort();
	const hashed = {};
	for (const name of names) {
		hashed[name] = {};
		for (const path of Object.keys(core[name]).sort()) hashed[name][path] = await sha256(core[name][path]);
	}
	return { hashed, bundle: await sha256(JSON.stringify(hashed)) };
}

const filesKey = (hashes) => sha256(JSON.stringify(Object.keys(hashes).sort().map((path) => [path, hashes[path]])));

// The id of a version with these file hashes. Core's is of its files alone (see the header).
const idOf = (component, parent, author, hashes) => sha256(JSON.stringify(author === "core" ? ["core", component, hashes] : [component, parent, author, hashes]));
// The id a Core version was given before ADR 0036, its parent included: such versions stay, and are still brought over.
const parentedId = (component, parent, author, hashes) => sha256(JSON.stringify([component, parent, author, hashes]));

export function createVersionStore({ blobs, now = Date.now }) {
	const versionsSeen = remember(2000);
	const filesSeen = remember(4_000_000, (text) => text.length + 64);
	const fileText = async (hash) => {
		const seen = filesSeen.get(hash);
		if (seen !== undefined) return seen;
		const text = await blobs.get(`files/${hash}`);
		if (text !== null) filesSeen.set(hash, text);
		return text;
	};
	const json = async (key) => {
		const text = await blobs.get(key);
		return text === null ? null : JSON.parse(text);
	};

	// Stores each file once (by hash), then the record. `files` maps path to text.
	async function makeVersion({ component, parent, author, files }) {
		const hashes = {};
		for (const path of Object.keys(files).sort()) {
			const hash = await sha256(files[path]);
			hashes[path] = hash;
			if ((await blobs.get(`files/${hash}`)) === null) await blobs.put(`files/${hash}`, files[path]);
		}
		const id = await idOf(component, parent, author, hashes);
		const existing = await json(`versions/${id}`);
		if (existing) return existing;
		const record = { id, component, parent, author, time: now(), files: hashes };
		await blobs.put(`versions/${id}`, JSON.stringify(record));
		return record;
	}

	// Brings in a version made elsewhere (ticket 20: the other side of a sync), as it was made: its record is kept
	// exactly, `time` included. The file hashes and the id are worked out again from `files` (path to text), and a
	// record that does not match them is refused, so what is stored is always what its id says. Idempotent.
	async function importVersion(record, files) {
		const bad = (why) => new Error(`not a version: ${why}`);
		if (!record || typeof record !== "object" || typeof record.component !== "string" || typeof record.author !== "string") throw bad("component and author");
		if (record.parent !== null && !/^[0-9a-f]{64}$/.test(record.parent ?? "")) throw bad("parent");
		if (!Number.isFinite(record.time)) throw bad("time");
		if (!record.files || typeof record.files !== "object" || !files || typeof files !== "object") throw bad("files");
		const hashes = {};
		for (const path of Object.keys(files).sort()) {
			if (typeof files[path] !== "string") throw bad(`${path} is not text`);
			hashes[path] = await sha256(files[path]);
		}
		if (JSON.stringify(Object.keys(record.files).sort()) !== JSON.stringify(Object.keys(hashes)) || Object.keys(hashes).some((path) => record.files[path] !== hashes[path])) throw bad("its files do not match");
		const id = record.id;
		const matches = id === (await idOf(record.component, record.parent, record.author, hashes)) || (record.author === "core" && id === (await parentedId(record.component, record.parent, record.author, hashes)));
		if (!matches) throw bad("its id does not match its content");
		const existing = await json(`versions/${id}`);
		if (existing) return existing;
		for (const path of Object.keys(hashes)) if ((await blobs.get(`files/${hashes[path]}`)) === null) await blobs.put(`files/${hashes[path]}`, files[path]);
		const stored = { id, component: record.component, parent: record.parent, author: record.author, time: record.time, files: hashes };
		await blobs.put(`versions/${id}`, JSON.stringify(stored));
		return stored;
	}

	const version = async (id) => {
		if (!/^[0-9a-f]{64}$/.test(id)) return null;
		const seen = versionsSeen.get(id);
		if (seen !== undefined) return seen;
		const record = await json(`versions/${id}`);
		if (record) versionsSeen.set(id, record);
		return record;
	};

	async function file(id, path) {
		const hash = (await version(id))?.files[path];
		return hash === undefined ? null : fileText(hash);
	}

	// The id of a Core version of `component` this store published itself whose files are exactly `hashes` ({ path: hash }),
	// or null. What lets the cloud take a Core version a Local server made (ADR 0036): the code is the cloud's own Core,
	// only the id differs. Found by its files (written at publish), else by walking back from the newest, for versions
	// published before that was kept.
	async function coreVersionWith(component, hashes) {
		if (!component.startsWith("core/") || !hashes || typeof hashes !== "object") return null;
		const key = await filesKey(hashes);
		const indexed = await blobs.get(`core-files/${component}/${key}`);
		if (indexed !== null) return indexed;
		let at = await blobs.get(`heads/${component}`);
		for (let steps = 0; at && steps < 10_000; steps++) {
			const record = await version(at);
			if (!record || record.author !== "core") return null;
			if ((await filesKey(record.files)) === key) return record.id;
			at = record.parent;
		}
		return null;
	}

	// Turns the Core components found in the repo (`{ name: { path: text } }`) into versions of
	// `core/<name>`: one whose parent is the component's previous Core version when its files
	// changed, none when they did not. Resolves `{ "core/<name>": id }`, the newest of each.
	// `known` is coreHashes(core) made earlier (at build time), to skip hashing here. A publish that dies
	// part-way (a CPU limit) is resumable: each component's head is written as it is done, so the next
	// one finds those unchanged and only makes the rest; heads/core is written last.
	async function publishCore(core, known) {
		const names = Object.keys(core).sort();
		const { hashed, bundle } = known ?? (await coreHashes(core));
		const head = await json("heads/core");
		if (head?.bundle === bundle) return head.latest;

		const latest = {};
		for (const name of names) {
			const component = `core/${name}`;
			const previous = await blobs.get(`heads/${component}`);
			const record = previous ? await version(previous) : null;
			const unchanged = record && JSON.stringify(record.files) === JSON.stringify(hashed[name]);
			latest[component] = unchanged ? record.id : (await makeVersion({ component, parent: record?.id ?? null, author: "core", files: core[name] })).id;
			if (!unchanged) {
				await blobs.put(`core-files/${component}/${await filesKey(hashed[name])}`, latest[component]);
				await blobs.put(`heads/${component}`, latest[component]);
			}
		}
		await blobs.put("heads/core", JSON.stringify({ bundle, latest }));
		return latest;
	}

	return { makeVersion, importVersion, version, file, publishCore, coreVersionWith };
}
