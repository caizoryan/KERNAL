// Better Auth in the Worker, over D1 (binding DB). Cloud mode only. People sign in with an emailed
// link, GitHub or Google (no passwords); a session is a cookie. The user's `username` is not
// something Better Auth lets a client write (input: false): the Worker sets it once, at sign-up,
// through chooseUsername().
//
// Configuration (secrets and vars; see the ticket 07 comments):
//   BETTER_AUTH_SECRET                     signs cookies and tokens (secret, required)
//   BASE_URL                               the public origin, for OAuth callbacks (var; defaults to the request's)
//   GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET    enable "Sign in with GitHub" (secrets)
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET    enable "Sign in with Google" (secrets)
//   RESEND_API_KEY (secret), EMAIL_FROM (var)   send the emailed link (worker/email.js)

import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { accountFromSession, checkUsername } from "./accounts.js";
import { sendSignInLink } from "./email.js";
import { createShortMemory } from "./short-memory.js";

// The options, apart from the database and the request-dependent base URL (also read by
// scripts/auth-schema.mjs, which only needs the shape).
export function authOptions(env) {
	const provider = (id, secret) => (env[id] && env[secret] ? { clientId: env[id], clientSecret: env[secret] } : undefined);
	const socialProviders = Object.fromEntries(
		[["github", provider("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET")], ["google", provider("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")]].filter(([, options]) => options),
	);
	return {
		secret: env.BETTER_AUTH_SECRET,
		user: { additionalFields: { username: { type: "string", required: false, input: false, unique: true } } },
		socialProviders,
		// Better Auth puts the session in a signed cookie as well, trusted for 5 minutes, so a request
		// that carries one (sign-in sets it) skips the D1 read. Signing out elsewhere is seen within that time.
		session: { cookieCache: { enabled: true, maxAge: 5 * 60 } },
		plugins: [magicLink({ sendMagicLink: ({ email, url }) => sendSignInLink(env, { email, url }) })],
	};
}

// Built once per isolate for each D1 binding and base URL (building it is not free, and the request
// only matters for the base URL, which is the public origin in cloud mode).
const built = new WeakMap(); // env.DB → Map(baseURL → auth)

export function createAuth(env, request) {
	const baseURL = env.BASE_URL ?? new URL(request.url).origin;
	const make = () => {
		const auth = betterAuth({ ...authOptions(env), database: env.DB, baseURL });
		const handle = auth.handler;
		// Anything that changes a session (sign-out, sign-in) forgets what this isolate remembered of sessions.
		auth.handler = async (request) => {
			if (request.method !== "GET") sessions.clear();
			return handle(request);
		};
		return auth;
	};
	if (!env.DB || typeof env.DB !== "object") return make();
	if (!built.has(env.DB)) built.set(env.DB, new Map());
	const forBase = built.get(env.DB);
	if (!forBase.has(baseURL)) forBase.set(baseURL, make());
	return forBase.get(baseURL);
}

// What sign-in methods this Worker offers: the page shows only these.
export const signInMethods = (env) => ({
	email: true,
	github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
	google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
	devEmail: env.DEV_EMAIL === "1",
});

// The caller's session: { user, account } where user is Better Auth's (null when signed out) and
// account is { id, username } once a username is chosen (null until then).
//
// A signed-in person who has chosen a username is remembered by this isolate for SESSION_MEMORY ms,
// by their cookie, so a burst of requests (a Board's, an agent's) reads D1 once. Signing out through
// this Worker forgets it at once; on another isolate, or if the session is revoked some other way,
// it is seen within that time. A person with no username yet is never remembered, so choosing one
// takes effect on the next request.
const SESSION_MEMORY = 30_000;
const sessions = createShortMemory({ ttl: SESSION_MEMORY }); // cookie header → { user, account }

export async function sessionOf(env, request) {
	const cookie = request.headers.get("cookie");
	const seen = cookie ? sessions.get(cookie) : undefined;
	if (seen) return seen;
	const auth = createAuth(env, request);
	let session = await auth.api.getSession({ headers: request.headers });
	// The cookie's copy of the session may predate the username: ask the database before saying there is none.
	if (session?.user && !session.user.username) session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
	const value = { user: session?.user ?? null, account: accountFromSession(session) };
	if (cookie && value.account) sessions.set(cookie, value);
	return value;
}

// Sets the username of a signed-in user who has none. { status, message? }: 200 chosen, 400 invalid,
// 409 taken or already chosen. Permanent: the UPDATE only touches a user without one.
export async function chooseUsername(env, user, wanted) {
	const checked = checkUsername(wanted);
	if (!checked.ok) return { status: 400, message: checked.message };
	try {
		const result = await env.DB.prepare("UPDATE user SET username = ? WHERE id = ? AND username IS NULL").bind(checked.username, user.id).run();
		if (result.meta.changes === 0) return { status: 409, message: "you already have a username, and it cannot change" };
	} catch (error) {
		if (/UNIQUE/i.test(String(error?.message ?? error))) return { status: 409, message: `${checked.username} is taken` };
		throw error;
	}
	return { status: 200 };
}
