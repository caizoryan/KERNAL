// One-command profiling run. Copies the chosen Documents to a temp dir (documents/ is never written),
// starts the app server from --repo against that copy, drives Chrome through profile2.mjs, prints the
// per-document summary, and stops the server.
//
//   node scripts/profiling/run.mjs [doc ...] [--repo <checkout>] [--port <n>] [--documents <dir>] [--out <dir>] [--cpuprofile]
//
// Defaults: docs wg-chain wg-third-doorway; repo = the checkout this script lives in; port 4290;
// documents = <this checkout>/documents; out = a temp dir. See README.md.
import { spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const self = resolve(here, "../..");
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 && !!args.splice(i, 1); };
const repo = resolve(opt("--repo", self));
const port = opt("--port", "4290");
const documents = resolve(opt("--documents", join(self, "documents")));
const keepProfiles = flag("--cpuprofile");
const output = opt("--out", null);
const docs = args.length ? args : ["wg-chain", "wg-third-doorway"];

const work = await mkdtemp(join(tmpdir(), "lp-profile-"));
const copy = join(work, "documents");
const out = resolve(output ?? join(work, "out"));
await mkdir(copy, { recursive: true });
await mkdir(out, { recursive: true });
for (const d of docs) await cp(join(documents, d), join(copy, d), { recursive: true });
console.error(`documents copied to ${copy}; results in ${out}; server from ${repo} on :${port}`);

const server = spawn("node", ["server/main.js"], { cwd: repo, env: { ...process.env, PORT: port, DOCUMENTS_DIR: copy }, stdio: ["ignore", "pipe", "inherit"] });
server.stdout.on("data", () => {});
const stop = () => { try { server.kill(); } catch {} };
process.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stop(); process.exit(130); });

for (let i = 0; ; i++) {
	try { if ((await fetch(`http://127.0.0.1:${port}/api/documents`)).ok) break; } catch {}
	if (i > 100) { stop(); throw new Error("server did not come up"); }
	await new Promise((r) => setTimeout(r, 100));
}

const code = await new Promise((resolveRun) => {
	const p = spawn("node", [join(here, "profile2.mjs"), ...docs], {
		cwd: here,
		env: { ...process.env, REPO: repo, PORT: port, DOCS_COPY: copy, OUTDIR: out, TAG: "run", ...(keepProfiles ? {} : { NOPROF: "1" }) },
		stdio: ["ignore", "inherit", "inherit"],
	});
	p.on("exit", resolveRun);
});
stop();
if (code !== 0) console.error(`profile2.mjs exited ${code}`);

const results = join(out, "results-run.json");
console.log(`\nrepo: ${repo}\n`);
await new Promise((r) => spawn("node", [join(here, "summary.mjs"), results, "--md"], { stdio: "inherit" }).on("exit", r));
console.log(`\nfull results: ${results}  (node scripts/profiling/table.mjs <file> for every interaction)`);
