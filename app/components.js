// Loads every component module the server finds in the components folder, fresh on each page
// load. A file that fails to load is reported in `failures`, keyed by its file name without
// folders or extension (the component id by convention); Evaluation marks that component's nodes as errored with it.

export async function loadComponents(version = "") {
	const files = await (await fetch("/api/components")).json();
	const loaded = await Promise.allSettled(
		files.map((file) => import(version ? `/modules/${encodeURIComponent(version)}/components/${file}` : `/components/${file}`))
	);
	const components = {};
	const failures = {};
	loaded.forEach((result, i) => {
		if (result.status === "fulfilled") components[result.value.id] = result.value;
		else failures[files[i].replace(/^.*\//, "").replace(/\.js$/, "")] = `${files[i]} failed to load: ${result.reason?.message ?? result.reason}`;
	});
	return { components, failures };
}
