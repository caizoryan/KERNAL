import { requestHistoryRestore } from "./history-restore.js";

const documentPath = (id) => `/d/${encodeURIComponent(id)}`;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const keysOf = (left, right) => [...new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])];

// Arrays (such as edge lists) are whole values: a shifted index is not a changed field.
export function historyChanges(before, after) {
	const changes = [];
	const compare = (left, right, path) => {
		if (Object.is(left, right)) return;
		if (record(left) && record(right)) {
			for (const key of keysOf(left, right)) compare(Object.hasOwn(left, key) ? left[key] : undefined, Object.hasOwn(right, key) ? right[key] : undefined, [...path, key]);
		} else if (JSON.stringify(left) !== JSON.stringify(right)) changes.push({ path, before: left, after: right });
	};
	compare(before, after, []);
	return changes;
}

function treeOf(branches) {
	const byId = new Map(branches.map((row) => [row.id, { row, children: [] }]));
	const roots = [];
	for (const branch of byId.values()) {
		const parent = byId.get(branch.row.branchedFrom?.document);
		if (parent) parent.children.push(branch);
		else roots.push(branch);
	}
	return roots;
}

// `readSchema(component)` reads the live held version's Schema keys in the browser (after Trust), for a
// Restore of one node whose Schema the server cannot read.
export function mountHistoryActions(container, { getState, goLive, seek, setMarkers = () => {}, readSchema, request = fetch, navigate = (id) => location.assign(documentPath(id)) }) {
	const dom = container.ownerDocument;
	const element = (tag, props = {}, ...children) => {
		const node = Object.assign(dom.createElement(tag), props);
		node.append(...children);
		return node;
	};
	const text = (tag, textContent, props = {}) => element(tag, { ...props, textContent });
	const button = (label, click) => element("button", { type: "button", textContent: label, onclick: click });
	// A Log position as a small outlined number.
	const pill = (position = null) => {
		const span = element("span", { className: "history-position" });
		const set = (value) => {
			span.textContent = Number.isInteger(value) ? String(value) : "…";
			span.title = Number.isInteger(value) ? `Log position ${value}` : "Waiting for this Log position";
		};
		set(position);
		return Object.assign(span, { set });
	};
	const status = () => {
		const p = element("p", { className: "history-action-status" });
		p.setAttribute("role", "status");
		return p;
	};
	const strip = element("div", { className: "history-action-buttons" });
	const notice = status();
	const dialog = element("dialog", { className: "share-dialog history-action-dialog" });
	const heading = text("h2", "");
	const dismiss = button("Close", () => dialog.close());
	const body = element("div", { className: "history-action-body" });
	const message = status();
	dialog.append(element("div", { className: "share-dialog-head" }, heading, dismiss), body, message);
	for (const event of ["keydown", "copy", "paste"]) {
		for (const node of [dialog, strip]) node.addEventListener(event, (event) => event.stopPropagation());
	}
	container.append(strip, notice, dialog);

	let pane;
	let busy = false;
	let currentId;
	let lastMarkers;
	let branches;
	let names;
	const resource = (endpoint) => ({ endpoint, value: null, error: null, asked: null, ticket: 0 });

	async function json(id, endpoint, value) {
		const path = `/api/documents/${encodeURIComponent(id)}/${endpoint}`;
		const response = await request(path, value === undefined ? { cache: "no-store" } : {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value),
		});
		if (!response.ok) throw Object.assign(new Error((await response.text()).trim() || `Request failed (${response.status}).`), { status: response.status });
		return response.json();
	}

	function markers() {
		const mark = (position, label, kind) => ({ position, label, kind });
		const branch = branches.value?.branchPosition;
		const next = [
			...(Number.isInteger(branch) ? [mark(branch, "Branch point", "branch")] : []),
			...(branches.value?.forks ?? []).filter(({ position }) => Number.isInteger(position)).map(({ position, name }) => mark(position, name, "fork")),
			...(names.value ?? []).filter(({ position }) => Number.isInteger(position)).map(({ position, name }) => mark(position, name, "named")),
		];
		const signature = JSON.stringify(next);
		if (signature !== lastMarkers) {
			lastMarkers = signature;
			setMarkers(next);
		}
	}

	function load(resource, force = false) {
		const { documentId, livePosition } = getState();
		if (!documentId || !Number.isInteger(livePosition) || livePosition < 0 || (!force && resource.asked === livePosition)) return;
		resource.asked = livePosition;
		const ticket = ++resource.ticket;
		const receive = (value, error) => {
			if (resource.ticket !== ticket || documentId !== getState().documentId) return;
			if (!error) resource.value = value;
			resource.error = error;
			markers();
			if (dialog.open) pane?.refresh();
		};
		json(documentId, resource.endpoint).then((value) => receive(value, null), (error) => receive(null, error));
	}

	function show(title, children, update = () => {}) {
		pane = { refresh: update };
		dialog.setAttribute("aria-label", title);
		heading.textContent = title;
		message.replaceChildren();
		body.replaceChildren(...children);
		if (!dialog.open) dialog.showModal();
		update();
	}

	async function act(work, failure) {
		if (busy) return;
		const { documentId } = getState();
		const started = pane;
		message.replaceChildren();
		busy = true;
		refresh();
		const stillOpen = () => dialog.open && pane === started && getState().documentId === documentId;
		try {
			await work(stillOpen);
		} catch (error) {
			if (getState().documentId !== documentId) return;
			if (started && stillOpen()) message.textContent = failure?.(error) ?? error.message;
			else notice.textContent = error.message;
			if (started && stillOpen() && error.status === 401 && dom.location) {
				const next = encodeURIComponent(dom.location.pathname + dom.location.search);
				message.append(" ", text("a", "Sign in", { href: `/sign-in?next=${next}` }));
			}
		} finally {
			busy = false;
			refresh();
		}
	}

	// A past position carries the heads it named when shown, so the server refuses it once a merge has moved it.
	const atHeads = (state) => (state.position !== state.livePosition && state.heads ? { expectedHeads: state.heads } : {});

	function shownPosition(state) {
		return !state.pending && state.document && Number.isInteger(state.position) && state.position >= 0;
	}

	function restore(node = null) {
		const state = getState();
		const { documentId, position, livePosition, canEdit, document: shown } = state;
		if (!shownPosition(state) || position === livePosition || !canEdit) return;
		const body = { position, ...atHeads(state), ...(node === null ? {} : { node }) };
		const label = node === null ? "the whole Document" : `node “${node}”`;
		const apply = button("Restore", () => act(async () => {
			const { dropped } = await requestHistoryRestore(request, documentId, body, shown, readSchema);
			if (getState().documentId !== documentId) return;
			goLive();
			dialog.close();
			notice.textContent = `Restored ${label}.${dropped.length ? ` Fields not in the current Schema: ${dropped.join(", ")}.` : ""}`;
		}));
		show(node === null ? "Restore Document" : "Restore node", [text("p", `Restore ${label} from Log position ${position}? This makes one new Transaction you can undo.`), apply], () => {
			apply.disabled = busy || !getState().canEdit;
		});
	}

	// A name field, the Log position it applies to, and its submit button.
	function nameForm(label, submit) {
		const input = element("input", { placeholder: label, required: true });
		input.setAttribute("aria-label", label);
		const save = text("button", submit, { type: "submit" });
		const at = pill();
		const form = element("form", { className: "history-action-form" }, input, at, save);
		return { form, input, save, at };
	}

	function showBranches(focusName = false) {
		const list = element("div");
		const relationship = text("p", "");
		const { form, input, save, at } = nameForm("Branch name", "Create Branch");
		const merge = button("Merge into original", () => preview("merge"));
		const update = button("Update from original", () => preview("update"));
		const mergeButtons = element("div", { className: "history-action-buttons" }, merge, update);
		let lastTree;
		form.onsubmit = (event) => {
			event.preventDefault();
			const state = getState();
			const name = input.value.trim();
			if (!name || !shownPosition(state)) return;
			act(async () => {
				const { id } = await json(state.documentId, "branches", { name, position: state.position, ...atHeads(state) });
				if (getState().documentId === state.documentId) navigate(id);
			});
		};
		// Where a Branch left its original, when that is this Document (its children) or this Document itself.
		const forkedAt = (row) => {
			const id = getState().documentId;
			if (row.id === id) return branches.value?.branchPosition;
			if (row.branchedFrom?.document === id) return branches.value?.forks?.find((fork) => fork.id === row.id)?.position;
		};
		const item = ({ row, children }) => {
			const entry = row.id === getState().documentId
				? text("strong", row.name)
				: text("a", row.name, { href: documentPath(row.id) });
			if (row.id === getState().documentId) entry.setAttribute("aria-current", "page");
			const label = element("div", { className: "history-tree-row" }, entry);
			if (row.parentUnavailable) label.append(text("small", "Original unavailable (deleted or not shared)"));
			const position = forkedAt(row);
			if (Number.isInteger(position)) label.append(pill(position));
			const li = element("li", {}, label);
			if (children.length) li.append(element("ul", {}, ...children.map(item)));
			return li;
		};
		show("Branches", [list, relationship, mergeButtons, form], () => {
			const state = getState();
			const rows = branches.value?.branches ?? [];
			const current = rows.find(({ id }) => id === state.documentId);
			const parent = rows.find(({ id }) => id === current?.branchedFrom?.document);
			const treeKey = JSON.stringify([rows, branches.value?.forks, branches.value?.branchPosition, branches.error?.message]);
			if (treeKey !== lastTree) {
				lastTree = treeKey;
				const tree = treeOf(rows);
				list.replaceChildren();
				if (branches.error) list.append(text("p", branches.error.message));
				if (tree.length) list.append(element("ul", { className: "history-tree" }, ...tree.map(item)));
				else if (!branches.error) list.append(text("p", branches.value ? "No Branches to show." : "Loading Branches…"));
			}
			relationship.hidden = !parent;
			relationship.textContent = parent ? `Original: ${parent.name}` : "";
			mergeButtons.hidden = !parent || (!parent.canEdit && !state.canEdit);
			merge.hidden = !parent?.canEdit;
			update.hidden = !state.canEdit;
			merge.disabled = update.disabled = busy;
			at.set(shownPosition(state) ? state.position : null);
			save.disabled = busy || !shownPosition(state);
		});
		load(branches, true);
		if (focusName) input.focus();
	}

	function valuePair(label, value) {
		return element("div", {}, text("small", label), text("pre", value === undefined ? "Not present" : JSON.stringify(value, null, 2)));
	}

	function changeList(changes, valuesOf) {
		return element("ol", { className: "history-action-changes" }, ...changes.map((change) => element("li", {}, element("details", {},
			text("summary", change.path.join(" › ") || "Document"),
			element("div", { className: "history-action-values" }, ...valuesOf(change).map(([label, value]) => valuePair(label, value))),
		))));
	}

	function preview(direction) {
		const { documentId } = getState();
		const title = direction === "merge" ? "Merge into original" : "Update from original";
		act(async (stillOpen) => {
			const { before, after, conflicts, token } = await json(documentId, "merge-history", { direction });
			if (!stillOpen()) return;
			const changes = historyChanges(before, after);
			const sections = [
				text("h3", `Changes to the target Document (${changes.length})`),
				changes.length ? changeList(changes, ({ before, after }) => [["Before", before], ["After", after]]) : text("p", "No visible changes to the target Document."),
				text("h3", `Fields changed on both sides (${conflicts.length})`),
				conflicts.length ? changeList(conflicts, ({ base, source, target }) => [["Branch point", base], ["Source", source], ["Target", target]]) : text("p", "No conflicts."),
			];
			let stale = false;
			const accept = button("Accept", () => act(async () => {
				await json(documentId, "merge-history", { direction, token });
				if (getState().documentId !== documentId) return;
				if (direction === "update") goLive();
				dialog.close();
				notice.textContent = direction === "merge" ? "Merged into original." : "Updated from original.";
			}, (error) => {
				if (error.status !== 409) return;
				stale = true;
				return "A Document changed after this preview. Preview again to see what would change now.";
			}));
			const again = button("Preview again", () => preview(direction));
			show(title, [...sections, element("div", { className: "history-action-buttons" }, accept, again, button("Back to Branches", () => showBranches()))], () => {
				accept.disabled = busy || stale;
				again.hidden = !stale;
				again.disabled = busy;
			});
		});
	}

	function showNames() {
		const list = element("div");
		const { form, input, save, at } = nameForm("Version name", "Name this version");
		const editor = element("div", {}, form);
		let lastList;
		const write = (value, onSuccess) => {
			const { documentId, canEdit } = getState();
			if (!canEdit) return;
			act(async (stillOpen) => {
				const updated = await json(documentId, "named-versions", value);
				if (getState().documentId !== documentId) return;
				names.ticket++;
				names.value = updated;
				names.error = null;
				markers();
				if (stillOpen()) onSuccess?.();
				load(names, true);
			});
		};
		form.onsubmit = (event) => {
			event.preventDefault();
			const state = getState();
			const name = input.value.trim();
			if (name && shownPosition(state)) write({ name, position: state.position, ...atHeads(state) }, () => (input.value = ""));
		};
		show("Named versions", [list, editor], () => {
			const state = getState();
			const listKey = JSON.stringify([names.value, names.error?.message, state.canEdit]);
			if (listKey !== lastList) {
				lastList = listKey;
				const rows = (names.value ?? []).map(({ name, position }) => {
					const jump = button(name, () => {
						dialog.close();
						seek(position);
					});
					jump.className = "history-name";
					const li = element("li", {}, jump);
					if (state.canEdit) {
						const remove = button("Remove", () => write({ remove: name }));
						remove.className = "history-remove";
						remove.setAttribute("aria-label", `Remove named version ${name}`);
						li.append(remove);
					}
					li.append(pill(position));
					return li;
				});
				list.replaceChildren();
				if (names.error) list.append(text("p", names.error.message));
				if (rows.length) list.append(element("ul", { className: "history-action-names" }, ...rows));
				else if (!names.error) list.append(text("p", names.value ? "No named versions yet." : "Loading named versions…"));
			}
			for (const button of list.querySelectorAll("button")) button.disabled = busy;
			editor.hidden = !state.canEdit;
			at.set(shownPosition(state) ? state.position : null);
			save.disabled = busy || !shownPosition(state);
		});
		load(names, true);
	}

	const picker = button("Branches", () => showBranches());
	const named = button("Named versions", showNames);
	const restoreDocument = button("Restore Document", () => restore());
	const restoreNode = button("Restore node", () => {
		const { selectedNode } = getState();
		if (selectedNode != null) restore(selectedNode);
	});
	const branchHere = button("Branch from here", () => showBranches(true));
	strip.append(picker, named, restoreDocument, restoreNode, branchHere);

	function refresh() {
		const state = getState();
		if (state.documentId !== currentId || !names) {
			currentId = state.documentId;
			branches = resource("branches");
			names = resource("named-versions");
			if (dialog.open) dialog.close();
			pane = undefined;
			notice.replaceChildren();
			markers();
		}
		const past = state.position !== state.livePosition;
		restoreDocument.hidden = !past || !state.canEdit;
		restoreNode.hidden = restoreDocument.hidden || state.selectedNode == null;
		restoreNode.title = state.selectedNode == null ? "" : `Restore node ${state.selectedNode}`;
		branchHere.hidden = !past;
		picker.disabled = named.disabled = busy || !state.documentId;
		restoreDocument.disabled = restoreNode.disabled = branchHere.disabled = busy || !shownPosition(state);
		if (dialog.open) pane?.refresh();
		load(branches);
		load(names);
	}

	return refresh;
}
