// Load DOM-free browser wiring against the actual vendored Solid client runtime in Node.
import { readFile } from "node:fs/promises";
const root = new URL("../../", import.meta.url);
export async function browserModule(path) {
 const file = new URL(path, root);
 let source = await readFile(file, "utf8");
 source = source.replace(/(["'])solid-js\1/g, JSON.stringify(new URL("vendor/solid/solid.js", root).href));
 source = source.replace(/(["'])\/core\/([^"']+)\1/g, (_, quote, name) => JSON.stringify(new URL(`core/${name}`, root).href));
 return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}
