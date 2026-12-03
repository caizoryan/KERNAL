// Loads the component modules a Document holds (ADRs 0018, 0023): each pinned version is imported from
// /versions/<id>/<name>.js, a URL that never changes, so the browser keeps it for good. A version made by an Account
// this Account does not trust is not run until the person agrees (ask, then POST /api/trust); declined, its nodes
// show as not run and the rest of the Document works. Nothing here touches the page: everything outside is passed in.

export const moduleUrl = (version, name) => `/versions/${version}/${name.split("/")[1]}.js`;

// list(position?) -> [{ name, version, owner, trusted }] as GET /api/documents/:id/components gives it.
// ask(makers: [{ account, components }]) -> Promise<boolean>. trust(account) -> Promise.
export function createComponentLoader({ list, ask, trust, importModule = (url) => import(url) }) {
	const modules = new Map(); // version id -> module (a version never changes)
	const asking = new Map(); // the makers being asked about now -> the pending answer, so two loads never stack two dialogs
	const declined = new Set(); // Accounts the person said no to this session: not asked again until a reload

	// `held` is the Document's { "owner/name": version }. Resolves { components: { name: module }, failures: { name: message } }.
	return async function load(held, position) {
		const known = new Map((await list(position)).map((entry) => [entry.name, entry]));
		const untrusted = [...known.values()].filter((entry) => held[entry.name] === entry.version && !entry.trusted && !declined.has(entry.owner));
		const makers = [...new Set(untrusted.map((entry) => entry.owner))].map((account) => ({ account, components: untrusted.filter((entry) => entry.owner === account).map((entry) => entry.name) }));
		if (makers.length) {
			const key = makers.map((maker) => maker.account).sort().join();
			if (!asking.has(key)) asking.set(key, ask(makers).finally(() => asking.delete(key)));
			if (await asking.get(key)) {
				for (const { account } of makers) await trust(account);
				for (const entry of untrusted) entry.trusted = true;
			} else for (const { account } of makers) declined.add(account);
		}
		const components = {};
		const failures = {};
		await Promise.all(Object.entries(held).map(async ([name, version]) => {
			const entry = known.get(name);
			if (!entry || entry.version !== version) failures[name] = `${name} is not known to the server yet`;
			else if (!entry.trusted) failures[name] = `${name} was not run: you have not trusted ${entry.owner}`;
			else {
				try {
					if (!modules.has(version)) modules.set(version, await importModule(moduleUrl(version, name)));
					components[name] = modules.get(version);
				} catch (error) {
					failures[name] = `${name} failed to load: ${error.message}`;
				}
			}
		}));
		return { components, failures };
	};
}
