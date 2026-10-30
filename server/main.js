// Entry point: `npm start`. Serves the app over http and each Document over a websocket channel.
//
// HTTP: GET /                 the Documents page
//       GET /d/<name>         the Board for one Document
//       GET /api/documents    JSON list of Document names
//       POST /api/documents   { name } creates an empty Document
//       GET  /api/documents/details   JSON list of { name, created, updated } (ISO dates)
//       GET  /api/documents/<name>/preview   the Document's preview PNG (404 if none)
//       POST /api/documents/<name>/preview   a PNG body replaces it
//       GET  /api/fonts       JSON list of the font families installed on this machine (see fonts.js)
//       /mcp                  the MCP server for agents (Streamable HTTP; see mcp.js)
//
// Websocket protocol (JSON messages):
//   client → server  { type: "subscribe", document, viewer }
//                    { type: "transaction", transaction: { id, name, author, operations } }  after subscribe
//                    { type: "undo", author } / { type: "redo", author }
//                    { type: "view", view }                         this viewer's view state, after subscribe
//                    { type: "snapshot" }
//                    { type: "response", id, result?, error? }  reply to a result request
//                    (subscribing again moves the socket to the new Document's channel)
//   server → client  { type: "document", document, log }           on subscribe (log: recent entries)
//                    { type: "view", view }                         on subscribe: the viewer's last view state, or null
//                    { type: "transaction", entry }                 every applied transaction (undo/redo too), to every viewer
//                    { type: "rejected", id, message }              to the sender of a transaction that failed
//                    { type: "request", id, method, params, position }  outputs, screenshots or component reload

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createDocumentService } from "./document-service.js";
import { createStatic } from "./static.js";
import { createViewStates } from "./view-states.js";
import { createAgentTools } from "./agent-tools.js";
import { createMcpHandler } from "./mcp.js";
import { createViewerResults } from "./viewer-results.js";
import { createHeadless } from "./headless.js";
import { componentFiles } from "./component-files.js";
import { installedFonts } from "./fonts.js";

const repo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const PORT = Number(process.env.PORT ?? 4173);
const RECENT = 20; // Log entries sent on subscribe, so the Board can show who edited lately

const documents = createDocumentService({ dir: process.env.DOCUMENTS_DIR ?? repo("documents") });
const views = createViewStates();
const serveStatic = createStatic({
	app: repo("app"),
	// Fixed alias for image URLs preserved by the migrated reference documents.
	fs: repo("app/assets"),
	core: repo("core"),
	vendor: repo("vendor"),
	components: repo("components"),
});

const server = createServer((request, response) =>
	route(request, response).catch((error) => {
		response.writeHead(400, { "content-type": "text/plain" });
		response.end(error.message);
	})
);

async function route(request, response) {
	let { pathname } = new URL(request.url, "http://localhost");
	// A generation gets a fresh module graph, including relative helper imports, without
	// rewriting JavaScript or reloading the viewer's Document, clock or websocket.
	const generation = pathname.match(/^\/modules\/[A-Za-z0-9-]+(\/.*)$/);
	if (generation) return (await serveStatic(generation[1], response, request.headers.range)) || notFound(response);
	if (pathname === "/mcp") return mcp(request, response);
	if (pathname === "/api/documents" && request.method === "POST") {
		const { name } = JSON.parse(await readBody(request));
		await documents.create(name);
		response.writeHead(201, { "content-type": "application/json" });
		return response.end(JSON.stringify(name));
	}
	const preview = pathname.match(/^\/api\/documents\/([^/]+)\/preview$/);
	if (preview && request.method === "POST") {
		try {
			await documents.savePreview(decodeURIComponent(preview[1]), await readBytes(request));
			response.writeHead(204);
			return response.end();
		} catch (error) {
			response.writeHead(400, { "content-type": "text/plain" });
			return response.end(error.message);
		}
	}
	if (request.method !== "GET") return notFound(response);
	if (preview) {
		const png = await documents.readPreview(decodeURIComponent(preview[1])).catch(() => null);
		if (!png) return notFound(response);
		response.writeHead(200, { "content-type": "image/png", "cache-control": "no-cache" });
		return response.end(png);
	}

	if (pathname === "/") {
		response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
		return response.end(await readFile(repo("app/documents.html")));
	}
	if (pathname === "/api/documents/details") {
		const names = await documents.list();
		const details = await Promise.all(names.map(async (name) => ({ name, ...(await documents.dates(name)) })));
		response.writeHead(200, { "content-type": "application/json" });
		return response.end(JSON.stringify(details));
	}
	if (pathname === "/api/documents") {
		response.writeHead(200, { "content-type": "application/json" });
		return response.end(JSON.stringify(await documents.list()));
	}
	if (/^\/d\/[^/]+$/.test(pathname)) {
		response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
		return response.end(await readFile(repo("app/index.html")));
	}
	if (pathname === "/api/fonts") {
		response.writeHead(200, { "content-type": "application/json" });
		return response.end(JSON.stringify(await installedFonts()));
	}
	if (pathname === "/api/components") {
		const files = await componentFiles(repo("components"));
		response.writeHead(200, { "content-type": "application/json" });
		return response.end(JSON.stringify(files));
	}
	if (!(await serveStatic(pathname, response, request.headers.range))) notFound(response);
}

async function readBody(request) {
	let body = "";
	for await (const chunk of request) body += chunk;
	return body;
}

async function readBytes(request) {
	const chunks = [];
	for await (const chunk of request) chunks.push(chunk);
	return Buffer.concat(chunks);
}

function notFound(response) {
	response.writeHead(404, { "content-type": "text/plain" });
	response.end("not found");
}

const channels = new Map(); // Document name → Set of sockets

function broadcast(name, entry) {
	// A rename moves every viewer's selection with it (ADR 0002); each browser does the same on receipt.
	if (entry.rename) views.rename(name, entry.rename.from, entry.rename.to);
	for (const viewer of channels.get(name) ?? []) viewer.send(JSON.stringify({ type: "transaction", entry }));
}

const headless = createHeadless({ origin: () => `http://127.0.0.1:${server.address().port}` });
const results = createViewerResults({ documents, views, headless });
const mcp = createMcpHandler(createAgentTools({ documents, views, components: repo("components"), broadcast, results }), {
	port: () => server.address()?.port ?? PORT,
});

new WebSocketServer({ server, path: "/ws" }).on("connection", (socket) => {
	let name = null;
	let viewer = null;
	const send = (message) => socket.send(JSON.stringify(message));

	socket.on("message", async (raw) => {
		let message = {};
		try {
			message = JSON.parse(raw);
			if (message.type === "subscribe") {
				await documents.open(message.document);
				channels.get(name)?.delete(socket);
				results.detach(socket);
				name = message.document;
				viewer = String(message.viewer ?? "anonymous");
				const document = await documents.read(name);
				if (!channels.has(name)) channels.set(name, new Set());
				channels.get(name).add(socket);
				results.attach(socket, name, viewer, message.headless === true);
				const log = await documents.log(name);
				send({ type: "document", document, log: log.slice(-RECENT), position: log.at(-1)?.position ?? 0 });
				if (
					!message.headless &&
					Number.isInteger(message.viewport?.width) &&
					Number.isInteger(message.viewport?.height) &&
					message.viewport.width > 0 &&
					message.viewport.height > 0
				) {
					views.set(name, viewer, { ...views.get(name, viewer), viewport: message.viewport });
				}
				send({ type: "view", view: views.get(name, viewer) });
			} else if (!name) {
				throw new Error("subscribe to a Document first");
			} else if (message.type === "response") {
				results.respond(socket, message);
			} else if (message.type === "transaction") {
				broadcast(name, await documents.apply(name, message.transaction));
			} else if (message.type === "undo") {
				broadcast(name, await documents.undo(name, message.author));
			} else if (message.type === "redo") {
				broadcast(name, await documents.redo(name, message.author));
			} else if (message.type === "view") {
				views.set(name, viewer, message.view);
				results.touch(socket);
			} else if (message.type === "snapshot") {
				await documents.snapshot(name);
			}
		} catch (error) {
			send({ type: "rejected", id: message.transaction?.id, message: error.message });
		}
	});

	socket.on("close", () => {
		channels.get(name)?.delete(socket);
		results.detach(socket);
	});
});

server.listen(PORT, () => console.log(`local-publisher on http://localhost:${server.address().port}`));

let stopping = false;
async function stop() {
	if (stopping) return;
	stopping = true;
	results.close();
	await headless.close();
	documents.close();
	for (const sockets of channels.values()) for (const socket of sockets) socket.close();
	server.close(() => process.exit(0));
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
