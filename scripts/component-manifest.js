// Writes what the Worker cannot read for itself into worker/generated/ (gitignored): wrangler runs
// this (see `build` in wrangler.jsonc) at start and whenever components/ changes.
//   components.json         the component files, listed as the Node server's /api/components lists them
//   component-catalog.json  each component's id, schema, inputs and outputs, as `list_components` answers
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { componentFiles } from "../server/component-files.js";
import { readComponents } from "../server/agent-tools.js";

const repo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
await mkdir(repo("worker/generated"), { recursive: true });
await writeFile(repo("worker/generated/components.json"), JSON.stringify(await componentFiles(repo("components"))) + "\n");
await writeFile(repo("worker/generated/component-catalog.json"), JSON.stringify(await readComponents(repo("components"))) + "\n");
