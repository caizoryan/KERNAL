// The sharing dialog for one Document (cloud): who has access, with which Role and who gave it; add
// someone by username or email at view or edit (the Owner and anyone with edit); change a Role or
// remove someone (the Owner only). Talks to /api/documents/<id>/people (worker/sharing.js).

const element = (tag, props = {}, ...children) => {
	const made = Object.assign(document.createElement(tag), props);
	made.append(...children);
	return made;
};
const send = (method, path, body) =>
	fetch(path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });

export async function shareDialog(id, name) {
	const dialog = element("dialog", { className: "share-dialog" });
	const list = element("ul", { className: "share-people" });
	const error = element("p", { className: "documents-error" });
	let owner = false;

	async function refresh() {
		const response = await fetch(`/api/documents/${encodeURIComponent(id)}/people`, { cache: "no-store" });
		if (!response.ok) return void (error.textContent = await response.text());
		const { owner: ownerName, you, people, link } = await response.json();
		owner = you.role === "owner";
		linkAccess.value = link;
		linkAccess.disabled = !owner;
		const rows = [element("li", {}, element("strong", { textContent: ownerName }), element("small", { textContent: "owner" }))];
		for (const person of people) {
			const row = element("li", {}, element("strong", { textContent: person.username }));
			if (owner) {
				const role = element("select", { ariaLabel: `Role of ${person.username}` }, ...["view", "edit"].map((value) => element("option", { value, textContent: value, selected: value === person.role })));
				role.addEventListener("change", async () => {
					const changed = await send("PATCH", `/api/documents/${encodeURIComponent(id)}/people/${encodeURIComponent(person.username)}`, { role: role.value });
					error.textContent = changed.ok ? "" : await changed.text();
					refresh();
				});
				const remove = element("button", { type: "button", textContent: "remove" });
				remove.addEventListener("click", async () => {
					await send("DELETE", `/api/documents/${encodeURIComponent(id)}/people/${encodeURIComponent(person.username)}`);
					refresh();
				});
				row.append(role, remove);
				if (person.role === "edit") {
					const hand = element("button", { type: "button", textContent: "make owner", title: "hand the Document over; you keep edit" });
					hand.addEventListener("click", async () => {
						if (!confirm(`Hand "${name}" to ${person.username}? They become its Owner and you keep edit.`)) return;
						const handed = await send("POST", `/api/documents/${encodeURIComponent(id)}/hand-over`, { to: person.username });
						error.textContent = handed.ok ? "" : await handed.text();
						refresh();
					});
					row.append(hand);
				}
			} else row.append(element("small", { textContent: person.role }));
			row.append(element("small", { textContent: `given by ${person.givenBy}` }));
			rows.push(row);
		}
		list.replaceChildren(...rows);
	}

	// Link access: what anyone with the link may do; only the Owner changes it. Editing by link needs signing in.
	const linkAccess = element("select", { ariaLabel: "Link access" }, ...[["off", "Only people added"], ["view", "Anyone with the link can view"], ["edit", "Anyone with the link can edit (signed in)"]].map(([value, textContent]) => element("option", { value, textContent })));
	linkAccess.addEventListener("change", async () => {
		const changed = await send("PUT", `/api/documents/${encodeURIComponent(id)}/link`, { link: linkAccess.value });
		error.textContent = changed.ok ? "" : await changed.text();
		refresh();
	});
	const form = element("form", { className: "share-add" });
	const who = element("input", { name: "who", placeholder: "username or email", required: true });
	const role = element("select", { name: "role" }, element("option", { value: "view", textContent: "can view" }), element("option", { value: "edit", textContent: "can edit" }));
	form.append(who, role, element("button", { textContent: "Add" }));
	form.addEventListener("submit", async (event) => {
		event.preventDefault();
		const added = await send("POST", `/api/documents/${encodeURIComponent(id)}/people`, { who: who.value, role: role.value });
		error.textContent = added.ok ? "" : await added.text();
		if (added.ok) who.value = "";
		refresh();
	});
	const close = element("button", { type: "button", textContent: "close", ariaLabel: "Close" });
	close.addEventListener("click", () => dialog.close());
	dialog.addEventListener("close", () => dialog.remove());

	dialog.append(element("div", { className: "share-dialog-head" }, element("h2", { textContent: `Share "${name}"`, title: name }), close), linkAccess, form, error, list);
	document.body.append(dialog);
	dialog.showModal();
	await refresh();
}
