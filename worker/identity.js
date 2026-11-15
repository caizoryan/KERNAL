// Who is asking. One config value, MODE, selects how:
//   local (the default): no authentication; the Worker acts as one configured Account
//                        (LOCAL_USERNAME, default "me"; its id is "local").
//   cloud:               Better Auth's session cookie (worker/auth.js); the caller may be signed out
//                        (user and account null) or signed in without a username yet (account null).

import { sessionOf } from "./auth.js";

export const isCloud = (env) => env.MODE === "cloud";

export const localAccount = (env) => ({ id: "local", username: env.LOCAL_USERNAME ?? "me" });

// { user, account }: `user` is Better Auth's (cloud, signed in), `account` is { id, username }.
export async function identify(request, env) {
	if (!isCloud(env)) return { user: null, account: localAccount(env) };
	return sessionOf(env, request);
}
