// Runs `wrangler dev` for a test, as `npm run worker` does, on a free port (so tests in several
// checkouts can run at once), and stops it again.

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));

// A port nothing is listening on now.
export function freePort() {
	return new Promise((resolve, reject) => {
		const probe = createServer();
		probe.once("error", reject);
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address();
			probe.close(() => resolve(port));
		});
	});
}

// Starts `wrangler dev` persisting to `state`, with `vars` (name → value) given as --var. Resolves
// with { port, url, stop } once it is serving; `stop` ends it and everything it started.
export async function wranglerDev(state, { vars = {}, port } = {}) {
	port ??= await freePort();
	const url = `http://127.0.0.1:${port}`;
	const flags = Object.entries(vars).flatMap(([name, value]) => ["--var", `${name}:${value}`]);
	const child = spawn("npx", ["wrangler", "dev", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", state, "--inspector-port", "0", ...flags], { cwd: root, stdio: process.env.LP_WRANGLER_VERBOSE ? "inherit" : "ignore", detached: true });
	const stop = () =>
		new Promise((resolve) => {
			child.once("exit", resolve);
			try {
				process.kill(-child.pid, "SIGTERM");
			} catch {
				resolve();
			}
		});
	for (let tries = 0; tries < 300; tries++) {
		try {
			if ((await fetch(`${url}/api/health`)).ok) return { port, url, stop };
		} catch {}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	await stop();
	throw new Error("wrangler dev did not start");
}
