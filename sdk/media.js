// Browser-owned media used by Core components. Bitmap marks carry their live source until export.

export const bitmapMark = (source, { x = 0, y = 0, width, height }) => ({ type: "image", source, x, y, width, height });

export function bitmapURL(source) {
	if (!source?.width || !source.height) return null;
	if (typeof source.toDataURL === "function") return source.toDataURL();
	const canvas = document.createElement("canvas");
	canvas.width = source.width;
	canvas.height = source.height;
	canvas.getContext("2d").drawImage(source, 0, 0);
	return canvas.toDataURL();
}

const fonts = new Map();
export function loadFont(family, url, descriptors = {}) {
	const key = JSON.stringify([family, url, descriptors]);
	if (!fonts.has(key)) {
		const font = new FontFace(family, `url(${JSON.stringify(url)})`, descriptors);
		fonts.set(key, font.load().then((loaded) => {
			document.fonts.add(loaded);
			return loaded;
		}).catch((error) => {
			fonts.delete(key);
			throw error;
		}));
	}
	return fonts.get(key);
}

// Loads a font declared by the app once, and wakes every evaluation waiting on it.
const pendingFonts = new Map();
export function watchFonts(fonts, invalidate) {
	if (typeof document !== "object" || !document.fonts || !invalidate) return;
	for (const font of new Set(fonts)) {
		if (document.fonts.check(font)) continue;
		let waiting = pendingFonts.get(font);
		if (!waiting) {
			waiting = new Set();
			pendingFonts.set(font, waiting);
			document.fonts.load(font).then(() => {
				for (const redraw of waiting) redraw();
			}).catch(() => {}).finally(() => pendingFonts.delete(font));
		}
		waiting.add(invalidate);
	}
}

const images = new Map();
export function imageFor(src, redraw) {
	if (!src || typeof Image !== "function") return null;
	if (!images.has(src)) {
		const image = new Image();
		Object.assign(image, { crossOrigin: "anonymous", src });
		images.set(src, image);
	}
	const image = images.get(src);
	if (!image.complete && redraw) image.addEventListener("load", redraw, { once: true });
	return image;
}
