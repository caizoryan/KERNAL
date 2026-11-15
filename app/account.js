// The account settings page (/account, cloud only): list, create and revoke API keys.
// A new key is shown once; the server keeps only its hash.

import { ThemeSwitch } from "./theme.js";

document.querySelector(".documents-head").append(ThemeSwitch());
document.querySelector(".account-mcp").textContent = `${location.origin}/mcp`;

const list = document.querySelector(".account-keys");
const form = document.querySelector(".account-new");
const error = document.querySelector(".account-error");
const made = document.querySelector(".account-made");

const when = (iso) => (iso ? new Date(iso).toLocaleString() : "never");

async function show() {
	const response = await fetch("/api/keys");
	if (response.status === 401) return (location.href = `/sign-in?next=/account`);
	if (!response.ok) {
		error.textContent = response.status === 404 ? "API keys are for the cloud." : await response.text();
		return;
	}
	const keys = await response.json();
	list.replaceChildren(
		...keys.map((key) => {
			const item = document.createElement("li");
			item.append(Object.assign(document.createElement("strong"), { textContent: key.name }));
			item.append(Object.assign(document.createElement("code"), { textContent: ` ${key.prefix}…` }));
			item.append(Object.assign(document.createElement("small"), { textContent: ` made ${when(key.created)}, last used ${when(key.lastUsed)} ` }));
			const revoke = Object.assign(document.createElement("button"), { type: "button", textContent: "revoke", title: "this key stops working at once" });
			revoke.addEventListener("click", async () => {
				if (!confirm(`Revoke "${key.name}"? Anything using it stops working.`)) return;
				await fetch(`/api/keys/${key.id}`, { method: "DELETE" });
				made.hidden = true;
				show();
			});
			item.append(revoke);
			return item;
		}),
	);
	if (!keys.length) list.replaceChildren(Object.assign(document.createElement("li"), { textContent: "No keys yet." }));
}

form.addEventListener("submit", async (event) => {
	event.preventDefault();
	error.textContent = "";
	const response = await fetch("/api/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: new FormData(form).get("name") }) });
	if (!response.ok) {
		error.textContent = await response.text();
		return;
	}
	const { key } = await response.json();
	document.querySelector(".account-key").textContent = key;
	made.hidden = false;
	form.reset();
	show();
});

show();
