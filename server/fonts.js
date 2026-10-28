// The font families installed on this machine, for the Inspector's font Control (GET /api/fonts).
// Read from the font files themselves, with no system tool: each OpenType or TrueType file (or
// collection) is opened and only its table directory and `name` table are read. A family is the
// typographic family name (name ID 16) when a face has one, else its family name (ID 1), which is
// what CSS font-family matches. Compressed web fonts (woff, woff2) and Mac resource-fork suitcases
// (.dfont) are skipped.

import { open, readdir } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { extname, join } from "node:path";

const EXTENSIONS = new Set([".otf", ".ttf", ".ttc", ".otc"]);

// Where each platform keeps installed fonts, system-wide and per user.
export function fontDirectories(os = platform(), home = homedir(), env = process.env) {
	if (os === "darwin") return ["/System/Library/Fonts", "/Library/Fonts", join(home, "Library/Fonts")];
	if (os === "win32") {
		const windows = env.WINDIR ?? "C:\\Windows";
		return [join(windows, "Fonts"), ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Microsoft/Windows/Fonts")] : [])];
	}
	return ["/usr/share/fonts", "/usr/local/share/fonts", join(home, ".local/share/fonts"), join(home, ".fonts")];
}

// The family names in one font file, read through `read(offset, length)` (a Buffer, possibly
// shorter at the end of the file). A collection gives one name per face; duplicates are kept.
export async function familiesIn(read) {
	const header = await read(0, 12);
	if (header.length < 12) return [];
	if (header.toString("latin1", 0, 4) !== "ttcf") return [await familyAt(read, 0)].filter(Boolean);
	const count = header.readUInt32BE(8);
	const offsets = await read(12, count * 4);
	const families = [];
	for (let i = 0; i < count && (i + 1) * 4 <= offsets.length; i++) families.push(await familyAt(read, offsets.readUInt32BE(i * 4)));
	return families.filter(Boolean);
}

// One face's family name, from the face starting at `offset`.
async function familyAt(read, offset) {
	const sfnt = await read(offset, 12);
	if (sfnt.length < 12) return null;
	const tables = sfnt.readUInt16BE(4);
	const directory = await read(offset + 12, tables * 16);
	let name = null;
	for (let i = 0; i + 16 <= directory.length; i += 16) {
		if (directory.toString("latin1", i, i + 4) === "name") name = { at: directory.readUInt32BE(i + 8), length: directory.readUInt32BE(i + 12) };
	}
	if (!name) return null;
	const table = await read(name.at, name.length);
	if (table.length < 6) return null;
	const count = table.readUInt16BE(2);
	const strings = table.readUInt16BE(4);
	// The best record per name ID: Windows Unicode English first, then any Unicode, then Mac Roman.
	const best = {};
	for (let i = 0; i < count && 6 + (i + 1) * 12 <= table.length; i++) {
		const at = 6 + i * 12;
		const [platformId, encoding, language, nameId, length, start] = [0, 2, 4, 6, 8, 10].map((o) => table.readUInt16BE(at + o));
		if (nameId !== 1 && nameId !== 16) continue;
		const unicode = platformId === 0 || (platformId === 3 && (encoding === 1 || encoding === 10));
		const rank = platformId === 3 && unicode && language === 0x409 ? 3 : unicode ? 2 : platformId === 1 && encoding === 0 ? 1 : 0;
		if (!rank || rank <= (best[nameId]?.rank ?? 0)) continue;
		const bytes = table.subarray(strings + start, strings + start + length);
		const text = unicode ? utf16be(bytes) : bytes.toString("latin1");
		if (text.trim()) best[nameId] = { rank, text: text.trim() };
	}
	return (best[16] ?? best[1])?.text ?? null;
}

// Node decodes only little-endian UTF-16, so swap a copy's byte pairs (a stray odd byte is dropped).
const utf16be = (bytes) => Buffer.from(bytes.subarray(0, bytes.length & ~1)).swap16().toString("utf16le");

// Every font file under `directory`, recursively; a missing or unreadable directory gives none.
async function fontFiles(directory) {
	const entries = await readdir(directory, { withFileTypes: true, recursive: true }).catch(() => []);
	return entries.filter((entry) => entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase())).map((entry) => join(entry.parentPath ?? entry.path, entry.name));
}

async function familiesInFile(path) {
	const file = await open(path, "r").catch(() => null);
	if (!file) return [];
	const read = async (position, length) => {
		const buffer = Buffer.alloc(length);
		const { bytesRead } = await file.read(buffer, 0, length, position);
		return buffer.subarray(0, bytesRead);
	};
	try {
		return await familiesIn(read);
	} catch {
		return []; // A malformed file contributes nothing.
	} finally {
		await file.close();
	}
}

// The installed families, sorted and without duplicates. Scanned once per server; fonts installed
// later appear after a restart.
let installed = null;
export function installedFonts(directories = fontDirectories()) {
	installed ??= (async () => {
		const files = (await Promise.all(directories.map(fontFiles))).flat();
		// A few files open at a time: macOS allows a process 256 open files by default.
		const families = [];
		for (let i = 0; i < files.length; i += 32) families.push(...(await Promise.all(files.slice(i, i + 32).map(familiesInFile))).flat());
		// Families starting with "." are macOS's private system faces, not selectable by name.
		return [...new Set(families)].filter((family) => !family.startsWith(".")).sort((a, b) => a.localeCompare(b));
	})();
	return installed;
}
