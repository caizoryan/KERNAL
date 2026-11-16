// Live cursors, DOM-free: where other people's pointers are on the Board, in Board coordinates so
// they land on the same spot of the Document whatever each person's pan and zoom. Cursors are
// ephemeral: never stored, never part of the Document or anyone's view state.

export const CURSOR_INTERVAL = 125; // ms between cursor messages: 8 a second at most

// Sends the pointer's latest Board position at the end of each interval (trailing), nothing while
// it is still. `leave()` sends `at: null` at once and drops any position still waiting.
export function createCursorSender({ send, interval = CURSOR_INTERVAL, schedule = setTimeout, cancel = clearTimeout }) {
	let latest = null;
	let timer = null;
	return {
		move(at) {
			latest = at;
			if (timer !== null) return;
			timer = schedule(() => {
				timer = null;
				send({ type: "cursor", at: latest });
			}, interval);
		},
		leave() {
			if (timer !== null) cancel(timer);
			timer = null;
			latest = null;
			send({ type: "cursor", at: null });
		},
	};
}

// The cursors held, as viewer → { username, at }, after one `cursor` message from the room.
export function applyCursor(cursors, { viewer, username, at }) {
	const next = { ...cursors };
	if (at) next[viewer] = { username: username ?? null, at: { x: at.x, y: at.y } };
	else delete next[viewer];
	return next;
}

// What to draw: everyone's cursor but this Viewer's and this Account's, named ("guest" without a username).
export function otherCursors(cursors, { viewer, username }) {
	return Object.entries(cursors)
		.filter(([id, cursor]) => id !== viewer && !(username && cursor.username === username))
		.map(([id, cursor]) => ({ viewer: id, name: cursor.username ?? "guest", at: cursor.at }));
}
