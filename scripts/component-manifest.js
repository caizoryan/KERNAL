// Writes what the Worker cannot read for itself into worker/generated/ (gitignored): wrangler runs
// this (see `build` in wrangler.jsonc) at start and when components/ or docs/ changes.
//   docs.json               the manual's Markdown pages and decision records
//   components.json         the component files, listed for /api/components
//   component-catalog.json  each component's id, schema, inputs and outputs, as `list_components` answers
//   core-bundle.json        { bundle, hashed }: the hashes of core-files.json, so a Worker need not hash it to compare with heads/core
//   core-files.json         every component's files, { name: { path: text } }: Core, published as versions at start
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { coreHashes } from "../library/version-store.js";
import { componentFiles, readComponents, readCoreFiles } from "./component-files.js";
import { readDocs } from "./docs-manifest.js";

const repo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
await mkdir(repo("worker/generated"), { recursive: true });
await writeFile(repo("worker/generated/docs.json"), JSON.stringify(await readDocs()) + "\n");
await writeFile(repo("worker/generated/components.json"), JSON.stringify(await componentFiles(repo("components"))) + "\n");
await writeFile(repo("worker/generated/component-catalog.json"), JSON.stringify(await readComponents(repo("components"))) + "\n");
const core = await readCoreFiles(repo("components"));
await writeFile(repo("worker/generated/core-files.json"), JSON.stringify(core) + "\n");
await writeFile(repo("worker/generated/core-bundle.json"), JSON.stringify(await coreHashes(core)) + "\n");
