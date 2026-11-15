// The Inspector's font Control, for string fields declaring `control: "font"`: a text input that
// filters a list of font families, each shown in its own face. The list is the generic families,
// the faces the editor declares (@font-face) and every family the server offers (GET /api/fonts, fetched once): the machine's installed
// fonts from the Node server, a fixed list served from R2 from the Worker (declared by /fonts.css). Typing any value and pressing enter still sets it as typed, so
// stacks like "Cera, sans-serif" stay possible.

import h from "solid-js/h";
import { For, createSignal } from "solid-js";

const GENERIC = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"];
const LIMIT = 200;

const [families, setFamilies] = createSignal(declared());
let fetched = false;

// The families @font-face declares, beside the generics.
function declared() {
	const faces = [...(globalThis.document?.fonts ?? [])].map((face) => face.family.replace(/^["']|["']$/g, ""));
	return [...new Set([...GENERIC, ...faces])];
}

// Installed families, once per page, when the first font Control is built. A failed request leaves
// the declared list.
async function fetchInstalled() {
	if (fetched) return;
	fetched = true;
	try {
		const installed = await (await fetch("/api/fonts")).json();
		setFamilies([...new Set([...declared(), ...installed])]);
	} catch {
		// Server unreachable: keep the declared families.
	}
}

export function fontControl(_field, value, edit) {
	fetchInstalled();
	const [query, setQuery] = createSignal(null);
	const [open, setOpen] = createSignal(false);
	const [active, setActive] = createSignal(0);
	const matches = () => {
		const text = (query() ?? "").trim().toLowerCase();
		return families().filter((family) => family.toLowerCase().includes(text)).slice(0, LIMIT);
	};
	const pick = (family) => {
		setOpen(false);
		setQuery(null);
		if (family != null && family !== value()) edit(family);
	};
	let list;
	const reveal = () => list?.children[active()]?.scrollIntoView({ block: "nearest" });

	return h(
		"div.font-picker",
		h("input.font-search", {
			type: "text",
			spellcheck: false,
			value: () => query() ?? value() ?? "",
			style: () => ({ "font-family": query() == null ? value() : undefined }),
			onFocus: (event) => {
				event.target.select();
				setQuery("");
				setActive(0);
				setOpen(true);
			},
			onInput: (event) => {
				setQuery(event.target.value);
				setActive(0);
			},
			onKeyDown: (event) => {
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const step = event.key === "ArrowDown" ? 1 : -1;
					setActive(Math.max(0, Math.min(matches().length - 1, active() + step)));
					reveal();
				} else if (event.key === "Enter") {
					// The highlighted family, or the text as typed when nothing matches it.
					pick(matches()[active()] ?? (query()?.trim() || null));
					event.target.blur();
				} else if (event.key === "Escape") {
					setQuery(null);
					event.target.blur();
				}
			},
			onBlur: () => (setOpen(false), setQuery(null)),
		}),
		h(
			"ul.font-list",
			{ ref: (element) => (list = element), hidden: () => !open() },
			h(For, { each: matches, fallback: h("li.font-empty", "No match; enter sets it as typed") }, (family, index) =>
				h(
					"li.font-option",
					{
						style: { "font-family": GENERIC.includes(family) ? family : `"${family}"` },
						classList: () => ({ active: index() === active(), current: family === value() }),
						// Pointerdown, not click: the input's blur would close the list first.
						onPointerDown: (event) => (event.preventDefault(), pick(family)),
						onPointerEnter: () => setActive(index()),
					},
					family
				)
			)
		)
	);
}
