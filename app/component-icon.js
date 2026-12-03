// Draw a component's versioned icon, with the bundled Core artwork for older versions.

import h from "solid-js/h";
import { createSignal } from "solid-js";
import { moduleUrl } from "./components.js";
import { el } from "./ui/el.js";

function iconUrl(name, version, icon) {
	if (typeof icon !== "string" || !icon.trim()) return null;
	if (icon.trimStart().startsWith("<svg")) return `data:image/svg+xml,${encodeURIComponent(icon)}`;
	if (!version) return null;
	const module = new URL(moduleUrl(version, name), location.origin);
	try {
		const url = new URL(icon, module);
		return url.origin === module.origin && url.pathname.startsWith(new URL("./", module).pathname) ? url.href : null;
	} catch {
		return null;
	}
}

export function ComponentIcon({ name, version = () => null, component = () => null, size }) {
	const [failed, setFailed] = createSignal([]);
	const short = () => (name() ?? "").split("/").at(-1);
	const source = () => {
		if (!short()) return null;
		const pinned = iconUrl(name(), version(), component()?.icon);
		const bundled = name()?.startsWith("core/") && /^[\w-]+$/.test(short()) ? `/components/core/${short()}/${short()}.svg` : null;
		return [pinned, bundled].find((url) => url && !failed().includes(url));
	};
	return el("span.node-icon", { style: size ? { width: `${size}px`, height: `${size}px` } : undefined }, () => {
		const url = source();
		return url ? h("img", { src: url, alt: "", "on:error": () => setFailed((urls) => [...urls, url]) }) : short()?.[0] ?? "?";
	});
}
