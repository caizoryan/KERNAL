export function branchRow({ branched_from, ...row }) {
	return branched_from ? { ...row, ...JSON.parse(branched_from) } : row;
}

export function storedBranch({ branchedFrom, parentUnavailable } = {}) {
	return branchedFrom ? JSON.stringify({ branchedFrom }) : parentUnavailable ? JSON.stringify({ parentUnavailable: true }) : null;
}

export function validBranchParent(parent, child) {
	return parent && typeof parent.document === "string" && /^[0-9a-f]{32}$/.test(parent.document) && parent.document !== child &&
		Array.isArray(parent.heads) && parent.heads.length > 0 && parent.heads.every((head) => typeof head === "string" && /^[0-9a-f]{64}$/.test(head));
}

export function redactBranchParent(row, visibleIds) {
	if (!row.branchedFrom || visibleIds.has(row.branchedFrom.document)) return row;
	const { branchedFrom, ...visible } = row;
	return { ...visible, parentUnavailable: true };
}

export async function visibleBranchRows(store, rows, account, alsoVisible = []) {
	const ids = new Set(rows.map(({ id }) => id));
	for (const entry of alsoVisible) ids.add(entry.id);
	const others = [...new Set(rows.map(({ branchedFrom }) => branchedFrom?.document).filter((parent) => parent && !ids.has(parent)))];
	if (others.length) for (const id of await store.visibleIds(others, account)) ids.add(id);
	return rows.map((row) => redactBranchParent(row, ids));
}
