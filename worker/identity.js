// Who is asking. One config value, MODE, selects how:
//   local (the default): no authentication; the Worker acts as one configured Account
//                        (LOCAL_USERNAME, default "me"; its id is "local"). A Local server that syncs with the cloud
//                        (worker/cloud-link.js) is the cloud's username instead, once its sync has learned it: components
//                        are owner/name, and the Library refuses writes under another owner (ADR 0022).
//   cloud:               Better Auth's session cookie (worker/auth.js); the caller may be signed out
//                        (user and account null) or signed in without a username yet (account null).
//                        A request with `Authorization: Bearer lpk_...` (worker/api-keys.js) is that key's Account
//                        instead, marked `apiKey: true` on the account (Access then refuses it every managing
//                        action); an unknown or revoked key is `{ badKey: true }`, never a fall-back to a cookie.

import { sessionOf } from "./auth.js";
import { keyOf, accountForKey } from "./api-keys.js";
import { cloudConfigured } from "./cloud-link.js";
import { syncOf } from "./account-sync.js";

export const isCloud = (env) => env.MODE === "cloud";

export const localAccount = (env, username = env.LOCAL_USERNAME ?? "me") => ({ id: "local", username });

let cloudUsername = null; // the cloud's name for this Account, kept for the life of the isolate once known
async function localUsername(env) {
	if (!cloudConfigured(env)) return env.LOCAL_USERNAME ?? "me";
	cloudUsername ??= (await syncOf(env)?.status())?.username ?? null;
	return cloudUsername ?? env.LOCAL_USERNAME ?? "me";
}

// { user, account }: `user` is Better Auth's (cloud, signed in), `account` is { id, username }.
export async function identify(request, env) {
	if (!isCloud(env)) return { user: null, account: localAccount(env, await localUsername(env)) };
	const key = keyOf(request);
	if (key) {
		const account = await accountForKey(env, key);
		return account ? { user: null, account: { ...account, apiKey: true } } : { user: null, account: null, badKey: true };
	}
	return sessionOf(env, request);
}
