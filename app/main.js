// Boots the page: one /api/bootstrap call, then the Document named by the URL (/d/<id> or ?doc=<id>) over its WebSocket,
// the components it holds, the evaluation loop, and the editor. Without a Document it lists the Account's.
import { render } from "solid-js/web";
import h from "solid-js/h";
import { createEffect, createMemo, createSignal, on, onCleanup, Show, For } from "solid-js";
import { el } from "./ui/el.js";
import { toast } from "@ui-sdk/web/toast.js";
import { api, bootstrap } from "./ui/api.js";
import { clock } from "./clock.js";
import { openDocument } from "./document-store.js";
import { createComponentLoader } from "./components.js";
import { askToTrust } from "./trust-prompt.js";
import { createEvaluation } from "./evaluation.js";
import { createViewerHandler } from "./viewer-rpc.js";
import { Editor } from "./editor.js";

const report = (message) => toast({ title: message, type: "error" });
// Reports each distinct message once, however often the same failure comes back (a reload, another Transaction).
const reported = new Set();
const reportOnce = (message) => reported.has(message) || (reported.add(message), report(message));

const documentIdFromUrl = () => location.pathname.match(/^\/d\/([^/]+)/)?.[1] ?? new URLSearchParams(location.search).get("doc");

function DocumentList({ documents }) {
	return el("main.documents", h("h1", "Documents"), h("ul", h(For, { each: () => documents }, (doc) => el("li", h("a", { href: `/d/${doc.id}` }, doc.name)))));
}

function DocumentPage({ id, core }) {
	const store = openDocument(id);
	store.channel.onError(report);
	const [components, setComponents] = createSignal({});
	const [failures, setFailures] = createSignal({}); // { "owner/name": why it did not load or run }
	const loader = createComponentLoader({ list: () => api(`/api/documents/${id}/components`).then((body) => body.components), ask: askToTrust, trust: (account) => api("/api/trust", { body: { account } }) });
	let loading = 0;
	// Whenever the components the Document holds change, load them (asking before running other people's code).
	createEffect(on(() => store.document()?.components, async (held) => {
		if (!held) return;
		const mine = ++loading;
		try {
			const { components: loaded, failures: failed } = await loader(held);
			if (mine !== loading) return;
			for (const message of Object.values(failed)) reportOnce(message);
			setFailures(failed);
			setComponents(loaded);
		} catch (error) {
			reportOnce(error.message);
		}
	}));
	const evaluation = createEvaluation({ document: store.document, components, clock, onError: reportOnce });
	// The Clock runs only while some node declares `time`.
	const timed = createMemo(() => (evaluation()?.compiled.timedNodes.length ?? 0) > 0);
	createEffect(() => (timed() ? clock.play() : clock.pause()));
	store.channel.onRequest(createViewerHandler({ evaluation, document: store.document }));
	onCleanup(() => store.channel.close());
	return el(Show, { when: () => !store.refused(), fallback: h("main.notice", "This Document is gone, or you no longer have access to it.") }, () => Editor({ store, evaluation, components, failures, core }));
}

async function start() {
	const id = documentIdFromUrl();
	const boot = await bootstrap(id);
	const page = id ? (boot.document ? () => DocumentPage({ id, core: boot.core }) : () => el("main.notice", "No such Document for you.")) : () => DocumentList({ documents: boot.documents });
	render(() => [page(), h("ui-toast-region")], document.getElementById("root"));
}

start().catch((error) => {
	document.getElementById("root").textContent = `Could not start: ${error.message}`;
});
