export const validExpectedHeads = (heads) => heads === undefined || (Array.isArray(heads) && heads.every((head) => typeof head === "string"));

export class HistoryPositionChanged extends Error {
	constructor() {
		super("The Document at this Log position changed. Refresh the position and review it before trying again.");
	}
}

export function checkHistoryHeads(heads, expectedHeads) {
	if (expectedHeads === undefined) return;
	const expected = new Set(expectedHeads);
	if (expected.size !== heads.length || heads.some((head) => !expected.has(head))) throw new HistoryPositionChanged();
}
