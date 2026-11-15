// A bar for someone on a Document they cannot edit: through an edit link while signed out it asks them
// to sign in (which brings them back here); with view alone it says so. Nothing in the local app: there
// the caller owns everything. Asks /api/documents/<id>/access (worker/sharing.js).

export async function linkBanner(id) {
	const summary = await fetch(`/api/documents/${encodeURIComponent(id)}/access`, { cache: "no-store" })
		.then((response) => (response.ok ? response.json() : null))
		.catch(() => null);
	if (!summary || summary.canEdit) return;
	const bar = Object.assign(document.createElement("div"), { className: "link-banner" });
	if (summary.link === "edit" && !summary.signedIn) {
		const next = encodeURIComponent(location.pathname + location.search);
		bar.append("You can view this Document. ", Object.assign(document.createElement("a"), { href: `/sign-in?next=${next}`, textContent: "Sign in to edit" }));
	} else bar.append("You have view access to this Document.");
	document.body.append(bar);
}
