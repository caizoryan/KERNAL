// Publishes Core's versions right after a deploy, out of any person's request: the first request to a new
// Worker version does it (worker/component-versions.js), and it is heavy, so the deploy makes it
// instead. A publish that hits the CPU limit part-way is resumed by the next request, so this asks a few
// times. Usage: node scripts/warm-core.js <base url>
const base = process.argv[2];
if (!base) throw new Error("usage: node scripts/warm-core.js <base url>");
for (let attempt = 1; attempt <= 6; attempt++) {
	const response = await fetch(new URL("/api/component-versions", base)).catch((error) => ({ ok: false, status: String(error.message) }));
	if (response.ok) {
		console.log(`Core versions published (request ${attempt})`);
		process.exit(0);
	}
	console.warn(`warm-up request ${attempt}: ${response.status}`);
	await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
}
console.error("Core versions were not published: the first request to the Worker will do it");
process.exit(1);
