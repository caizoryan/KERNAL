// What the `@` and `#` menus in an Expression offer: every `@node.output` and `#node.field` in the Document, as
// <ui-trigger-menu> items. The menu filters them as the person types. Pure; used by app/inspector.js.

import { formatReference } from "../../engine/index.js";
import { portsOf } from "../board/layout.js";

// Items for trigger `char` ("@" outputs, "#" fields) over the Document's nodes, in node order, leaving out `except` (the
// node being edited, which can't read itself): [{ value, label, keywords }]. `label` is the text inserted after the char.
export function referenceItems(document, components, char, except) {
	return Object.entries(document?.nodes ?? {}).flatMap(([id, node]) => {
		if (id === except) return [];
		const ports = portsOf(components?.[node.component], undefined, node.data);
		return (char === "@" ? ports.outputs : ports.inputs).map((port) => {
			const label = formatReference(char === "@" ? { node: id, output: port.name } : { node: id, field: port.name }).slice(1);
			return { value: label, label, keywords: [id, port.name, node.component] };
		});
	});
}
