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
		plugins: [magicLink({ sendMagicLink: ({ email, url }) => sendSignInLink(env, { email, url }) })],
	};
}

export function createAuth(env, request) {
	return betterAuth({ ...authOptions(env), database: env.DB, baseURL: env.BASE_URL ?? new URL(request.url).origin });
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
export async function sessionOf(env, request) {
	const session = await createAuth(env, request).api.getSession({ headers: request.headers });
	return { user: session?.user ?? null, account: accountFromSession(session) };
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
