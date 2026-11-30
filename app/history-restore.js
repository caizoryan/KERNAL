export async function requestHistoryRestore(request, documentId, body, shown, readSchema) {
	const path = `/api/documents/${encodeURIComponent(documentId)}/restore-history`;
	const post = (value) => request(path, {
		method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value),
	});
	let response = await post(body);
	if (body.node !== undefined && readSchema && response.status === 422 && response.headers.get("X-History-Schema-Required") === "1") {
		const schema = await readSchema(shown?.nodes?.[body.node]?.component);
		response = await post({ ...body, schema });
	}
	if (!response.ok) throw Object.assign(new Error((await response.text()).trim() || `Request failed (${response.status}).`), { status: response.status });
	return response.json();
}

export async function readHeldRestoreSchema(held, name, { trustGate, versionLoader }) {
	const component = typeof name === "string" && !name.includes("/") && Object.hasOwn(held, `core/${name}`) ? `core/${name}` : name;
	const version = typeof component === "string" && Object.hasOwn(held, component) ? held[component] : null;
	if (!version) throw new Error("The live Document has no held version for that component.");
	const authors = await versionLoader.makers([version]);
	if (!authors[version]) throw new Error(`Could not find who made the held version of ${component}.`);
	const { run, declined } = await trustGate.decide({ held: { [component]: version }, authors });
	if (declined[component]) throw new Error(`Restore needs the Schema of ${component}, made by ${declined[component].account}, whom you have not trusted.`);
	const { components, failures } = await versionLoader.load(run);
	if (!components[component]) throw new Error(failures[component] ?? `Could not load the held version of ${component}.`);
	const { schema, inputs } = components[component];
	const keys = (declaration = {}) => {
		if (!declaration || typeof declaration !== "object" || Array.isArray(declaration)) throw new Error(`Could not read the Schema of ${component}.`);
		return Object.keys(declaration);
	};
	return { component, version, fields: keys(schema), inputs: inputs === "ANY" ? inputs : keys(inputs) };
}
