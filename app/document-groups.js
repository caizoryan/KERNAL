// Entries are already sorted. Preserve that order among roots and siblings; attach only to a visible parent.
export function groupDocuments(entries) {
	const groups = entries.map((entry) => ({ entry, children: [] }));
	const byId = new Map(groups.filter(({ entry }) => entry.id).map((group) => [group.entry.id, group]));
	const parentOf = ({ entry }) => byId.get(entry.branchedFrom?.document);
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
