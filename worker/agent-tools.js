// The agent tools in the Worker: the shared tools (agent/tools.js) over Document Durable Objects,
// addressed by Document id. Nothing here holds state; every call goes to the Document's object.
// In the cloud `account` is the caller, and a tool reaches only Documents that Account may access.

import { createAgentTools as createTools } from "../agent/tools.js";
import { libraryFor } from "./library-object.js";
import { documentStore } from "./document-store.js";
import { accessTo } from "./sharing.js";
import { createDocument as newDocument } from "./documents-page.js";
import catalog from "./generated/component-catalog.json";

export function createAgentTools(env, account) {
	const store = documentStore(env);
	// A Document the Account may view (shared ones too); `needs: "edit"` for a call that changes it.
	const mine = async (id, needs = "view") => {
		if (env.MODE === "cloud") {
			const reach = await accessTo(env, String(id), { ...account, apiKey: true }); // an agent (MCP is key-only) never gains access by a link
			if (!reach) throw new Error(`no such Document: ${id}`);
			if (!reach.can[needs]) throw new Error(`you have view access to ${id}, not edit`);
		}
		return env.DOCUMENT.get(env.DOCUMENT.idFromName(String(id)));
	};
	const documents = {
		read: async (id, position) => (await mine(id)).read(position),
		log: async (id) => (await mine(id)).log(),
		apply: async (id, transaction) => (await mine(id, "edit")).apply(env.MODE === "cloud" ? { ...transaction, author: account.username } : transaction),
		undo: async (id, author) => (await mine(id, "edit")).undo(env.MODE === "cloud" ? account.username : author),
		// Every Document the index knows (the caller's, in the cloud), by id with its label and dates.
		list: () => store.list(account?.id),
	};
	const views = {
		get: async (id, viewer) => (await mine(id)).view(viewer),
		all: async (id) => (await mine(id)).views(),
	};
	// In the cloud only tabs signed in as the caller's Account answer (never another person's screen).
	const own = env.MODE === "cloud" ? account.id : undefined;
	const results = {
		// Viewers are known per Document object: name the Document.
		async viewers({ document } = {}) {
			if (document === undefined) throw new Error("a document id is required");
			return ((await (await mine(document)).viewers(own))).map((viewer) => ({ ...viewer, document }));
		},
		getOutputs: async (id, params) => (await mine(id)).getOutputs(params, own),
		screenshot: async (id, params) => (await mine(id)).screenshot(params, own),
		exportFrame: async (id, params) => (await mine(id)).exportFrame(params, own),
		async reloadComponents(id) {
			const { viewers } = await (await mine(id, "edit")).reloadComponents();
			return { viewers: viewers.map((viewer) => ({ ...viewer, document: id })) };
		},
	};
	// Components are those the build listed (scripts/component-manifest.js): the Worker cannot import
	// browser modules.
	// The caller's own Library (in local mode, the one configured Account's).
	// Making a Document is allowed with a key (the caller owns it).
	const createDocument = async (name) => ({ id: await newDocument(env, account, typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : "Untitled") });
	// Named as a Board places them: by owner ("core/rect"), so an agent copying a name gets a node that runs.
	const ownedCatalog = {
		components: catalog.components.map((component) => ({ ...component, id: `core/${component.id}` })),
		failures: Object.fromEntries(Object.entries(catalog.failures ?? {}).map(([name, failure]) => [`core/${name}`, failure])),
	};
	return createTools({ createDocument, documents, views, results, listComponents: async () => ownedCatalog, library: libraryFor(env, account) });
}
