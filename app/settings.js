// Account settings (/settings): the Accounts whose component versions you run without being asked
// (ADR 0023), each with a way to stop. Trust is changed only in the cloud, signed in; elsewhere the
// list is a read-only copy.

import { ThemeSwitch } from "./theme.js";

document.querySelector(".documents-head").append(ThemeSwitch());

const list = document.querySelector(".settings-trust");
const empty = document.querySelector(".settings-empty");
const readonly = document.querySelector(".settings-readonly");
const error = document.querySelector(".documents-error");

async function show() {
	const response = await fetch("/api/trust");
	if (!response.ok) {
		error.textContent = "Could not load your Trust.";
		return;
	}
	const { trusted, canChange } = await response.json();
	list.replaceChildren(
		...trusted.map((account) => {
			const item = Object.assign(document.createElement("li"), { textContent: account });
			if (canChange) {
				const remove = Object.assign(document.createElement("button"), { type: "button", textContent: "remove" });
				remove.addEventListener("click", async () => {
					const removed = await fetch(`/api/trust/${encodeURIComponent(account)}`, { method: "DELETE" });
					if (removed.ok) await show();
					else error.textContent = `Could not remove ${account}.`;
				});
				item.append(" ", remove);
			}
			return item;
		})
	);
	empty.hidden = trusted.length > 0;
	readonly.hidden = canChange;
}

await show();
