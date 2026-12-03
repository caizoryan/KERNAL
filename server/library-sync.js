// Sync the Account's Drafts and immutable versions between the Local and cloud libraries.

import { cloudFetch, configured, syncPath } from "./cloud.js";
import { libraryOf, versionsOf } from "./data.js";
import { HttpError, fromBase64, json } from "./http.js";
import { draftBaseline, mergeDrafts } from "./merge-library.js";
import { versionIdOf } from "./versions.js";

const path = "/api/sync/library";
const writable = ({ env, account }) => {
	if (env.MODE !== "cloud") throw new HttpError(404, "no cloud sync endpoint here");
	if (!account.apiKey) throw new HttpError(403, "use an API key to sync");
	return libraryOf(env, account);
};

function encode(bytes) {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(binary);
}

async function receiveVersion(store, owner, record, files) {
	if (!record || record.name?.split("/")[0] !== owner || !files || typeof files !== "object" || Array.isArray(files)) throw new HttpError(400, "invalid Library version");
	const bytes = Object.fromEntries(Object.entries(files).map(([path, data]) => [path, fromBase64(data)]));
	if (await versionIdOf(record.name, bytes) !== record.id) throw new HttpError(400, "the version did not match its files");
	return store.publish({ name: record.name, manifest: record.manifest, parent: record.parent, created: record.created, files: bytes });
}

export const librarySyncRoutes = [
	{ method: "GET", path, policy: "account", async handler(context) {
		return Response.json(await writable(context).syncDrafts());
	} },
	{ method: "PUT", path, policy: "account", async handler(context) {
		const library = writable(context);
		const { revision, drafts } = await json(context.request);
		const result = await library.replaceSyncDrafts(revision, drafts);
		return Response.json(result, { status: result.stale ? 409 : 200 });
	} },
	{ method: "GET", path: `${path}/versions`, policy: "account", async handler(context) {
		writable(context);
		return Response.json(await versionsOf(context.env).byOwner(context.account.name));
	} },
	{ method: "POST", path: `${path}/versions`, policy: "account", async handler(context) {
		writable(context);
		const { record, files } = await json(context.request);
		return Response.json(await receiveVersion(versionsOf(context.env), context.account.name, record, files), { status: 201 });
	} },
];

async function remote(env, suffix = "", method, body) {
	const response = await cloudFetch(env, path + suffix, method ? { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {});
	if (response.status === 409 && method === "PUT") return { stale: true };
	if (!response.ok) throw new HttpError(response.status, "the cloud Library could not be synchronized");
	return response.json();
}

async function pullVersion(env, record) {
	const files = Object.fromEntries(await Promise.all(Object.keys(record.files).map(async (path) => {
		const response = await cloudFetch(env, `/versions/${record.id}/${path.split("/").map(encodeURIComponent).join("/")}`);
		if (!response.ok) throw new HttpError(502, "a cloud version file could not be read");
		const bytes = new Uint8Array(await response.arrayBuffer());
		return [path, encode(bytes)];
	})));
	return receiveVersion(versionsOf(env), record.name.split("/")[0], record, files);
}

export async function readPinnedVersion(env, document, id) {
	const held = await versionsOf(env).get(id);
	if (held || !configured(env)) return held;
	const response = await cloudFetch(env, `${syncPath(document)}/versions/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(3000) });
	if (response.status === 404) return null;
	if (!response.ok) throw new HttpError(response.status, "the cloud component version could not be read");
	const record = await response.json();
	if (record?.id !== id) throw new HttpError(502, "the cloud sent a different component version");
	return pullVersion(env, record);
}

export async function syncLibrary(env, account) {
	const versions = versionsOf(env);
	const local = libraryOf(env, account);
	const [localVersions, cloudVersions] = await Promise.all([versions.byOwner(account.name), remote(env, "/versions")]);
	const present = new Set(cloudVersions.map(({ id }) => id));
	for (const record of localVersions) if (!present.has(record.id)) {
		const files = Object.fromEntries(await Promise.all(Object.keys(record.files).map(async (path) => [path, encode(await versions.file(record.id, path))])));
		await remote(env, "/versions", "POST", { record, files });
	}

	for (const record of cloudVersions) if (!await versions.get(record.id)) await pullVersion(env, record);

	for (let attempt = 0; attempt < 3; attempt++) {
		const [ours, theirs] = await Promise.all([local.syncDrafts(true), remote(env)]);
		const { drafts, conflicts } = await mergeDrafts(ours.baseline, ours.drafts, theirs.drafts);
		const baseline = await draftBaseline(drafts);
		const uploaded = await remote(env, "", "PUT", { revision: theirs.revision, drafts });
		if (uploaded.stale) continue;
		const applied = await local.replaceSyncDrafts(ours.revision, drafts, baseline);
		if (!applied.stale) return { conflicts };
	}
	throw new HttpError(409, "the Library changed during sync; run Sync again");
}
