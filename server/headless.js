// One lazy Playwright browser, with an ordinary app client for each requested Document.
// Nothing here evaluates a graph. The same websocket request path serves every viewer.
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export function createHeadless({ origin }) {
	let launching = null;
	let closed = false;
	const pages = new Map();
	const browser = () =>
		(launching ??= (async () => {
			if (closed) throw new Error("headless browser service is closed");
			const options = { headless: true };
			if (process.env.CHROME_PATH) options.executablePath = process.env.CHROME_PATH;
			let instance;
			try {
				instance = await chromium.launch(options);
			} catch (error) {
				if (process.env.CHROME_PATH) throw error;
				// A local Chrome install can be used without downloading another browser.
				try {
					instance = await chromium.launch({ ...options, channel: "chrome" });
				} catch {
					throw new Error(`Cannot launch a headless browser. Run npx playwright install chromium or set CHROME_PATH. ${error.message}`);
				}
			}
			if (closed) {
				await instance.close();
				throw new Error("headless browser service is closed");
			}
			instance.on("disconnected", () => {
				launching = null;
				pages.clear();
			});
			return instance;
		})().catch((error) => {
			launching = null;
			throw error;
		}));
	return {
		async ensure(name, view) {
			if (closed) throw new Error("headless browser service is closed");
			let entry = pages.get(name);
			if (!entry) {
				entry = (async () => {
					const instance = await browser();
					if (closed) throw new Error("headless browser service is closed");
					const page = await instance.newPage({ viewport: view?.viewport ?? { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
					const viewer = `headless-${randomUUID()}`;
					try {
						await page.goto(`${origin()}/d/${encodeURIComponent(name)}?headless=${viewer}`);
						await page.waitForFunction(() => window.__publisherReady === true, {}, { timeout: 20000 });
						page.on("close", () => pages.delete(name));
						return { page, viewer };
					} catch (error) {
						await page.close();
						throw error;
					}
				})().catch((error) => {
					pages.delete(name);
					throw error;
				});
				pages.set(name, entry);
			}
			const client = await entry;
			const viewport = view?.viewport ?? { width: 1600, height: 1000 };
			if (JSON.stringify(client.page.viewportSize()) !== JSON.stringify(viewport)) await client.page.setViewportSize(viewport);
			await client.page.evaluate((view) => window.__publisherSetView(view), view ?? null);
			return client.viewer;
		},
		async close() {
			closed = true;
			pages.clear();
			const pending = launching;
			if (pending) {
				const instance = await pending.catch(() => null);
				if (instance) await instance.close();
			}
		},
	};
}
