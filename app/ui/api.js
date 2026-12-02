// The one fetch wrapper for the app's JSON API: a failed call throws an Error carrying the server's message.

export async function api(path, { method, body } = {}) {
	const response = await fetch(path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw Object.assign(new Error(data.error ?? `${response.status} ${response.statusText}`), { status: response.status });
	return data;
}

// Everything a page needs to start in one call: { account, mode, trusted, core, documents } or, given a Document id,
// { ..., document: { id, name, role } | null } instead of the list.
export const bootstrap = (documentId) => api(documentId ? `/api/bootstrap?document=${encodeURIComponent(documentId)}` : "/api/bootstrap");
