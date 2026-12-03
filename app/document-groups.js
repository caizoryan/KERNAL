// Groups Documents with their Branches under visible parents while preserving sort order and breaking cycles.
// Ported from v1 app/document-groups.js; also parses D1's serialized `branched_from` string.

export function parentDocumentId(entry) {
	if (entry?.branchedFrom?.document) return entry.branchedFrom.document;
	if (typeof entry?.branched_from === "string" && entry.branched_from) {
		try {
			return JSON.parse(entry.branched_from)?.branchedFrom?.document ?? null;
		} catch {
			return null;
		}
	}
	return entry?.branched_from?.branchedFrom?.document ?? null;
}

export function groupDocuments(entries = []) {
	const groups = entries.map((entry) => ({ entry, children: [] }));
	const byId = new Map(groups.filter(({ entry }) => entry.id).map((group) => [group.entry.id, group]));
	const parentOf = ({ entry }) => byId.get(parentDocumentId(entry));
	const roots = [];
	for (const group of groups) {
		const parent = parentOf(group);
		const seen = new Set([group]);
		let ancestor = parent;
		while (ancestor && !seen.has(ancestor)) {
			seen.add(ancestor);
			ancestor = parentOf(ancestor);
		}
		if (parent && !ancestor) parent.children.push(group);
		else roots.push(group);
	}
	return roots;
}
