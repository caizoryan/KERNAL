// How the Board names whoever made a Log entry. With accounts (the cloud) an author is a username and
// is shown as it is. Without them browser tabs author as "tab-…" (you, or another tab) and any other
// author is an agent.

export function authorLabel(author, { viewer, username } = {}) {
	if (String(author).startsWith("tab-")) {
		const mine = author === viewer;
		return { label: mine ? "you" : "other tab", agent: false, mine };
	}
	if (username) return { label: author, agent: false, mine: author === username };
	return { label: author, agent: true, mine: false };
}
