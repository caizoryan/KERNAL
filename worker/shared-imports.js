// A Component version's files import the app's own helpers by relative path (`../core/display.js`,
// `../shader/shader-gl.js`). Served under /modules/<id>/components/, such a path resolves to
// /modules/<id>/core/display.js: a URL of its own for every version, so a Board that held 16
// versions loaded `core/display.js` 13 times over, each a separate module and a separate request.
//
// sharedImports rewrites, in a version's JavaScript, each relative import that leaves the version's
// own files to the app's one URL for that file (/core/display.js), which every version then shares.
// An import of one of the version's own files is left as it is. The file at the old URL was already
// the app's own (component-versions.js serves it from the assets whatever the id), so what runs is the same.

// `from "…"`, `import "…"` and `import("…")` with a relative specifier.
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"'\n]*)\2/g;

// `text` is the file at `<base>/components/<path>`, `base` being /modules/<id>; `files` the version's paths.
export function sharedImports(text, { base, path, files }) {
	const own = `${base}/components/`;
	const here = new URL(`${own}${path}`, "http://version");
	return text.replace(SPECIFIER, (whole, lead, quote, specifier) => {
		const { pathname } = new URL(specifier, here);
		if (!pathname.startsWith(`${base}/`)) return whole; // above the version's folder: not a helper path, left alone
		if (pathname.startsWith(own) && pathname.slice(own.length) in files) return whole; // the version's own file
		return `${lead}${quote}${pathname.slice(base.length)}${quote}`;
	});
}
