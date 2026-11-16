// How a Local server reaches the cloud: the cloud's address and one of the Account's API keys (ADR 0022).
//
//   CLOUD_URL  the cloud's origin, e.g. https://publisher.example.com   (a var, in .cloud-link.env or --var)
//   CLOUD_KEY  an API key from the cloud's /account page, `lpk_...`     (a secret, in .cloud-link.env, which `npm start` loads)
//   PEER       what CLOUD_URL is called in tests (a service binding), and the older keyless link to another
//              Local Worker (worker/document-object.js); CLOUD_URL wins nothing over it, PEER is used if set.
//
// Every request to the cloud carries `Authorization: Bearer <key>`. Only a Local Worker (MODE local) syncs an Account.

export const cloudPeer = (env) => env.PEER ?? env.CLOUD_URL ?? null;
export const cloudConfigured = (env) => env.MODE !== "cloud" && Boolean(env.CLOUD_KEY && cloudPeer(env));

// A request to the cloud (`path` begins with "/"); the key is added when there is one.
export function cloudFetch(env, path, init = {}) {
	const peer = cloudPeer(env);
	const headers = new Headers(init.headers);
	if (env.CLOUD_KEY) headers.set("authorization", `Bearer ${env.CLOUD_KEY}`);
	const request = { ...init, headers };
	return typeof peer === "string" ? fetch(new URL(path, peer), request) : peer.fetch(new URL(path, "http://peer"), request);
}
