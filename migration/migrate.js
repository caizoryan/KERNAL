// One-time migration: `node migration/migrate.js [path/to/old]` (default: ./old).
// Converts each kept old document into a Document folder under reference/, and runs the old app
// once (migration/capture.js) to store the marks it drew beside it, as old-marks.json.
// After this, the old format is never read again.

import { readFile, writeFile, mkdir, readdir, cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./convert.js";
import { captureOldMarks } from "./capture.js";
import { KEPT } from "./kept.js";

const old = resolve(process.argv[2] ?? "old");
const reference = fileURLToPath(new URL("../reference/", import.meta.url));

const components = {};
for (const file of (await readdir(new URL("../components/", import.meta.url))).filter((file) => file.endsWith(".js"))) {
	const component = await import(new URL(`../components/${file}`, import.meta.url));
	components[component.id] = component;
}

for (const name of KEPT) {
	const document = migrate(JSON.parse(await readFile(join(old, "fs", `${name}.json`), "utf8")), { components });
	await mkdir(join(reference, name), { recursive: true });
	await write(join(reference, name, "document.json"), { logPosition: 0, document });
}

// Preserve the image URLs already stored in the documents and captured marks, served from
// the app's own assets via the fixed /fs/images alias. The old tree remains read-only.
await cp(join(old, "fs/images"), fileURLToPath(new URL("../app/assets/images", import.meta.url)), { recursive: true });

const captured = await captureOldMarks(old, KEPT);
for (const name of KEPT) await write(join(reference, name, "old-marks.json"), captured[name]);

async function write(path, value) {
	await writeFile(path, JSON.stringify(value, null, "\t") + "\n");
}
