// A component folder download is a zip: checked with the system's unzip, not with our own reader.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zip } from "../library/zip.js";

const hasUnzip = (() => {
	try {
		execFileSync("unzip", ["-v"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();

test("a zip of text files unpacks to the same files", { skip: !hasUnzip }, async () => {
	const files = { "ribbon.js": "export default 1;\n", "lib/util.js": "é ünïcode ✓", "empty.txt": "" };
	const dir = await mkdtemp(join(tmpdir(), "zip-"));
	await writeFile(join(dir, "a.zip"), zip(files));
	execFileSync("unzip", ["-q", join(dir, "a.zip"), "-d", join(dir, "out")]);
	for (const [path, text] of Object.entries(files)) assert.equal(await readFile(join(dir, "out", path), "utf8"), text);
	assert.match(execFileSync("unzip", ["-t", join(dir, "a.zip")]).toString(), /No errors/);
});
