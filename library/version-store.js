// Component versions (ADR 0018, 0019): immutable, never deleted, stored over a blob store (see
// memory-blobs.js; R2 in the Worker). Platform-free.
//
//   version record   versions/<id>         { id, component, parent, author, time, files: { path: hash } }
//   file content     files/<hash>          the text, stored once however many versions hold it
//   Core heads       heads/core            { bundle, latest: { "core/<name>": id } }, and per component
//                    heads/core/<name>     the id of its newest version
//
// A version's id is a hash of its component, parent, author and files (not the time), so making the
// same version twice is making it once: two servers publishing the same Core at once agree.
// The paths of `files` are what a browser asks for under /modules/<id>/components/<path>.

const sha256 = async (text) =>
	[...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export function createVersionStore({ blobs, now = Date.now }) {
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
		const id = await sha256(JSON.stringify([component, parent, author, hashes]));
		const existing = await json(`versions/${id}`);
		if (existing) return existing;
		const record = { id, component, parent, author, time: now(), files: hashes };
		await blobs.put(`versions/${id}`, JSON.stringify(record));
		return record;
	}

	const version = (id) => (/^[0-9a-f]{64}$/.test(id) ? json(`versions/${id}`) : null);

	async function file(id, path) {
		const hash = (await version(id))?.files[path];
		return hash === undefined ? null : blobs.get(`files/${hash}`);
	}

	// Turns the Core components found in the repo (`{ name: { path: text } }`) into versions of
	// `core/<name>`: one whose parent is the component's previous Core version when its files
	// changed, none when they did not. Resolves `{ "core/<name>": id }`, the newest of each.
	async function publishCore(core) {
		const names = Object.keys(core).sort();
		const hashed = {};
		for (const name of names) {
			hashed[name] = {};
			for (const path of Object.keys(core[name]).sort()) hashed[name][path] = await sha256(core[name][path]);
		}
		const bundle = await sha256(JSON.stringify(hashed));
		const head = await json("heads/core");
		if (head?.bundle === bundle) return head.latest;

		const latest = {};
		for (const name of names) {
			const component = `core/${name}`;
			const previous = await blobs.get(`heads/${component}`);
			const record = previous ? await version(previous) : null;
			const unchanged = record && JSON.stringify(record.files) === JSON.stringify(hashed[name]);
			latest[component] = unchanged ? record.id : (await makeVersion({ component, parent: record?.id ?? null, author: "core", files: core[name] })).id;
			if (!unchanged) await blobs.put(`heads/${component}`, latest[component]);
		}
		await blobs.put("heads/core", JSON.stringify({ bundle, latest }));
		return latest;
	}

	return { makeVersion, version, file, publishCore };
}
