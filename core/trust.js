// Trust (ADR 0023): which Accounts' component versions the person has agreed to run. Trust follows
// who made each version, never the `owner/` in a component's name (anyone can make a version of
// `alice/ribbon`). Core and the person's own versions always pass. Platform-free; the page and the
// servers pass in what they know.

export const CORE = "core";

// The Accounts that made versions the Document holds and the person has not trusted, each with the
// components of theirs it holds, in order of first appearance: [{ account, components }].
//   held     the Document's `components` section { "owner/name": versionId } (undefined: nothing to ask)
//   authors  { versionId: Account that made it }; a version whose maker is unknown is left out
//   me       the person's username, or null when signed out
//   trusted  Accounts the person trusts
export function whoNeedsAsking({ held, authors, me, trusted }) {
	const asked = new Map();
	for (const [component, version] of Object.entries(held ?? {})) {
		const maker = authors[version];
		if (maker === undefined || maker === CORE || maker === me || trusted.includes(maker)) continue;
		if (!asked.has(maker)) asked.set(maker, []);
		asked.get(maker).push(component);
	}
	return [...asked].map(([account, components]) => ({ account, components }));
}

// The gate a tab runs before loading a Document's components. `trusted` is the person's Trust as
// read when the tab opened; `canChange` is true when they are signed in to the cloud (an answer is
// then saved with `remember(account)`), otherwise an answer lasts for the tab. `ask(makers)` puts
// whoNeedsAsking's answer to the person: resolves true to run their code.
//
// decide({ held, authors }) resolves { run, declined }: `run` is the held components that may be
// loaded, `declined` maps each withheld component to { account, version }.
export function createTrustGate({ me, canChange, trusted, ask, remember }) {
	const agreed = new Set(trusted);
	const refused = new Set();

	async function decide({ held, authors }) {
		const pending = whoNeedsAsking({ held, authors, me, trusted: [...agreed, ...refused] });
		if (pending.length > 0) {
			if (await ask(pending)) {
				for (const { account } of pending) {
					agreed.add(account);
					if (canChange) await remember(account);
				}
			} else for (const { account } of pending) refused.add(account);
		}
		const run = {};
		const declined = {};
		for (const [component, version] of Object.entries(held ?? {})) {
			const account = authors[version];
			if (refused.has(account)) declined[component] = { account, version };
			else run[component] = version;
		}
		return { run, declined };
	}

	return { decide };
}

// The failures evaluation is given for declined components: each shows as not run, with whose code it is.
export const notRunFailures = (declined) =>
	Object.fromEntries(Object.entries(declined).map(([component, { account }]) => [component, `not run: ${component} was made by ${account}, whom you have not trusted`]));
