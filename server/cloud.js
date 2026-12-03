// The Local server uses one trusted cloud origin and its Account's API key. Never follow a redirect
// with those credentials. An HTTP origin is only useful for testing two Workers on one machine.

import { HttpError } from "./http.js";

export const configured = (env) => env.MODE === "local" && Boolean(env.CLOUD_URL && env.CLOUD_KEY);

export async function cloudFetch(env, path, options = {}) {
	if (!configured(env)) throw new HttpError(503, "set CLOUD_URL and CLOUD_KEY to connect this Local server");
	let origin;
	try { origin = new URL(env.CLOUD_URL); }
	catch { throw new HttpError(503, "CLOUD_URL must be a valid origin"); }
	const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
	if ((origin.protocol !== "https:" && !(origin.protocol === "http:" && loopback)) || origin.username || origin.password) throw new HttpError(503, "CLOUD_URL must be an HTTPS origin");
	const dest = new URL(path, origin.origin);
	if (dest.origin !== origin.origin) throw new HttpError(503, "cloud sync paths must stay on the configured origin");
	const headers = new Headers(options.headers);
	headers.set("authorization", `Bearer ${env.CLOUD_KEY}`);
	try {
		return await fetch(dest, { ...options, headers, redirect: "manual", signal: options.signal ?? AbortSignal.timeout(15_000) });
	} catch {
		throw new HttpError(502, "the cloud could not be reached");
	}
}

export async function cloudJson(env, path) {
	const response = await cloudFetch(env, path);
	if (!response.ok) throw new HttpError(response.status, response.status === 401 ? "the cloud refused this API key" : "the cloud could not read sync metadata");
	return response.json();
}

export const syncPath = (id) => `/api/sync/documents/${encodeURIComponent(id)}`;
