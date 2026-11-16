// Documents for tests of the agent tools: one room per name (made when first used) over memory storage, with the same
// calls the tools make of the Worker's Document objects (read, apply, undo, log, list, views).
import { createDocumentRoom } from "../../room/document-room.js";
import { createMemoryStorage } from "../../room/memory-storage.js";

export function createMemoryDocuments({ send = () => {} } = {}) {
	const rooms = new Map();
	const room = (name) => {
		if (!rooms.has(name)) rooms.set(name, createDocumentRoom({ storage: createMemoryStorage(), send }));
		return rooms.get(name);
	};
	return {
		room,
		views: {
			get: (name, viewer) => room(name).view(viewer),
			all: (name) => room(name).views(),
		},
		async create(name) {
			if (rooms.has(name)) throw new Error(`Document "${name}" already exists`);
			room(name);
		},
		apply: async (name, transaction) => room(name).apply(transaction),
		undo: async (name, author) => room(name).undo(author),
		redo: async (name, author) => room(name).redo(author),
		read: async (name) => room(name).read(),
		log: async (name) => room(name).log(),
		list: async () => [...rooms.keys()].sort(),
	};
}
