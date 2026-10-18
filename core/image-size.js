import { sourceAspect } from "./bitmap.js";

// The aspect ratio (height ÷ width) of the image at `src`, once the browser has loaded it; null
// before that, and always null off the browser. `onLoad` is called when a still-loading image
// arrives, so a caller can lay itself out again.
const images = new Map();

export function imageAspect(src, onLoad) {
	if (typeof Image === "undefined" || !src) return null;
	if (!images.has(src)) {
		const image = new Image();
		image.crossOrigin = "anonymous"; // as in the canvas renderer: share the browser's cached request
		image.addEventListener(
			"error",
			() => {
				if (image.crossOrigin === null) return;
				image.crossOrigin = null;
				image.src = src;
			},
			{ once: true }
		);
		image.src = src;
		images.set(src, image);
	}
	const image = images.get(src);
	if (!image.complete) {
		if (onLoad) image.addEventListener("load", onLoad, { once: true });
		return null;
	}
	return image.naturalWidth ? image.naturalHeight / image.naturalWidth : null;
}

// An image mark's aspect ratio (height ÷ width): from its bitmap `source` at once, else from the
// loaded image at its `src` (null until then).
export const markAspect = (mark, onLoad) => (mark.source ? sourceAspect(mark.source) : imageAspect(mark.src, onLoad));
