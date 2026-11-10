// node shots.mjs <doc> <out.png> <frame ids...> — screenshots frames and tiles them in one PNG.
import { call } from "./lp.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("/Users/aaryan/Downloads/projects/local-publisher/package.json");
const { chromium } = require("playwright");
const [doc, out, ...ids] = process.argv.slice(2);
const imgs = [];
for (const node of ids) {
  try {
    const r = await call("screenshot", { document: doc, target: "frame", node });
    const img = r.content.find((c) => c.type === "image");
    imgs.push({ node, src: `data:${img.mimeType};base64,${img.data}` });
  } catch (e) { imgs.push({ node, err: String(e).slice(0, 200) }); }
}
const cols = Number(process.env.COLS ?? 4);
const html = `<body style="margin:0;background:#888;font:12px monospace;display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:8px;width:${cols*420}px">${imgs.map((i) => `<div><div>${i.node}</div>${i.src ? `<img src="${i.src}" style="width:100%;display:block">` : `<pre>${i.err}</pre>`}</div>`).join("")}</body>`;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: cols * 420 + 16, height: 400 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.waitForTimeout(300);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log("ok", out);
