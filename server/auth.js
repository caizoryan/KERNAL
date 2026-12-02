// Who is asking, and what they may do with a Document. Used by server/index.js.
// Local mode (MODE=local) has one configured Account and no sign-in. Cloud mode looks the browser's
// Better Auth session cookie up in D1; sign-in pages, API keys and MCP are ticket 12's, and they join
// `authenticate` here.

const LOCAL_ACCOUNT = { id: "local", name: "local" };
const LEVELS = { view: 1, edit: 2, owner: 3 };

let localReady = false;

// The Account behind `request` as { id, name }, or null.
export async function authenticate(request, env) {
	if (env.MODE === "local") {
		if (!localReady) {
			const now = new Date().toISOString();
			await env.DB.prepare('insert or ignore into "user" (id, name, email, emailVerified, createdAt, updatedAt, username) values (?1, ?2, ?3, 1, ?4, ?4, ?2)').bind(LOCAL_ACCOUNT.id, LOCAL_ACCOUNT.name, "local@localhost", now).run();
			localReady = true;
		}
		return LOCAL_ACCOUNT;
	}
	// The cookie is "<token>.<signature>"; the token alone names the session.
	const cookie = /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=([^;]+)/.exec(request.headers.get("cookie") ?? "");
	if (!cookie) return null;
	const token = decodeURIComponent(cookie[1]).split(".")[0];
	return env.DB.prepare('select u.id as id, u.name as name from session s join "user" u on u.id = s.userId where s.token = ? and s.expiresAt > ?').bind(token, new Date().toISOString()).first();
}

// What `account` may do with the Document: "owner", "edit", "view", or null. A Role beats the Document's link access.
export async function permission(env, account, documentId) {
	const row = await env.DB.prepare("select owner, link, (select role from roles where document = documents.id and account = ?2) as role from documents where id = ?1 and deleted_at is null").bind(documentId, account.id).first();
	if (!row) return null;
	if (row.owner === account.id) return "owner";
	const best = [row.role, row.link === "off" ? null : row.link].filter(Boolean).sort((a, b) => LEVELS[b] - LEVELS[a])[0];
	return best ?? null;
}

export const allows = (held, needed) => LEVELS[held] >= LEVELS[needed];
