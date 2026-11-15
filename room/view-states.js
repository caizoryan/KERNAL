// View state (ADR 0002): how each viewer is looking at a Document (pan, zoom, selection, open panels).
// Kept per Document and viewer, apart from the Document service: never in the Document, never logged,
// never undoable. Held in memory, so it survives a browser reload but not a server restart.

import { renameInView } from "../core/view-state.js";

export function createViewStates() {
	const documents = new Map(); // Document name → Map of viewer → view state

	const viewers = (name) => {
		if (!documents.has(name)) documents.set(name, new Map());
		return documents.get(name);
	};

	return {
		get: (name, viewer) => structuredClone(documents.get(name)?.get(viewer) ?? null),
		set: (name, viewer, view) => void viewers(name).set(viewer, structuredClone(view)),
		// A node was renamed: every viewer's view of that Document follows it.
		rename(name, from, to) {
			for (const [viewer, view] of documents.get(name) ?? []) documents.get(name).set(viewer, renameInView(view, from, to));
		},
		all: (name) => Object.fromEntries(structuredClone([...(documents.get(name) ?? [])])),
	};
}
