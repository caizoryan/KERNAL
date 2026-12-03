// Boots the page: one /api/bootstrap call, then the Document named by the URL (/d/<id> or ?doc=<id>) over its WebSocket,
// the components it holds, the evaluation loop, and the editor. Other paths show the management pages.
import { render } from "solid-js/web";
import h from "solid-js/h";
import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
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
import { AccountPage, DocsPage, DocumentsPage, SettingsPage, SignInPage, returnPath } from "./pages.js";
import { AccountChrome } from "./sharing.js";
import { FRAME, framePicture } from "./frame.js";
import { exportRaster } from "./renderers/canvas.js";

const report = (message) => toast({ title: message, type: "error" });
// Reports each distinct message once, however often the same failure comes back (a reload, another Transaction).
const reported = new Set();
const reportOnce = (message) => reported.has(message) || (reported.add(message), report(message));

const documentIdFromUrl = () => location.pathname.match(/^\/d\/([^/]+)/)?.[1] ?? new URLSearchParams(location.search).get("doc");

function DocumentPage({ id, core, account, mode, cloudSync, fork }) {
	if (fork) toast({ title: `Saved local edits as ${fork.name}` });
	const store = openDocument(id);
	store.channel.onError(report);
	const [components, setComponents] = createSignal({});
	const [failures, setFailures] = createSignal({}); // { "owner/name": why it did not load or run }
	const guestTrust = new Set();
	const loader = createComponentLoader({
		list: (position) => api(`/api/documents/${id}/components${position == null ? "" : `?position=${encodeURIComponent(position)}`}`).then((body) =>
			body.components.map((entry) => guestTrust.has(entry.owner) ? { ...entry, trusted: true } : entry)),
		ask: askToTrust,
		trust: (name) => account && !cloudSync ? api("/api/trust", { body: { account: name } }) : guestTrust.add(name),
	});
	let loading = 0;
	// Whenever the components the Document holds change, load them (asking before running other people's code).
	createEffect(on([() => store.document()?.components, () => store.view().historyPosition], async ([held, position]) => {
		if (!held) return;
		const mine = ++loading;
		try {
			const { components: loaded, failures: failed } = await loader(held, position);
			if (mine !== loading) return;
			for (const message of Object.values(failed)) reportOnce(message);
			setFailures(failed);
			setComponents(loaded);
		} catch (error) {
			reportOnce(error.message);
		}
	}));
	const evaluation = createEvaluation({ document: store.document, components, clock, onError: reportOnce });
	// Pause the Clock when no node declares `time` or the Document closes; the user controls Play/Pause.
	const timed = createMemo(() => (evaluation()?.compiled.timedNodes.length ?? 0) > 0);
	createEffect(() => { if (!timed()) clock.pause(); });
	onCleanup(() => clock.pause());
	store.channel.onRequest(createViewerHandler({ evaluation, document: store.document }));
	onCleanup(() => store.channel.close());
	const historyActive = () => store.view().historyPosition != null;
	const preview = async () => {
		const nodes = store.document()?.nodes ?? {};
		const chosen = store.view().selection.nodes.find((id) => nodes[id]?.component === FRAME);
		const frame = chosen ?? Object.keys(nodes).find((id) => nodes[id].component === FRAME);
		const picture = framePicture(evaluation(), frame);
		if (!picture || !picture.width || !picture.height) throw new Error("Add a Frame before setting the preview.");
		const { width, height, background, marks } = picture;
		const paper = { type: "rect", x: 0, y: 0, width, height, fill: background };
		const blob = await exportRaster([paper, ...marks], { width, height, dpi: 28800 / Math.max(width, height), type: "image/png" });
		if (!blob) throw new Error("Could not render the Document preview.");
		await api(`/api/documents/${id}/preview`, { method: "PUT", body: blob });
	};
	return el(Show, { when: () => !store.refused(), fallback: h("main.notice", "This Document is gone, or you no longer have access to it.") },
		() => Editor({ id, store, evaluation, components, failures, core, account, chrome: AccountChrome({ id, account, mode, cloudSync, store, preview, historyActive }) }));
}

const signIn = () => location.replace(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`);

async function pageFor() {
	const id = documentIdFromUrl();
	if (id) {
		const boot = await bootstrap(id);
		if (boot.document) return () => DocumentPage({ id, ...boot });
		if (!boot.account) { signIn(); return null; }
		return () => el("main.notice", "No such Document for you. ", h("a", { href: "/documents" }, "Back to Documents"));
	}
	const path = location.pathname.replace(/\/$/, "") || "/";
	if (path === "/docs") return DocsPage;
	const identity = await api("/api/account");
	if (path === "/sign-in") {
		if (identity.account) { location.replace(returnPath()); return null; }
		return () => SignInPage(identity);
	}
	if (!identity.account) { signIn(); return null; }
	if (path === "/settings") return SettingsPage;
	if (path === "/account") return () => AccountPage(identity);
	return () => DocumentsPage(identity);
}

async function start() {
	const page = await pageFor();
	if (page) render(() => [page(), h("ui-toast-region")], document.getElementById("root"));
}

start().catch((error) => {
	render(() => el("main.notice", `Could not start: ${error.message}`), document.getElementById("root"));
});
