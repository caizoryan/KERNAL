import { syncOf } from "./account-sync.js";
import { validBranchParent } from "./branch-metadata.js";
import { documentStore } from "./document-store.js";
import { accessToOrLocal } from "./sharing.js";

const response = (value, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
const error = (message, status) => response({ message }, status);
const tokenPattern = /^[0-9a-f]{64}$/;

export async function mergeHistoryRoute(request, env, account) {
	const branchId = new URL(request.url).pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/merge-history$/)?.[1];
	if (!branchId) return null;
	if (request.method !== "POST") return error("method not allowed", 405);

	const branchAccess = await accessToOrLocal(env, branchId, account);
	if (!branchAccess?.can.view) return error("no such Document", 404);
	const store = documentStore(env);
	const sync = env.MODE !== "cloud" ? syncOf(env) : null;
	let branch = await store.get(branchId);
	if (!branch && await sync?.open(branchId)) branch = await store.get(branchId);
	if (!branch) return error("no such Document", 404);
	if (!validBranchParent(branch.branchedFrom, branchId)) return error("this Document has no branch point", 400);
	const { document: parentId, heads: branchHeads } = branch.branchedFrom;

	const parentAccess = await accessToOrLocal(env, parentId, account, { allowLink: false });
	if (!parentAccess?.can.view) return error("no such Document", 404);
	const body = await request.json().catch(() => null);
	const { direction, token } = body ?? {};
	if (direction !== "merge" && direction !== "update") return error("direction must be merge or update", 400);
	if (token !== undefined && (typeof token !== "string" || !tokenPattern.test(token))) return error("invalid preview token", 400);

	const intoParent = direction === "merge";
	const source = intoParent ? branchId : parentId;
	const target = intoParent ? parentId : branchId;
	if (env.MODE !== "cloud" && !(await store.get(parentId)) && !(await sync?.open(parentId))) return error("no such Document", 404);
	const shared = await sync?.sharedList();
	// Local copies of shared Documents retain their cloud Role for history merges.
	if (!(intoParent ? parentAccess : branchAccess).can.edit || shared?.some(({ id, role }) => id === target && role === "view")) {
		return error("edit access on the target Document is required", 403);
	}

	const room = (id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
	// Capture the source before entering the target's write queue. Opposite-direction merges
	// therefore cannot deadlock waiting on each other's rooms.
	const bytes = await room(source).copyForHistoryMerge();
	if (!bytes) return error("no such Document", 404);
	const result = await room(target).mergeHistory(bytes, { branchId, parentId, branchHeads, direction, accountId: account.id, token });
	if (result.status) return error(result.message, result.status);
	return response(result.preview ?? { ok: true });
}
