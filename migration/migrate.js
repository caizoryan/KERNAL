// One-time migration: `node migration/migrate.js [path/to/old]` (default: ./old).
// Converts each kept old document into a Document folder under reference/, and runs the old app
// once (migration/capture.js) to store the marks it drew beside it, as old-marks.json.
// After this, the old format is never read again.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./convert.js";
import { captureOldMarks } from "./capture.js";
import { KEPT } from "./kept.js";

const old = resolve(process.argv[2] ?? "old");
const reference = fileURLToPath(new URL("../reference/", import.meta.url));

for (const name of KEPT) {
	const document = migrate(JSON.parse(await readFile(join(old, "fs", `${name}.json`), "utf8")));
	await mkdir(join(reference, name), { recursive: true });
	await write(join(reference, name, "document.json"), { logPosition: 0, document });
}

const captured = await captureOldMarks(old, KEPT);
for (const name of KEPT) await write(join(reference, name, "old-marks.json"), captured[name]);

async function write(path, value) {
	await writeFile(path, JSON.stringify(value, null, "\t") + "\n");
}
