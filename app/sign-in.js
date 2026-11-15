// The sign-in page (cloud only; /sign-in): an emailed link, GitHub or Google, then a username chosen
// once. Better Auth does the signing in (/api/auth/*); the Worker owns the username (/api/account).
// Everything ends by going to `next`, the page that sent the person here.

import { ThemeSwitch } from "./theme.js";

document.querySelector(".documents-head").append(ThemeSwitch());

const error = document.querySelector(".documents-error");
const step = (name) => {
	for (const section of document.querySelectorAll(".sign-in-step")) section.hidden = section.dataset.step !== name;
};

// Only a path on this site: never somewhere else.
const asked = new URLSearchParams(location.search).get("next") ?? "/";
const next = asked.startsWith("/") && !asked.startsWith("//") ? asked : "/";

const post = (path, body) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const fail = async (response) => (error.textContent = (await response.json().catch(() => null))?.message ?? (await response.text().catch(() => "")) ?? "that did not work");

const account = await fetch("/api/account");
if (account.ok && (await account.json()).username) location.replace(next);
else if (account.ok) step("username");
else {
	const methods = await (await fetch("/api/auth-methods")).json();
	for (const button of document.querySelectorAll(".sign-in-social")) button.hidden = !methods[button.dataset.provider];
	step("methods");
}

document.querySelector(".sign-in-email").addEventListener("submit", async (event) => {
	event.preventDefault();
	error.textContent = "";
	const email = new FormData(event.target).get("email");
	const response = await post("/api/auth/sign-in/magic-link", { email, callbackURL: next });
	if (!response.ok) return void (await fail(response));
	document.querySelector(".sign-in-address").textContent = email;
	step("sent");
	// With no email provider (development) the Worker hands the link back.
	const dev = await fetch(`/api/dev/last-link?email=${encodeURIComponent(email)}`);
	if (dev.ok) {
		document.querySelector(".sign-in-dev-link").href = (await dev.json()).url;
		document.querySelector(".sign-in-dev").hidden = false;
	}
});

for (const button of document.querySelectorAll(".sign-in-social")) {
	button.addEventListener("click", async () => {
		error.textContent = "";
		const response = await post("/api/auth/sign-in/social", { provider: button.dataset.provider, callbackURL: next });
		if (!response.ok) return void (await fail(response));
		location.href = (await response.json()).url;
	});
}

document.querySelector(".sign-in-username").addEventListener("submit", async (event) => {
	event.preventDefault();
	error.textContent = "";
	const response = await post("/api/account/username", { username: new FormData(event.target).get("username") });
	if (!response.ok) return void (error.textContent = await response.text());
	location.replace(next);
});
