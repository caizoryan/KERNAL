// Component code runs in the browser after Trust (ADR 0023), never in the Worker.
// The generated catalog describes the shipped Core files; other versions can declare their
// field names with static object exports, which can be read without running the module.
import { parse } from "acorn";
import catalog from "./generated/component-catalog.json";
import coreBundle from "./generated/core-bundle.json";
import { mainFile, versionStore } from "./component-versions.js";

const builtIn = new Map(catalog.components.map((spec) => [spec.id, spec]));
const keys = (object) => new Set(Object.keys(object ?? {}));
const coreShape = (component, core) => ({
	component, fields: keys(core.schema), inputs: core.inputs === "ANY" ? "ANY" : typeof core.inputs === "string" ? null : keys(core.inputs),
});

export async function historyComponentShape(env, document, name) {
	if (typeof name !== "string") return null;
	const component = !name.includes("/") && Object.hasOwn(document.components ?? {}, `core/${name}`) ? `core/${name}` : name;
	const held = document.components?.[component];
	const coreName = component.startsWith("core/") ? component.slice(5) : !component.includes("/") ? component : null;
	const core = builtIn.get(coreName);
	if (!held) return core ? coreShape(component, core) : null;

	const store = versionStore(env);
	const version = await store.version(held);
	if (!version || version.component !== component) return null;
	const hashes = core && coreBundle.hashed[coreName];
	if (hashes && Object.keys(version.files).length === Object.keys(hashes).length && Object.entries(hashes).every(([path, hash]) => version.files[path] === hash)) {
		return coreShape(component, core);
	}
	const main = mainFile(component, version.files);
	const source = main && await store.file(held, main);
	if (!source) return null;
	return { component, ...declaredShape(source) };
}

function declaredShape(source) {
	let ast;
	try {
		ast = parse(source, { ecmaVersion: "latest", sourceType: "module" });
	} catch {
		return { fields: null, inputs: null };
	}
	const constants = new Map();
	const exports = new Map();
	let reexports = false;
	for (const statement of ast.body) {
		const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
		if (declaration?.type === "VariableDeclaration") {
			for (const binding of declaration.declarations) {
				if (binding.id.type !== "Identifier") continue;
				if (declaration.kind === "const") constants.set(binding.id.name, binding.init);
				if (statement !== declaration) exports.set(binding.id.name, binding.id.name);
			}
		}
		if (statement.type === "ExportAllDeclaration") reexports = true;
		if (statement.type === "ExportNamedDeclaration") {
			for (const { local, exported } of statement.specifiers) exports.set(exported.name ?? exported.value, statement.source ? null : local.name);
			if (declaration?.id) exports.set(declaration.id.name, null);
		}
	}

	let budget = 10_000;
	function read(node, seen, depth) {
		if (!node || depth > 32 || --budget < 0) return null;
		if (node.type === "Literal" && node.value === "ANY") return "ANY";
		if (node.type === "Identifier") {
			if (seen.has(node.name)) return null;
			return read(constants.get(node.name), new Set([...seen, node.name]), depth + 1);
		}
		if (node.type !== "ObjectExpression") return null;
		const fields = new Set();
		for (const property of node.properties) {
			if (--budget < 0) return null;
			if (property.type === "SpreadElement") {
				const spread = read(property.argument, seen, depth + 1);
				if (!(spread instanceof Set)) return null;
				for (const field of spread) fields.add(field);
			} else if (!property.computed && property.key.type === "Identifier") fields.add(property.key.name);
			else if (property.key.type === "Literal") fields.add(String(property.key.value));
			else return null;
		}
		return fields;
	}
	const shape = (name) => exports.has(name) ? read(constants.get(exports.get(name)), new Set([exports.get(name)]), 0) : reexports ? null : new Set();
	const fields = shape("schema");
	return { fields: fields instanceof Set ? fields : null, inputs: shape("inputs") };
}
