// Theme tokens are stable during gestures. Refresh only for root theme changes or stylesheet loads.
import { createSignal, onCleanup } from "solid-js";
export function tieTokenValues(style) {
 const number = (name, fallback) => { const value = parseFloat(style.getPropertyValue(name)); return Number.isFinite(value) ? value : fallback; };
 return { pitch: number("--tie-pitch", 6), width: number("--tie-width", 4), padding: number("--tie-padding", 6) };
}
export function tieTokens({ document = globalThis.document, computedStyle = getComputedStyle, Observer = MutationObserver } = {}) {
 const read = () => tieTokenValues(computedStyle(document.documentElement));
 const [tokens, setTokens] = createSignal(read(), { equals: (a, b) => a.pitch === b.pitch && a.width === b.width && a.padding === b.padding });
 const refresh = () => setTokens(read());
 const loaded = (event) => { if (event.target.tagName === "LINK") refresh(); };
 const observer = new Observer(refresh);
 observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
 document.addEventListener("load", loaded, true);
 onCleanup(() => { observer.disconnect(); document.removeEventListener("load", loaded, true); });
 return tokens;
}
