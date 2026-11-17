// Loads component modules by version (ADRs 0018, 0024): each `owner/name` is imported from a URL
// that names the Component version, so a Document runs the version it holds, a module URL never
// changes and the browser may keep it forever. Nothing here touches the page: the server's
// answers and the import are passed in.
//
// The server answers `/api/component-versions` ({ "core/add": { id, main } }: the latest of what
// it can offer) and `/api/versions/<id>` ({ id, main, ... }) for any version.

// Where a version's file is served: its path is as the module imports its neighbours.
export const moduleUrl = (version, path) => `/versions/${version}/components/${path}`;

// `decorate(module, url)` may wrap each imported module (the page adds the icon's URL).
export function createVersionedComponents({ fetchJson, importModule, decorate = (module) => module }) {
	const mains = new Map(); // version id → path of its main file
	const modules = new Map(); // version id → the module

	// The newest version of each component the server offers: { "core/add": id }.
	async function latest() {
		const offered = await fetchJson("/api/component-versions");
		const ids = {};
		for (const [name, { id, main }] of Object.entries(offered)) {
			mains.set(id, main);
			ids[name] = id;
		}
		return ids;
	}

	async function moduleOf(id) {
		if (modules.has(id)) return modules.get(id);
		if (!mains.has(id)) mains.set(id, (await fetchJson(`/api/versions/${id}`)).main);
		const loaded = decorate(await importModule(moduleUrl(id, mains.get(id))), moduleUrl(id, mains.get(id)));
		modules.set(id, loaded);
		return loaded;
	}

	// Imports the versions asked for, `wanted` being { "owner/name": id }. Resolves the loaded
	// components by name, and a message for each that did not load (evaluation treats its nodes as errored).
	async function load(wanted) {
		const entries = Object.entries(wanted);
		const settled = await Promise.allSettled(entries.map(([, id]) => moduleOf(id)));
		const components = {};
		const failures = {};
		settled.forEach((result, i) => {
			const name = entries[i][0];
			if (result.status === "fulfilled") components[name] = result.value;
			else failures[name] = `${name} failed to load: ${result.reason?.message ?? result.reason}`;
		});
		return { components, failures };
	}

	// Who made each of `ids`, from the version records only (nothing is imported): { id: Account }.
	// A version the server does not know is left out; it cannot load either.
	const authors = new Map();
	async function makers(ids) {
		const known = {};
		await Promise.all(
			ids.map(async (id) => {
				if (!authors.has(id)) {
					const record = await fetchJson(`/api/versions/${id}`).catch(() => null);
					if (!record) return;
					authors.set(id, record.author);
					mains.set(id, record.main);
				}
				known[id] = authors.get(id);
			})
		);
		return known;
	}

	return { latest, load, makers, mainOf: (id) => mains.get(id) };
}
