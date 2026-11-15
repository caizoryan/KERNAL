// The agent tools in the Worker: the shared tools (agent/tools.js) over Document Durable Objects,
// addressed by Document id. Nothing here holds state; every call goes to the Document's object.

import { createAgentTools as createTools } from "../agent/tools.js";
import { libraryFor } from "./library-object.js";
import catalog from "./generated/component-catalog.json";

export function createAgentTools(env) {
	const stub = (id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(String(id)));
	const documents = {
		read: (id) => stub(id).read(),
		log: (id) => stub(id).log(),
		apply: (id, transaction) => stub(id).apply(transaction),
		undo: (id, author) => stub(id).undo(author),
		// Every Document the index knows, by id with its label and dates (worker/document-index.js).
		list: () => env.INDEX.get(env.INDEX.idFromName("documents")).list(),
	};
	const views = {
		get: (id, viewer) => stub(id).view(viewer),
		all: (id) => stub(id).views(),
	};
	const results = {
		// Viewers are known per Document object: name the Document.
		async viewers({ document } = {}) {
			if (document === undefined) throw new Error("a document id is required");
			return (await stub(document).viewers()).map((viewer) => ({ ...viewer, document }));
		},
		getOutputs: (id, params) => stub(id).getOutputs(params),
		screenshot: (id, params) => stub(id).screenshot(params),
		async reloadComponents(id) {
			const { viewers } = await stub(id).reloadComponents();
			return { viewers: viewers.map((viewer) => ({ ...viewer, document: id })) };
		},
	};
	// Components are those the build listed (scripts/component-manifest.js): the Worker cannot import
	// browser modules.
	// The Library is the local Account's until accounts land (ticket 07 passes the signed-in one).
	return createTools({ documents, views, results, listComponents: async () => catalog, library: libraryFor(env) });
}
