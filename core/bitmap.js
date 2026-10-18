// Bitmap marks (ADR 0009). A node that outputs pixels keeps them in browser memory (a canvas,
// an OffscreenCanvas or an ImageBitmap) and hands the mark a reference: `source`. The pixels are
// drawn directly by the canvas renderer and rasterised to bytes only when something exports.
// DOM-free until a source has to be rasterised.

let versions = 0;

// An image mark whose pixels are `source`. Its size follows the source's aspect ratio unless a
// `height` is given. Every call makes a fresh mark with a new `version`, so a node that reuses
// one canvas still makes whatever shows it notice that the pixels changed.
export function bitmapMark(source, { x, y, width, height }) {
	const mark = { type: "image", x, y, width, ...(height !== undefined && { height }), source, version: ++versions };
	// A source serialises as `{}`, which tells an agent nothing, so a bitmap mark describes itself.
	return Object.defineProperty(mark, "toJSON", {
		value: () => ({
			type: "image",
			x,
			y,
			width,
			height: height ?? heightOf(mark),
			source: "bitmap",
			sourceWidth: source.width,
			sourceHeight: source.height,
		}),
	});
}

export const sourceAspect = (source) => (source?.width ? source.height / source.width : null);

// The mark's height in points: the given one, else the width at the source's aspect ratio.
export const heightOf = (mark) => mark.height ?? mark.width * (sourceAspect(mark.source) ?? 1);

// The source's pixels as a PNG data URL, for outputs that need bytes (SVG, exports).
export function sourceToDataURL(source) {
	if (typeof source.toDataURL === "function") return source.toDataURL("image/png");
	const canvas = Object.assign(document.createElement("canvas"), { width: source.width, height: source.height });
	canvas.getContext("2d").drawImage(source, 0, 0);
	return canvas.toDataURL("image/png");
}
