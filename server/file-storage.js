// File-backed storage for one Document's room: a folder holding document.json (snapshot) and
// log.jsonl (Log). The layout is the one `documents/` has always had.

import { readFile, writeFile, appendFile, rename } from "node:fs/promises";
import { join } from "node:path";

export function createFileStorage(folder) {
	const snapshotPath = join(folder, "document.json");
	return {
		async load() {
			const snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
			return { snapshot, log: await readLog(join(folder, "log.jsonl")) };
		},
		appendLog: (entry) => appendFile(join(folder, "log.jsonl"), JSON.stringify(entry) + "\n"),
		// Written to a temporary file and renamed, so a crash never leaves a half-written snapshot.
		async saveSnapshot(snapshot) {
			await writeFile(snapshotPath + ".tmp", JSON.stringify(snapshot, null, "\t") + "\n");
			await rename(snapshotPath + ".tmp", snapshotPath);
		},
	};
}

async function readLog(path) {
	try {
		const text = await readFile(path, "utf8");
		return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
	} catch (error) {
		if (error.code === "ENOENT") return [];
		throw error;
	}
}
