// Better Auth owns cloud sessions; the Worker owns permanent Account names, keys and Document Roles.
// Local mode has one Account and serves it without sign-in.

import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { HttpError, json } from "./http.js";
import { sha256 } from "./versions.js";

const LOCAL_ACCOUNT = { id: "local", name: "local" };
const LEVELS = { view: 1, edit: 2, owner: 3 };
const localAccounts = new WeakSet();
const instances = new WeakMap();
const sent = new Map();
const devEmail = (env, origin) => env.DEV_EMAIL === "1" && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname);
const social = (env) => Object.fromEntries(["github", "google"].flatMap((provider) => {
	const name = provider.toUpperCase();
	const clientId = env[`${name}_CLIENT_ID`];
	const clientSecret = env[`${name}_CLIENT_SECRET`];
	return clientId && clientSecret ? [[provider, { clientId, clientSecret }]] : [];
}));
const accountOf = (user) => user?.username ? { id: user.id, name: user.username } : null;

function authOf(request, env) {
	if (!env.BETTER_AUTH_SECRET) throw new HttpError(503, "cloud sign-in is not configured");
	const baseURL = env.BASE_URL ?? new URL(request.url).origin;
	if (!instances.has(env.DB)) instances.set(env.DB, betterAuth({
		baseURL, database: env.DB, secret: env.BETTER_AUTH_SECRET, socialProviders: social(env),
		user: { additionalFields: { username: { type: "string", required: false, unique: true, input: false } } },
		plugins: [magicLink({ async sendMagicLink({ email, url }) {
			if (devEmail(env, baseURL)) {
				const now = Date.now();
				for (const [address, message] of sent) if (message.expires < now) sent.delete(address);
				if (sent.size >= 100) sent.delete(sent.keys().next().value);
				sent.set(email.toLowerCase(), { url, expires: now + 300_000 });
				return;
			}
			if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("email sign-in is not configured");
			const response = await fetch("https://api.resend.com/emails", {
				method: "POST",
				headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
				body: JSON.stringify({ from: env.EMAIL_FROM, to: email, subject: "Your Local Publisher sign-in link", text: url }),
			});
			if (!response.ok) throw new Error("the email provider could not send your link");
		} })],
	}));
	return instances.get(env.DB);
}

async function localAccount(env) {
	if (!localAccounts.has(env.DB)) {
		const now = new Date().toISOString();
		await env.DB.prepare('insert or ignore into "user" (id, name, email, emailVerified, createdAt, updatedAt, username) values (?1, ?2, ?3, 1, ?4, ?4, ?2)').bind(LOCAL_ACCOUNT.id, LOCAL_ACCOUNT.name, "local@localhost", now).run();
		localAccounts.add(env.DB);
	}
	if (env.CLOUD_URL && env.CLOUD_KEY) {
		const remote = await env.DB.prepare("select remote_id, name from sync_account where id = 1").first();
		if (remote) return { ...LOCAL_ACCOUNT, name: remote.name, remoteId: remote.remote_id };
	}
	return LOCAL_ACCOUNT;
}

async function userOf(request, env) {
	if (!request.headers.has("cookie")) return null;
	return (await authOf(request, env).api.getSession({ headers: request.headers }))?.user ?? null;
}

export async function authenticate(request, env) {
	if (env.MODE === "local") return localAccount(env);
	const header = request.headers.get("authorization");
	if (header === null) return accountOf(await userOf(request, env));
	const key = /^Bearer (lpk_[\w-]{43})$/i.exec(header)?.[1];
	if (!key) return null;
	const row = await env.DB.prepare('select k.id as key, k.last_used as lastUsed, u.id, u.username as name from api_keys k join "user" u on u.id = k.account where k.hash = ?').bind(await sha256(key)).first();
	if (!row?.name) return null;
	if (!row.lastUsed || Date.now() - Date.parse(row.lastUsed) > 60_000) await env.DB.prepare("update api_keys set last_used = ? where id = ?").bind(new Date().toISOString(), row.key).run();
	return { id: row.id, name: row.name, apiKey: true };
}

export async function permission(env, account, documentId) {
	const row = await env.DB.prepare("select owner, link, (select role from sync_documents where document = documents.id) as syncRole, (select role from roles where document = documents.id and account = ?2) as role from documents where id = ?1 and deleted_at is null").bind(documentId, account?.id ?? null).first();
	if (!row) return null;
	if (row.owner === account?.id) return row.syncRole ?? (account.apiKey ? "edit" : "owner");
	const link = account?.apiKey || row.link === "off" ? null : account ? row.link : "view";
	return ((LEVELS[row.role] ?? 0) >= (LEVELS[link] ?? 0) ? row.role : link) ?? null;
}

export const allows = (held, needed) => LEVELS[held] >= LEVELS[needed];

export const authHandler = (request, env) => {
	if (env.MODE === "local") throw new HttpError(404, "sign-in is for the cloud");
	return authOf(request, env).handler(request);
};

export const accountRoutes = [
	{ method: "GET", path: "/api/account", policy: "public", async handler({ env, request, url }) {
		const user = env.MODE === "local" ? null : await userOf(request, env);
		const account = env.MODE === "local" ? await localAccount(env) : accountOf(user);
		return Response.json({ account, mode: env.MODE, signedIn: Boolean(account || user), email: user?.email ?? null, methods: { email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM) || devEmail(env, url.origin), ...Object.fromEntries(Object.keys(social(env)).map((name) => [name, true])) } }, { headers: { "cache-control": "no-store" } });
	} },
	{ method: "PUT", path: "/api/account", policy: "public", async handler({ env, request }) {
		const user = env.MODE === "local" ? null : await userOf(request, env);
		if (!user) throw new HttpError(401, "sign in first");
		const { name } = await json(request);
		if (typeof name !== "string" || !/^[a-z0-9-]{1,39}$/.test(name) || name === "core") throw new HttpError(400, "choose a username of 1 to 39 lowercase letters, digits or hyphens; core is reserved");
		try {
			const result = await env.DB.prepare('update "user" set username = ? where id = ? and username is null').bind(name, user.id).run();
			if (!result.meta.changes) throw new HttpError(409, "your username is already set");
		} catch (error) {
			if (/UNIQUE/.test(error.message)) throw new HttpError(409, "that username is already taken");
			throw error;
		}
		return Response.json({ account: { id: user.id, name } });
	} },
	{ method: "GET", path: "/api/dev/last-link", policy: "public", handler({ env, url }) {
		const email = url.searchParams.get("email")?.toLowerCase();
		const message = devEmail(env, url.origin) && sent.get(email);
		if (!message || message.expires < Date.now()) throw new HttpError(404, "no sign-in link");
		sent.delete(email);
		return Response.json({ url: message.url }, { headers: { "cache-control": "no-store" } });
	} },
	{ method: "GET", path: "/api/keys", policy: "session", async handler({ env, account }) {
		if (env.MODE === "local") throw new HttpError(404, "API keys are for the cloud");
		const { results } = await env.DB.prepare("select id, name, prefix, created, last_used as lastUsed from api_keys where account = ? order by created, id").bind(account.id).all();
		return Response.json({ keys: results }, { headers: { "cache-control": "no-store" } });
	} },
	{ method: "POST", path: "/api/keys", policy: "session", async handler({ env, account, request }) {
		if (env.MODE === "local") throw new HttpError(404, "API keys are for the cloud");
		const { name } = await json(request);
		if (typeof name !== "string" || !name.trim() || name.trim().length > 60) throw new HttpError(400, "a key needs a name of at most 60 characters");
		const key = "lpk_" + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
		const id = crypto.randomUUID();
		const prefix = key.slice(0, 8);
		const created = new Date().toISOString();
		const result = await env.DB.prepare(`insert into api_keys (id, account, name, prefix, hash, created)
			select ?, ?, ?, ?, ?, ? where (select count(*) from api_keys where account = ?) < 20`).bind(id, account.id, name.trim(), prefix, await sha256(key), created, account.id).run();
		if (!result.meta.changes) throw new HttpError(409, "at most 20 keys; revoke one first");
		return Response.json({ id, name: name.trim(), prefix, created, key }, { status: 201, headers: { "cache-control": "no-store" } });
	} },
	{ method: "DELETE", path: "/api/keys/:key", policy: "session", async handler({ env, account, params }) {
		if (env.MODE === "local") throw new HttpError(404, "API keys are for the cloud");
		const result = await env.DB.prepare("delete from api_keys where id = ? and account = ?").bind(params.key, account.id).run();
		if (!result.meta.changes) throw new HttpError(404, "no such key");
		return Response.json({ revoked: params.key });
	} },
];
