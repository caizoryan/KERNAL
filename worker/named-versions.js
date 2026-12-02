import { NamedVersionError, namedVersions, namedVersionTransaction } from "../room/named-versions.js";
import { accessToOrLocal } from "./sharing.js";
import { StaleHistoryPosition } from "../room/history-precondition.js";

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });

export async function namedVersionRoutes(request, env, account) {
	const id = new URL(request.url).pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/named-versions$/)?.[1];
	if (!id) return null;
	const { method } = request;
	const access = await accessToOrLocal(env, id, account);
	if (!access) return text("no such Document", 404);
	const stub = env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
	const endpoint = `http://document/named-versions?document=${id}`;
	if (method === "GET") return stub.fetch(endpoint);
	if (method !== "POST") return text("method not allowed", 405);
	if (!account || !access.can.edit) return text("view only", 403);
	const sent = await request.json().catch(() => null);
	const remove = sent !== null && Object.hasOwn(sent, "remove");
	const name = remove ? sent.remove : sent?.name;
	if (typeof name !== "string" || !name.trim() || name.trim().length > 200) return text("a Named version needs a name of 1 to 200 characters", 400);
	const position = sent.position;
	if (remove ? (Object.hasOwn(sent, "name") || Object.hasOwn(sent, "position")) : (position !== undefined && (!Number.isInteger(position) || position < 0))) return text("provide a name (and optionally a Log position), or a name to remove", 400);
	const { expectedHeads } = sent;
	return stub.fetch(endpoint, { method, body: JSON.stringify({ author: account.username, name: name.trim(), position, expectedHeads, remove }) });
}

export async function namedVersionRequest(request, room, storage) {
	try {
		if (request.method === "POST") {
			const { author, ...version } = await request.json();
			await room.applyComputed((document) => namedVersionTransaction(document, storage, version, author));
		}
		return Response.json(namedVersions(await room.read(), storage), { headers: { "cache-control": "no-store" } });
	} catch (error) {
		if (error instanceof NamedVersionError || error instanceof StaleHistoryPosition) return text(error.message, error.status);
		if (error instanceof RangeError) return text(error.message, 400);
		if (error.message === "no Document") return text("no such Document", 404);
		throw error;
	}
}
