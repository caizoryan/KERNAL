// The colour theme: swatches that set `data-theme` on <html>, which tokens.css answers by
// re-mixing the surface colours. Black is the default. The choice is remembered per browser,
// and applied as this module loads, so a page opens in its theme without a flash of black.
// Plain DOM, no Solid: the Documents page loads this too, and it has no import map.

export const THEMES = ["black", "blue", "green", "mustard", "sheet", "tile", "tile-dark", "carbon", "chalk"];
const KEY = "theme";
const root = globalThis.document.documentElement;

const saved = () => {
	try {
		const theme = localStorage.getItem(KEY);
		return THEMES.includes(theme) ? theme : "black";
	} catch {
		return "black"; // storage blocked: the default theme
	}
};

root.dataset.theme = saved();

export const current = () => root.dataset.theme;

export function choose(theme) {
	root.dataset.theme = theme;
	for (const swatch of globalThis.document.querySelectorAll(".theme-swatch")) {
		swatch.setAttribute("aria-checked", String(swatch.dataset.swatch === theme));
	}
	try {
		localStorage.setItem(KEY, theme);
	} catch {
		// Not remembered: private windows and blocked site data.
	}
}

// The swatches, one button per theme, each filled with its theme's colour token.
export function ThemeSwitch() {
	const group = globalThis.document.createElement("div");
	group.className = "theme-switch";
	group.setAttribute("role", "radiogroup");
	group.setAttribute("aria-label", "Colour theme");
	for (const theme of THEMES) {
		const swatch = globalThis.document.createElement("button");
		swatch.type = "button";
		swatch.className = "theme-swatch";
		swatch.dataset.swatch = theme;
		swatch.title = `${theme[0].toUpperCase()}${theme.slice(1)} theme`;
		swatch.setAttribute("role", "radio");
		swatch.setAttribute("aria-checked", String(theme === current()));
		swatch.style.setProperty("--swatch", `var(--theme-${theme})`);
		swatch.addEventListener("click", () => choose(theme));
		group.append(swatch);
	}
	return group;
}
