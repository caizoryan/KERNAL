// Loads every component module the server lists. A file that fails to load is skipped;
// Evaluation then marks its nodes as errored ("unknown component").

export async function loadComponents() {
	const files = await (await fetch("/api/components")).json();
	const loaded = await Promise.allSettled(files.map((file) => import(`/components/${file}`)));
	const components = {};
	loaded.forEach((result, i) => {
		if (result.status === "fulfilled") components[result.value.id] = result.value;
		else console.error(`component ${files[i]} failed to load:`, result.reason);
	});
	return components;
}
