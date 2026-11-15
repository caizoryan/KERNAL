// Accounts, with nothing from the platform: the rules for a username and how a Better Auth session
// becomes an Account. An Account is { id, username }; the id is Better Auth's user id and never
// changes, the username is chosen once at sign-up and is permanent (worker/auth.js enforces that).

const USERNAME = /^[a-z0-9-]{1,39}$/;
const RESERVED = new Set(["core"]);

// { ok: true, username } or { ok: false, message }.
export function checkUsername(value) {
	if (typeof value !== "string" || !USERNAME.test(value)) return { ok: false, message: "a username is 1 to 39 lowercase letters, digits and hyphens" };
	if (RESERVED.has(value)) return { ok: false, message: `${value} is reserved` };
	return { ok: true, username: value };
}

// What Better Auth's session says → the Account, or null while there is no session or the person has
// not yet chosen a username (they are signed in, but not yet anyone).
export function accountFromSession(session) {
	const user = session?.user;
	if (!user?.username) return null;
	return { id: user.id, username: user.username };
}
