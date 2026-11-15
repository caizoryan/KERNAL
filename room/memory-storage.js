// In-memory storage for one Document's room: for tests, and for any host that keeps nothing on disk.
// Storage is what a room is handed: load() → { snapshot: { logPosition, document }, log },
// appendLog(entry), saveSnapshot(snapshot). Everything crosses it as JSON, as it would on disk.

export const EMPTY_DOCUMENT = { nodes: {}, edges: {}, variables: {}, functions: {} };

// `document`: the Document as first stored. `missing`: there is no such Document (load rejects).
export function createMemoryStorage({ document = EMPTY_DOCUMENT, missing = false } = {}) {
	let snapshot = JSON.stringify({ logPosition: 0, document });
	const log = [];
	return {
		async load() {
			if (missing) throw new Error("no Document");
			return { snapshot: JSON.parse(snapshot), log: log.map((line) => JSON.parse(line)) };
		},
		async appendLog(entry) {
			log.push(JSON.stringify(entry));
		},
		async saveSnapshot(next) {
			snapshot = JSON.stringify(next);
		},
	};
}
