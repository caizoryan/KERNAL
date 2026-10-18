// A component exports its Display (the UI on its node's body) as `display`. Display code is
// DOM and Solid, which only exist in the browser, while component modules are also imported by
// the server and tests. This loads a Display module in the browser and gives `undefined`
// elsewhere, so a component can write
//   export const display = await loadDisplay(() => import("../app/displays/slider.js"), "SliderDisplay");
// A Display is called with { data, result, edit, editFields, view, setView } and returns an element.
export async function loadDisplay(load, name) {
	if (typeof document === "undefined") return undefined;
	return (await load())[name];
}
