import { readdir, readFile } from "node:fs/promises";

const groups = [
	["Getting started", [
		["/docs", "docs/overview.md", "A node-graph tool for making graphics, on your machine or in the cloud.", "Overview"],
		["/docs/principles", "docs/principles.md", "What the project is trying to make possible, and the rules that guide it."],
		["/docs/glossary", "GLOSSARY.md", "The language of Documents, graphs, and graphics.", "Glossary"],
		["/docs/features", "docs/features.md", "Everything the tool does today, apart from the components: the graph, the Board, editing, history, sharing, sync and agents.", "Features"],
	]],
	["Working with the graph", [
		["/docs/components", "docs/components.md", "How components pass values, marks, and handles through a graph."],
		["/docs/mcp", "docs/mcp.md", "How agents use MCP to read and edit a Document."],
	]],
	["Architecture", [
		["/docs/history", "docs/history.md", "How the architecture changed, decision by decision, from the first plan to today.", "How we got here"],
		["/docs/adr", null, "The decisions behind the system, in the order they were made.", "Decision records"],
		["/docs/autopsy-findings", "docs/autopsy-findings.md", "Codebase autopsy, deep-module abstractions, and clean-sheet rewrite blueprint.", "Autopsy & rewrite"],
	]],
	["Repository notes", [
		["/docs/agents/domain", "docs/agents/domain.md"],
		["/docs/agents/issue-tracker", "docs/agents/issue-tracker.md"],
		["/docs/agents/triage-labels", "docs/agents/triage-labels.md"],
	]],
	["Earlier references", [
		["/docs/how-it-works.html", null, "", "How it works"],
		["/docs/functions.html", null, "", "How functions work"],
		["/docs/icons.html", null, "", "Component icons"],
	]],
];

export async function readDocs(root = new URL("../", import.meta.url)) {
	const read = (path) => readFile(new URL(path, root), "utf8");
	const pages = await Promise.all(groups.flatMap(([section, items]) => items.map(
		async ([url, source, description = "", label]) => ({
			section, url, source, description, label,
			...(source ? split(await read(source)) : { title: label }),
		}),
	)));

	const files = await readdir(new URL("docs/adr/", root));
	const records = await Promise.all(files.filter((file) => /^\d{4}-.+\.md$/.test(file)).sort().map(async (file) => {
		const source = `docs/adr/${file}`;
		const id = file.slice(0, 4);
		return { section: "Architecture", url: `/docs/adr/${file.slice(0, -3)}`, source, id, ...split(await read(source)) };
	}));
	return { pages, records };
}

function split(markdown) {
	const front = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\s*\n/);
	const status = front?.[1].match(/^status:\s*(.+)$/im)?.[1].trim();
	const text = (front ? markdown.slice(front[0].length) : markdown).trim();
	const heading = text.match(/^# ([^\r\n]+)/);
	if (!heading) throw new Error("A docs page must start with a level-one heading");
	return { title: heading[1].trim(), status, body: text.slice(heading[0].length).trim() };
}
