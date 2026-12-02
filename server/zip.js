// A zip (stored, uncompressed) of text files, for downloading a component folder. Used by LibraryObject.
// `files` maps path to text or bytes.

const encoder = new TextEncoder();

const TABLE = Array.from({ length: 256 }, (_, n) => {
	for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
	return n >>> 0;
});
const crc32 = (bytes) => {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
};

export function zip(files) {
	const parts = [];
	const entries = [];
	let offset = 0;
	const record = (size, fill) => {
		const bytes = new Uint8Array(size);
		fill(new DataView(bytes.buffer));
		return bytes;
	};
	const push = (...chunks) => {
		for (const chunk of chunks) {
			parts.push(chunk);
			offset += chunk.length;
		}
	};
	// Fields the local and the central header share, from the "version needed" field on.
	const common = (view, at, { crc, size, name }) => {
		view.setUint16(at, 20, true);
		view.setUint16(at + 2, 0x0800, true); // UTF-8 names
		view.setUint16(at + 6, 0, true); // time
		view.setUint16(at + 8, 0x21, true); // date: 1980-01-01
		view.setUint32(at + 10, crc, true);
		view.setUint32(at + 14, size, true);
		view.setUint32(at + 18, size, true);
		view.setUint16(at + 22, name.length, true);
	};
	for (const [path, text] of Object.entries(files)) {
		const name = encoder.encode(path);
		const data = typeof text === "string" ? encoder.encode(text) : text;
		const entry = { name, crc: crc32(data), size: data.length, offset };
		entries.push(entry);
		push(record(30, (view) => { view.setUint32(0, 0x04034b50, true); common(view, 4, entry); }), name, data);
	}
	const start = offset;
	for (const entry of entries) {
		push(record(46, (view) => { view.setUint32(0, 0x02014b50, true); view.setUint16(4, 20, true); common(view, 6, entry); view.setUint32(42, entry.offset, true); }), entry.name);
	}
	push(record(22, (view) => {
		view.setUint32(0, 0x06054b50, true);
		view.setUint16(8, entries.length, true);
		view.setUint16(10, entries.length, true);
		view.setUint32(12, offset - start, true);
		view.setUint32(16, start, true);
	}));
	const out = new Uint8Array(offset);
	let at = 0;
	for (const bytes of parts) {
		out.set(bytes, at);
		at += bytes.length;
	}
	return out;
}
