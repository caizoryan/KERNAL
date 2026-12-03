// A component's manifest: what the engine needs to know about it without running its code
// ({ schema, inputs, outputs, handles, time }). Whoever imports a component module (the Core
// build script, a browser publishing a Draft) takes it with `manifestOf`; the server checks it
// with `checkManifest` and never parses component code.

import { offersHandles } from "./handles.js";

const MAX_MANIFEST = 64_000; // characters of JSON
const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// The manifest of an imported component module: its `schema`, `inputs` and `outputs` exports, whether it
// exports `handles` (Handle editing) and whether it is `time`-driven.
export function manifestOf(module) {
	return {
		schema: module.schema ?? {},
		inputs: module.inputs ?? {},
		outputs: module.outputs ?? {},
		handles: offersHandles(module),
		time: Boolean(module.time),
	};
}

// Throws unless `manifest` is a manifest as `manifestOf` makes it and is plain JSON; returns it.
export function checkManifest(manifest) {
	if (!isPlain(manifest)) throw new Error("a manifest is an object");
	for (const key of ["schema", "inputs", "outputs"]) if (!isPlain(manifest[key])) throw new Error(`manifest.${key} must be an object`);
	for (const key of ["handles", "time"]) if (typeof manifest[key] !== "boolean") throw new Error(`manifest.${key} must be true or false`);
	if (Object.keys(manifest).length !== 5) throw new Error("a manifest holds schema, inputs, outputs, handles and time only");
	let json;
	try {
		json = JSON.stringify(manifest);
	} catch {
		throw new Error("a manifest must be plain JSON");
	}
	if (json.length > MAX_MANIFEST) throw new Error("a manifest is too large");
	return manifest;
}
