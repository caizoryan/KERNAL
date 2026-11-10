import { C, person, house, wings, head, heart, door, logo, G } from "./geo.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
const out = "/Users/aaryan/Downloads/projects/local-publisher/.scratch/brand-intersect/svg";
mkdirSync(out, { recursive: true });
const svg = (w, h, paths) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${paths.map(([d, f]) => `  <path d="${d}" fill="${f}"/>`).join("\n")}\n</svg>\n`;
// All on a 25-unit grid, diagonals 3:4. Viewboxes are tight to the shape.
writeFileSync(`${out}/person.svg`, svg(400, 450, [[person(200, 150), C.dk]]));
writeFileSync(`${out}/person-home.svg`, svg(400, 450, [[wings(200, 150) + head(200, 150), C.dk], [house(200, 150), C.pale], [door(200, 450), C.dk]]));
writeFileSync(`${out}/house.svg`, svg(200, 300, [[house(100, 0), C.dk]]));
writeFileSync(`${out}/heart.svg`, svg(400, 225, [[heart(200, 0), C.md]]));
writeFileSync(`${out}/logo.svg`, svg(800, 525, [[logo(0, 0, 800), C.dk]]));
writeFileSync(`${out}/doorway.svg`, svg(700, 450, [
  [person(200, 150), C.dk], [person(500, 150), C.gr],
  ["M300 150L400 150L350 187.5Z", C.cream],
  ["M300 225L350 187.5L400 225L400 450L300 450Z", C.lt]]));
console.log("written");
