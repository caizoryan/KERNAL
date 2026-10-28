import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { familiesIn, fontDirectories } from "../server/fonts.js";

const reader = (bytes) => async (offset, length) => bytes.subarray(offset, offset + length);

// One face holding only a `name` table with the given records: [platform, encoding, language, nameId, text].
function face(records) {
	const encode = ([platform, , , , text]) => (platform === 1 ? Buffer.from(text, "latin1") : Buffer.from(text, "utf16le").swap16());
	const strings = records.map(encode);
	const table = Buffer.alloc(6 + records.length * 12);
	table.writeUInt16BE(records.length, 2);
	table.writeUInt16BE(table.length, 4);
	let start = 0;
	records.forEach(([platform, encoding, language, nameId], i) => {
		[platform, encoding, language, nameId, strings[i].length, start].forEach((value, o) => table.writeUInt16BE(value, 6 + i * 12 + o * 2));
		start += strings[i].length;
	});
	const name = Buffer.concat([table, ...strings]);
	const header = Buffer.alloc(12 + 16);
	header.writeUInt32BE(0x00010000, 0);
	header.writeUInt16BE(1, 4);
	header.write("name", 12, "latin1");
	header.writeUInt32BE(name.length, 12 + 12);
	return { header, name };
}

// Faces laid out one after another, each name table's offset absolute within the whole file.
function file(faces, collection) {
	const lead = collection ? 12 + faces.length * 4 : 0;
	const parts = [];
	const offsets = [];
	let at = lead;
	for (const { header, name } of faces) {
		offsets.push(at);
		header.writeUInt32BE(at + header.length, 12 + 8);
		parts.push(header, name);
		at += header.length + name.length;
	}
	if (!collection) return Buffer.concat(parts);
	const ttc = Buffer.alloc(lead);
	ttc.write("ttcf", 0, "latin1");
	ttc.writeUInt32BE(faces.length, 8);
	offsets.forEach((offset, i) => ttc.writeUInt32BE(offset, 12 + i * 4));
	return Buffer.concat([ttc, ...parts]);
}

test("a font file's family is read from its name table", async () => {
	assert.deepEqual(await familiesIn(reader(await readFile(new URL("../app/font.otf", import.meta.url)))), ["Hermit"]);
});

test("the typographic family (name ID 16) wins over the family (ID 1), and Windows English over Mac Roman", async () => {
	const bytes = file([
		face([
			[1, 0, 0, 1, "Mac Family"],
			[3, 1, 0x409, 1, "Grotesk Light"],
			[3, 1, 0x409, 16, "Grotesk"],
		]),
	]);
	assert.deepEqual(await familiesIn(reader(bytes)), ["Grotesk"]);
});

test("a face with only a Mac Roman family still has one", async () => {
	assert.deepEqual(await familiesIn(reader(file([face([[1, 0, 0, 1, "Old Mac"]])]))), ["Old Mac"]);
});

test("a collection gives one family per face", async () => {
	const bytes = file([face([[3, 1, 0x409, 1, "Serif A"]]), face([[3, 1, 0x409, 1, "Sans B"]])], true);
	assert.deepEqual(await familiesIn(reader(bytes)), ["Serif A", "Sans B"]);
});

test("a truncated or non-font file gives no family", async () => {
	assert.deepEqual(await familiesIn(reader(Buffer.from("not a font"))), []);
	assert.deepEqual(await familiesIn(reader(file([face([[3, 1, 0x409, 1, "Cut"]])]).subarray(0, 20))), []);
});

test("each platform looks in its system and user font folders", () => {
	assert.deepEqual(fontDirectories("darwin", "/Users/a", {}), ["/System/Library/Fonts", "/Library/Fonts", "/Users/a/Library/Fonts"]);
	assert.ok(fontDirectories("linux", "/home/a", {}).includes("/home/a/.local/share/fonts"));
	assert.ok(fontDirectories("win32", "C:\\Users\\a", { WINDIR: "C:\\Windows" })[0].endsWith("Fonts"));
});
