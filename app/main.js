// The browser client: connects to the Document named in the URL (/d/<name>), evaluates it
// and shows it on a Board.

import h from "solid-js/h";
import { render } from "solid-js/web";
import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { createEvaluator } from "/core/evaluate.js";
import { loadComponents, withIcon } from "./components.js";
import { createVersionedComponents } from "./versioned-components.js";
import { readHeldRestoreSchema } from "./history-restore.js";
import { withHeldComponents } from "/core/component-versions.js";
import { createTrustGate, notRunFailures } from "/core/trust.js";
import { askToTrust } from "./trust-prompt.js";
import { connect } from "./channel.js";
import { Board } from "./board.js";
import { DEFAULT_ARRANGEMENT } from "/core/radial-menu.js";
import { Activity } from "./activity.js";
import { HistorySlider } from "./history-slider.js";
import { Presence } from "./presence.js";
import { stillHere } from "/core/follow.js";
import { UpdateOffers } from "./update-offers.js";
import { clock } from "./clock.js";
import { Transport } from "./transport.js";
import { inspectBrowser } from "./agent.js";
import { linkBanner } from "./link-banner.js";
import { createLoading } from "./loading.js";

// Shown until the Board is ready; a startup step that fails says so here instead of a blank page.
const loading = createLoading();

const name = decodeURIComponent(location.pathname.split("/")[2]);
// One viewer per tab: the id lives in sessionStorage, so a reload keeps it (and its view state).
const viewer =
	new URLSearchParams(location.search).get("headless") ?? sessionStorage.getItem("viewer") ?? `tab-${crypto.randomUUID().slice(0, 8)}`;
sessionStorage.setItem("viewer", viewer);

// Under the Worker, components are versions: `owner/name` keyed, each Document running the version it
// holds (ADR 0018). Without versions (404): components keep their bare names.
const versionLoader = createVersionedComponents({
	fetchJson: async (url) => {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${url}: ${response.status}`);
		return response.json();
	},
	importModule: (url) => import(url),
	decorate: (module, url) => withIcon(module, new URL(url, location.origin)),
});
// Asked for at once, alongside the versions below, rather than one after another.
const accountAnswer = fetch("/api/account")
	.then((response) => (response.ok ? response.json() : null))
	.catch(() => null);
const trustAnswer = fetch("/api/trust")
	.then((response) => (response.ok ? response.json() : { trusted: [], canChange: false }))
	.catch(() => ({ trusted: [], canChange: false }));
// The person's Radial menu arrangement: the default until it arrives, and if it never does.
const [arrangement, setArrangement] = createSignal(DEFAULT_ARRANGEMENT);
fetch("/api/radial-menu")
	.then((response) => (response.ok ? response.json() : null))
	.then((answer) => answer?.arrangement && setArrangement(answer.arrangement))
	.catch(() => {});
// The Document is asked for now too, not once the versions, the Account and Trust have answered: on the
// cloud each is a round trip, and a freshly started Worker takes a while over the versions. The socket
// reads the username as entries arrive, so it need not wait for the Account.
let username = null;
const channel = connect(name, viewer, () => username);
// { "core/add": id }, or null where there are no versions (404). Any other failure is
// a real one: it shows, rather than passing for that.
const offered = await loading.run("finding component versions", () =>
	versionLoader.latest().catch((error) => (/: 404$/.test(error.message) ? null : Promise.reject(error))),
);
const versioned = offered !== null;
// Versioned, nothing is imported yet: the Board loads what the Document uses once it arrives (a
// handful), shows, then fills in the rest of Core for the add menu in the background. The Node
// server loads every component at once, as before.
const { components, failures } = versioned ? { components: {}, failures: {} } : await loading.run("loading components", () => loadComponents());
loading.step("opening the Document");
// With accounts (the cloud) the server authors this tab's edits as its Account's username.
const account = await accountAnswer;
linkBanner(name);
username = account?.mode === "cloud" ? account.username : null;
// Trust (ADR 0023): before other people's component code is imported the person is asked. Signed-in
// answers are saved in the cloud; a signed-out visitor's (or the Local server's, where Trust cannot be
// changed) last for this tab. Core and the person's own versions never ask; with no versions there is nothing to ask.
const trust = versioned ? await trustAnswer : null;
const trustGate = versioned
	? createTrustGate({
			me: account?.username ?? null,
			canChange: trust.canChange,
			trusted: trust.trusted,
			ask: askToTrust,
			remember: (who) => fetch(`/api/trust/${encodeURIComponent(who)}`, { method: "PUT" }),
		})
	: null;
const { document, recent, connected, transact, preview, undo, redo, snapshot, view, setView } = channel;
// Restoring one node whose Schema only its (Trusted) code can declare: read it from the version the live Document holds.
const restoreSchema = versioned ? (component) => readHeldRestoreSchema(channel.liveDocument()?.components ?? {}, component, { trustGate, versionLoader }) : undefined;
addEventListener("resize", () => {
	if (view() !== undefined) setView({ ...view(), viewport: { width: innerWidth, height: innerHeight } });
});

addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey)) return;
	const key = event.key.toLowerCase();
	if (key === "s") {
		event.preventDefault();
		snapshot();
	} else if (key === "z" && !isTextField(event.target)) {
		// Text fields keep their own undo while focused; elsewhere ⌘Z / ⇧⌘Z go to the Log.
		event.preventDefault();
		event.shiftKey ? redo() : undo();
	}
});

// A node placed by owner/name makes the Document hold that component's newest version, in the same Transaction.
const place = versioned
	? (transactionName, operations, options) => transact(transactionName, withHeldComponents(document(), { operations }, offered).operations, options)
	: transact;

const isTextField = (element) => element.matches?.("input, textarea, [contenteditable]");

render(() => {
	const [results, setResults] = createSignal({});
	const evaluator = createEvaluator(components, { failures, onResults: setResults });
	const [generation, setGeneration] = createSignal(1);
	let reloading = null;
	// Versioned (Worker): `components` holds, for each owner/name, the version the Document holds,
	// else the newest on offer (so it can be added). Loaded by version URL, so nothing is re-imported
	// unless the Document swaps or updates a version. What the Document uses loads first; the rest of
	// what is on offer follows once the Board shows (fillOffered).
	const [versionsReady, setVersionsReady] = createSignal(!versioned);
	let loadedIds = {};
	// The versions the Document needs now: those it holds, and the newest on offer for a node whose
	// component it does not hold (yet).
	const [offersRevision, setOffersRevision] = createSignal(0);
	const needed = createMemo(() => {
		offersRevision();
		const shown = document();
		const held = { ...shown?.components };
		for (const node of Object.values(shown?.nodes ?? {})) if (!(node.component in held) && offered[node.component]) held[node.component] = offered[node.component];
		return held;
	}, {}, { equals: (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((name) => a[name] === b[name]) });
	const matchingVersions = () => {
		generation();
		return !versioned || Object.entries(needed()).every(([name, id]) => loadedIds[name] === id);
	};
	let syncing = Promise.resolve();
	const syncVersions = () =>
		// One failed sync must not stop every later one: the chain carries on from a rejection.
		(syncing = syncing.catch(() => {}).then(async () => {
			try {
				const wanted = needed();
				const changed = Object.fromEntries(Object.entries(wanted).filter(([name, id]) => loadedIds[name] !== id));
				if (Object.keys(changed).length > 0) {
					// Nothing is imported until the person has answered for every maker not yet trusted.
					const coreIds = new Set(Object.values(offered));
					const unknown = [...new Set(Object.values(changed))].filter((id) => !coreIds.has(id));
					const authors = { ...Object.fromEntries([...coreIds].map((id) => [id, "core"])), ...(await versionLoader.makers(unknown)) };
					const { run, declined } = await trustGate.decide({ held: changed, authors });
					const loaded = await versionLoader.load(run);
					preview(null);
					for (const name of Object.keys(changed)) {
						delete components[name];
						delete failures[name];
					}
					Object.assign(components, loaded.components);
					Object.assign(failures, loaded.failures, notRunFailures(declined));
					loadedIds = { ...loadedIds, ...changed };
					evaluator.reload(components, failures);
					setGeneration((value) => value + 1);
				}
				if (document()) setVersionsReady(true); // not before the Document is here: its held versions are what it runs
			} catch (error) {
				if (versionsReady()) console.error("loading component versions", error);
				else loading.fail("loading the Document's components", error);
			}
		}));
	// The rest of Core, for the add menu, once the Board shows. No node uses these, so they join
	// `components` in place without redrawing the Board (the command bar reads it when it opens). Core
	// is trusted, so nothing is asked. On the same chain as syncVersions, so the two never race.
	let filled = false;
	const fillOffered = () =>
		(syncing = syncing.catch(() => {}).then(async () => {
			const rest = Object.fromEntries(Object.entries(offered).filter(([name]) => !(name in loadedIds)));
			if (!Object.keys(rest).length) return;
			const loaded = await versionLoader.load(rest);
			for (const name of Object.keys(rest)) if (name in loadedIds) delete rest[name]; // a sync got there first
			for (const name of Object.keys(rest)) {
				if (name in loaded.components) components[name] = loaded.components[name];
				if (name in loaded.failures) failures[name] = loaded.failures[name];
			}
			loadedIds = { ...rest, ...loadedIds };
		}).catch((error) => console.error("loading the rest of the components", error)));
	const reload = () =>
		(reloading ??= (async () => {
			if (versioned) {
				Object.assign(offered, await versionLoader.latest());
				setOffersRevision((n) => n + 1);
				await syncVersions();
				await fillOffered();
				return { components: Object.keys(components), failures: { ...failures } };
			}
			const loaded = await loadComponents(`${Date.now()}-${crypto.randomUUID()}`);
			preview(null);
			for (const key of Object.keys(components)) delete components[key];
			Object.assign(components, loaded.components);
			evaluator.reload(components, loaded.failures);
			setGeneration((value) => value + 1);
			await Promise.resolve();
			return { components: Object.keys(components), failures: loaded.failures };
		})().finally(() => {
			reloading = null;
		}));
	const inspect = inspectBrowser({ channel, components, results, reload });
	channel.onRequest((message) => {
		if (channel.lookingBack()) throw new Error("the Board is viewing History; go live to inspect the current Document");
		return inspect(message);
	});
	// Only the managed headless client exposes the view setter used for restoring a viewer's view.
	if (new URLSearchParams(location.search).has("headless")) window.__publisherSetView = setView;
	if (versioned) createEffect(() => (needed(), syncVersions()));
	createEffect(() => document() && versionsReady() && matchingVersions() && evaluator.update(document()));
	createEffect(() => evaluator.setTime(clock.time()));
	const [following, setFollowing] = createSignal(null); // the username whose camera this tab follows
	createEffect(() => {
		const who = following();
		if (who && !stillHere(who, channel.people())) setFollowing(null);
	});
	createEffect(() => channel.follow(following()));
	const hasView = () => Boolean(document() && view() !== undefined);
	const ready = () => hasView() && versionsReady() && matchingVersions();
	createEffect(() => {
		window.__publisherReady = Boolean(ready());
		if (!ready()) return;
		loading.done();
		if (!performance.getEntriesByName("board-ready").length) performance.mark("board-ready"); // for profiling first paint of the Board
		if (versioned && !filled) {
			filled = true;
			fillOffered(); // the add menu's components, once the Board shows rather than before
		}
	});
	// `h` returns thunks that build once. A thunk built inside an effect that runs again is disposed
	// with it, and the thunk then hands back the same dead element. Solid inserts an array through one
	// effect that builds and tracks every item in it, so nothing here goes into an array unbuilt:
	// - Both Shows are built now, under the render root.
	// - Their children take a parameter, so Show builds them untracked and owns them.
	// - The panels are children of one element, which gives each its own insert: a Board remount
	//   (scrubbing History, a new component version) or Presence appearing never rebuilds the others.
	const board = h(Show, { when: () => ready() && `${generation()}:${channel.lookingBack()}`, keyed: true }, (_key) => {
		let mounted = true;
		onCleanup(() => { mounted = false; });
		return Board({ document, components, results, transact: (...args) => mounted && place(...args), preview: (...args) => mounted && preview(...args), view, setView, undo, redo, allowEdit: channel.editAllowed, people: channel.people, username, cursors: channel.cursors, cursor: channel.cursor, viewer, followed: following, camera: channel.camera, stopFollowing: () => setFollowing(null), arrangement });
	})();
	const panels = h(Show, { when: hasView }, (_shown) =>
		h("div.panels",
			Presence({ people: channel.people, username, following, setFollowing }),
			versioned ? UpdateOffers({ documentId: name, allowEdit: channel.editAllowed }) : null,
			Activity({ recent, connected, refused: channel.refused, author: viewer, username, lookingBack: channel.lookingBack, history: HistorySlider({ channel, documentId: name, author: viewer, username, readSchema: restoreSchema }) }),
			Transport(),
		)(),
	)();
	return [board, panels];
}, globalThis.document.body);
