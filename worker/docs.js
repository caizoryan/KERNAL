import MarkdownIt from "../vendor/markdown-it/markdown-it.js";

const repo = "https://github.com/caizoryan/KERNAL";
const md = MarkdownIt({ html: false });
const escape = md.utils.escapeHtml;
const titleText = (title) => title.replace(/`/g, "");
const slug = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
const icons = {
	previous: '<path d="m10 4-4 4 4 4"/>',
	next: '<path d="m6 4 4 4-4 4"/>',
	contents: '<path d="M2 5h4m4 0h4M2 11h8m4 0h1"/><circle cx="8" cy="5" r="2"/><circle cx="12" cy="11" r="2"/>',
	menu: '<path d="M2 4h12M2 8h12M2 12h12"/>',
};
const icon = (name) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true">${icons[name]}</svg>`;

md.core.ruler.push("docs_references", (state) => {
	for (const token of state.tokens) {
		if (!token.children) continue;
		let inLink = false;
		for (const child of token.children) {
			if (child.type === "link_open") inLink = true;
			if (child.type === "link_close") inLink = false;
			if (child.type === "text" && !inLink) child.meta = { references: true };
		}
	}
});

md.renderer.rules.text = (tokens, index, _options, env) => {
	const token = tokens[index];
	const text = escape(token.content);
	return token.meta?.references ? text.replace(/\bADR[ -](\d{4})\b/g, (label, id) => {
		const record = env.byId.get(id);
		return record ? `<a href="${record.url}">${label}</a>` : label;
	}) : text;
};

md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
	const token = tokens[index];
	const href = token.attrGet("href");
	if (href && !href.startsWith("#")) {
		const target = new URL(href, `https://docs.invalid/${env.page.source ?? "docs/overview.md"}`);
		if (target.origin === "https://docs.invalid") {
			const url = env.bySource.get(target.pathname) ?? target.pathname.replace(/^\/docs\/adr\/$/, "/docs/adr");
			token.attrSet("href", url + target.search + target.hash);
		}
	}
	return renderer.renderToken(tokens, index, options);
};

function renderBody(page, env) {
	const tokens = md.parse(page.body, env);
	const sections = [];
	const ids = new Set(["top", "article", "chapters", "contents"]);
	function uniqueId(label) {
		const base = slug(label) || "section";
		let id = base;
		for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
		ids.add(id);
		return id;
	}
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.type === "heading_open") {
			const label = titleText(tokens[i + 1].content);
			const id = uniqueId(label);
			token.attrSet("id", id);
			token.attrSet("tabindex", "-1");
			sections.push({ label, id, sub: token.tag !== "h2" });
		}
		if (page.url === "/docs/glossary" && token.type === "paragraph_open") {
			const term = tokens[i + 1].content.match(/^\*\*([^*]+)\*\*:/)?.[1];
			if (term) token.attrSet("id", uniqueId(term));
		}
	}
	const words = tokens.filter((token) => token.type === "inline")
		.flatMap((token) => token.children.filter((child) => ["text", "code_inline"].includes(child.type)))
		.reduce((count, token) => count + (token.content.match(/\S+/g)?.length ?? 0), 0);
	return { html: md.renderer.render(tokens, md.options, env), sections, words };
}

function decisionIndex(records) {
	return `<label class="record-filter" hidden>Filter decisions <input type="search" placeholder="Number, title, or status"></label>
		<ol class="record-list" aria-label="Architecture decision records">${records.map((record) =>
			`<li><a href="${record.url}"><span class="record-id">${record.id}</span><span>${escape(titleText(record.title))}</span></a>${record.status ? `<small>${escape(record.status.split(" by ")[0])}</small>` : ""}</li>`).join("")}</ol>
		<p class="no-records" role="status" hidden>No decisions match.</p>`;
}

function navigation(pages, records, page) {
	const groups = Map.groupBy(pages, (item) => item.section);
	const links = (items) => `<ul>${items.map((item) =>
		`<li><a href="${item.url}"${item === page ? ' aria-current="page"' : ""}>${item.id ? `<span class="nav-id">${item.id}</span> ` : ""}${escape(item.label ?? titleText(item.title))}</a></li>`).join("")}</ul>`;
	return [...groups].map(([name, items], i) => {
		const disclosure = name === "Architecture"
			? `<details class="adr-chapters"${page.section === name ? " open" : ""}><summary>All ${records.length} decisions</summary>${links(records.toReversed())}</details>`
			: "";
		return `<section class="chapter-group"><h2>${i + 1}. ${escape(name)}</h2>${links(items)}${disclosure}</section>`;
	}).join("");
}

function step(item, direction, footer = false) {
	const label = direction === "previous" ? "Previous" : "Next";
	const title = item && escape(item.label ?? titleText(item.title));
	if (footer) return item ? `<a class="step-${direction}" href="${item.url}"><small>${label}</small><span>${title}</span></a>` : "";
	return item ? `<a href="${item.url}" aria-label="${label}: ${title}" title="${label}: ${title}">${icon(direction)}</a>`
		: `<span aria-hidden="true">${icon(direction)}</span>`;
}

export function docsRoute(request, catalog) {
	const url = new URL(request.url);
	const path = url.pathname.replace(/\/$/, "");
	if (path !== "/docs" && !path.startsWith("/docs/") && path !== "/GLOSSARY.md") return null;
	if (request.method !== "GET" && request.method !== "HEAD") return null;

	const { pages, records } = catalog;
	const readable = [...pages.filter((page) => !page.url.endsWith(".html")), ...records];
	const bySource = new Map(readable.filter((page) => page.source).map((page) => [`/${page.source}`, page.url]));
	const canonical = bySource.get(path) ?? path;
	const page = readable.find((item) => item.url === canonical);
	if (!page) return null;
	if (url.pathname !== canonical) {
		url.pathname = canonical;
		return Response.redirect(url, 308);
	}

	const byId = new Map(records.map((record) => [record.id, record]));
	const env = { page, bySource, byId };
	const isIndex = page.url === "/docs/adr";
	const isOverview = page.url === "/docs";
	const isGlossary = page.url === "/docs/glossary";
	const { html, words, sections } = isIndex ? { html: decisionIndex(records), sections: [] } : renderBody(page, env);
	const readingOrder = pages.filter((item) => !item.url.endsWith(".html")).flatMap((item) => item.url === "/docs/adr" ? [item, ...records] : [item]);
	const position = readingOrder.indexOf(page);
	const previous = readingOrder[position - 1];
	const next = readingOrder[position + 1];
	const label = page.id ? `ADR ${page.id}` : page.label ?? titleText(page.title);
	const title = isGlossary ? "Glossary" : page.title;
	const status = page.status ? `<p class="status">${md.renderInline(page.status, env)}</p>` : "";
	const source = page.source ? `${repo}/blob/main/${page.source}` : `${repo}/tree/main/docs/adr`;
	const metadata = [page.id ? `ADR ${page.id}` : isIndex ? `${records.length} records` : `${words.toLocaleString("en-US")} words`, isOverview ? "Project manual" : page.section];
	const description = escape(page.description || titleText(title));
	const contents = sections.length ? `<details class="contents" id="contents"><summary title="On this page">${icon("contents")}<span>Contents</span></summary>
		<nav aria-label="On this page"><p>On this page</p><ul>${sections.map(({ label, id, sub }) => `<li${sub ? ' class="subsection"' : ""}><a href="#${id}">${escape(label)}</a></li>`).join("")}</ul></nav></details>` : "";

	return new Response(request.method === "HEAD" ? null : `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${description}">
<title>${escape(isOverview ? "Local Publisher — Project manual" : `${titleText(title)} — Local Publisher`)}</title>
<link rel="stylesheet" href="/app/docs/reader.css">
<script type="module" src="/app/docs/reader.js"></script>
</head>
<body>
<a class="skip" href="#article">Skip to content</a>
<aside class="sidebar" id="chapters">
	<a class="wordmark" href="/docs">Local Publisher</a>
	<nav class="chapters" aria-label="Manual chapters">${navigation(pages, records, page)}</nav>
	<div class="sidebar-footer"><a href="/">Open app ↗</a><a href="${repo}">Repository ↗</a></div>
</aside>
<div class="reading-pane" id="top">
	<header class="toolbar">
		<button class="menu" type="button" aria-controls="chapters" aria-expanded="false" hidden>${icon("menu")}<span>Chapters</span></button>
		<nav class="arrows" aria-label="Previous and next pages">${step(previous, "previous")}${step(next, "next")}</nav>
		<div class="breadcrumb"><span>${escape(page.section)}</span><span aria-hidden="true">/</span><b>${escape(label)}</b></div>
		${contents}
	</header>
	<main class="paper" id="article" tabindex="-1">
		<article>
			<header class="lead">
				<p class="metadata"><span>${metadata[0]}</span><span>${escape(metadata[1])}</span></p>
				<h1>${md.renderInline(isOverview ? `${title}.` : title, env)}</h1>
				${page.description ? `<p class="deck">${escape(page.description)}</p>` : ""}
				${status}
				<div class="divider" aria-hidden="true">-----</div>
			</header>
			${isOverview ? `<figure class="diagram"><img src="/app/docs/diagram.svg" width="760" height="232" alt="The Board sends edits to the Worker, which stores the Document. The browser evaluates the graph into marks and renders the output back to the Board."></figure>` : ""}
			<div class="prose">${html}</div>
		</article>
		<footer class="paper-footer">
			<div class="footer-links"><a href="${source}">View source ↗</a><a href="#top">Back to top ↑</a></div>
			<nav class="page-turn" aria-label="Continue reading">${step(previous, "previous", true)}${step(next, "next", true)}</nav>
		</footer>
	</main>
</div>
<div class="ruler" aria-hidden="true"><span class="ruler-label">0.00</span></div>
</body>
</html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}
