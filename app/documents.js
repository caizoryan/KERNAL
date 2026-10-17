// The Documents page (/): lists the server's Documents and creates new ones.
// Opening a Document is navigation to /d/<name>, never a merge into an open one.

const list = document.querySelector("ul");
const form = document.querySelector("form");
const error = document.querySelector(".documents-error");

const open = (name) => (location.href = `/d/${encodeURIComponent(name)}`);

for (const name of await (await fetch("/api/documents")).json()) {
	const link = Object.assign(document.createElement("a"), { href: `/d/${encodeURIComponent(name)}`, textContent: name });
	const item = document.createElement("li");
	item.append(link);
	list.append(item);
}

form.addEventListener("submit", async (event) => {
	event.preventDefault();
	const name = new FormData(form).get("name");
	const response = await fetch("/api/documents", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ name }),
	});
	if (response.ok) open(name);
	else error.textContent = await response.text();
});
