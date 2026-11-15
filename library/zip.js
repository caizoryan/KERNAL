// A zip (stored, uncompressed) of text files, for downloading a component folder. Platform-free;
// the only format a person's unzip needs, without a library. `files` maps path to text.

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
	const central = [];
	let offset = 0;
	const push = (bytes) => {
		parts.push(bytes);
		offset += bytes.length;
	};
	const header = (size, fill) => {
		const bytes = new Uint8Array(size);
		fill(new DataView(bytes.buffer));
		return bytes;
	};
	for (const [path, text] of Object.entries(files)) {
		const name = encoder.encode(path);
		const data = encoder.encode(text);
		const crc = crc32(data);
		const common = (view, at) => {
			view.setUint16(at, 20, true); // version needed
			view.setUint16(at + 2, 0x0800, true); // UTF-8 names
			view.setUint16(at + 4, 0, true); // stored
			view.setUint16(at + 6, 0, true); // time
			view.setUint16(at + 8, 0x21, true); // date: 1980-01-01
			view.setUint32(at + 10, crc, true);
			view.setUint32(at + 14, data.length, true);
			view.setUint32(at + 18, data.length, true);
			view.setUint16(at + 22, name.length, true);
			view.setUint16(at + 24, 0, true);
		};
		central.push({ name, crc, size: data.length, offset });
		push(header(30, (view) => { view.setUint32(0, 0x04034b50, true); common(view, 4); }));
		push(name);
		push(data);
	}
	const start = offset;
	for (const { name, crc, size, offset: at } of central) {
		push(
			header(46, (view) => {
				view.setUint32(0, 0x02014b50, true);
				view.setUint16(4, 20, true); // made by
				view.setUint16(6, 20, true);
				view.setUint16(8, 0x0800, true);
				view.setUint16(10, 0, true);
				view.setUint16(12, 0, true);
				view.setUint16(14, 0x21, true);
				view.setUint32(16, crc, true);
				view.setUint32(20, size, true);
				view.setUint32(24, size, true);
				view.setUint16(28, name.length, true);
				view.setUint32(42, at, true);
			})
		);
		push(name);
	}
	const size = offset - start;
	push(
		header(22, (view) => {
			view.setUint32(0, 0x06054b50, true);
			view.setUint16(8, central.length, true);
			view.setUint16(10, central.length, true);
			view.setUint32(12, size, true);
			view.setUint32(16, start, true);
		})
	);
	const out = new Uint8Array(offset);
	let at = 0;
	for (const bytes of parts) {
		out.set(bytes, at);
		at += bytes.length;
	}
	return out;
}
