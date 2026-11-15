// Routes derived results to a viewer, never into Document storage. Each reply belongs to
// the socket that received the request; closing a viewer rejects its outstanding requests.
// Platform-free. `headless` is optional: the Node server hands one in as a fallback when no
// browser answers; without one (the Worker, ADR 0014) the answer is "no viewer connected".
const randomUUID = () => globalThis.crypto.randomUUID();

export function createViewerResults({ documents, views, headless, timeout = 20000 }) {
	const clients = new Map();
	const pending = new Map();
	const headlessQueues = new Map();
	let closed = false;
	const checkOpen = () => {
		if (closed) throw new Error("viewer results service is closed");
	};
	const inHeadless = (name, action) => {
		const previous = headlessQueues.get(name) ?? Promise.resolve();
		const next = previous
			.catch(() => {})
			.then(() => {
				checkOpen();
				return action();
			});
		headlessQueues.set(name, next);
		next
			.finally(() => {
				if (headlessQueues.get(name) === next) headlessQueues.delete(name);
			})
			.catch(() => {});
		return next;
	};
	const unavailable = (message) => Object.assign(new Error(message), { code: "VIEWER_UNAVAILABLE" });
	const detach = (socket) => {
		clients.delete(socket);
		for (const [id, request] of pending)
			if (request.socket === socket) {
				clearTimeout(request.timer);
				pending.delete(id);
				request.reject(unavailable("viewer disconnected"));
			}
	};
	const request = async (client, method, params) => {
		const position = (await documents.log(client.document)).at(-1)?.position ?? 0;
		checkOpen();
		return new Promise((resolve, reject) => {
			const id = randomUUID();
			const timer = setTimeout(() => {
				pending.delete(id);
				reject(unavailable(`viewer ${client.viewer} did not answer ${method}`));
			}, timeout);
			pending.set(id, { socket: client.socket, resolve, reject, timer });
			try {
				client.socket.send(JSON.stringify({ type: "request", id, method, params, position }));
			} catch (error) {
				clearTimeout(timer);
				pending.delete(id);
				reject(unavailable(error.message));
			}
		});
	};
	const matching = (name, viewer) => [...clients.values()].filter((c) => c.document === name && (!viewer || c.viewer === viewer));
	const fallback = async (name, viewer) => {
		checkOpen();
		if (!headless) throw unavailable("no viewer connected");
		const saved = viewer
			? views.get(name, viewer)
			: Object.entries(views.all(name))
					.filter(([id]) => !id.startsWith("headless-"))
					.at(-1)?.[1];
		const id = await headless.ensure(name, saved ?? null);
		checkOpen();
		const client = matching(name, id)[0];
		if (!client) throw unavailable("headless client did not connect");
		return client;
	};
	const query = async (name, method, params) => {
		await documents.read(name);
		checkOpen();
		const browser = matching(name, params.viewer).find((c) => !c.headless);
		let client = browser;
		if (client) {
			try {
				return { ...(await request(client, method, params)), viewer: client.viewer, source: "browser" };
			} catch (error) {
				if (error.code !== "VIEWER_UNAVAILABLE" || !headless) throw error;
			}
		}
		return inHeadless(name, async () => {
			const client = await fallback(name, params.viewer);
			return { ...(await request(client, method, params)), viewer: client.viewer, source: "headless" };
		});
	};
	return {
		attach(socket, document, viewer, isHeadless = false) {
			detach(socket);
			if (closed) {
				socket.close();
				return;
			}
			clients.set(socket, { socket, document, viewer, headless: isHeadless, lastActive: Date.now() });
		},
		detach,
		// A viewer showed signs of life (it sent its view state): it is the most recently active.
		touch(socket) {
			const client = clients.get(socket);
			if (client) client.lastActive = Date.now();
		},
		// Connected viewers, most recently active first.
		viewers: () =>
			[...clients.values()]
				.map(({ document, viewer, headless, lastActive }) => ({ document, viewer, headless, lastActive }))
				.sort((a, b) => b.lastActive - a.lastActive),
		respond(socket, message) {
			const entry = pending.get(message.id);
			if (!entry || entry.socket !== socket) return;
			clearTimeout(entry.timer);
			pending.delete(message.id);
			if (message.error) entry.reject(new Error(message.error));
			else entry.resolve(message.result);
		},
		getOutputs: (name, params) => query(name, "get_outputs", params),
		screenshot: (name, params) => query(name, "screenshot", params),
		async reloadComponents(name) {
			await documents.read(name);
			checkOpen();
			if (!matching(name).length) await fallback(name);
			const outcomes = await Promise.all(
				[...clients.values()].map(async (client) => {
					try {
						return { viewer: client.viewer, document: client.document, ...(await request(client, "reload_components", {})) };
					} catch (error) {
						return { viewer: client.viewer, document: client.document, error: error.message };
					}
				})
			);
			const failed = outcomes.filter((result) => result.error);
			if (failed.length)
				throw new Error(`component reload failed: ${failed.map((result) => `${result.viewer}: ${result.error}`).join("; ")}`);
			return { viewers: outcomes };
		},
		close() {
			closed = true;
			for (const socket of clients.keys()) detach(socket);
		},
	};
}
