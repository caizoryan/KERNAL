// Writes worker/generated/components.json: the component files, listed as the Node server's
// /api/components lists them. The Worker cannot read directories, so wrangler runs this (see
// `build` in wrangler.jsonc) at start and whenever components/ changes.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { componentFiles } from "../server/component-files.js";

const repo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
await mkdir(repo("worker/generated"), { recursive: true });
await writeFile(repo("worker/generated/components.json"), JSON.stringify(await componentFiles(repo("components"))) + "\n");
