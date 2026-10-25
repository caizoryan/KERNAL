// Extract colours: the `count` colours that best stand for an image, offered to other nodes. The
// image is the first image mark among the `marks` wired in (an image node, a video, a dither's
// bitmap…), else the picture at `src`. It is shrunk to SAMPLE points across and its pixels grouped
// (see /core/palette.js), so the commonest colour comes first. `pick` "vivid" counts each pixel by
// how colourful it is instead, so the strongest colours come first and greys hardly show.
//   colours            every colour, as ["#rrggbb", …]
//   colour1 … colourN  each on its own, N being `count`; empty until the image has loaded
// Its Display (extract-colours-display.js) shows them as swatches. A picture from another site is
// read only when that site allows it (CORS); otherwise the node says so. Off the browser it outputs
// no colours.

import { loadDisplay } from "../../core/display.js";
import { extractPalette } from "../../core/palette.js";

export const id = "extract-colours";
export const icon = "./extract-colours.svg";
export const display = await loadDisplay(() => import("./extract-colours-display.js"), "ExtractColoursDisplay");

export const schema = {
	src: { kind: "string", default: "" },
	count: { kind: "number", default: 5, min: 1, max: 16, step: 1 },
	pick: { kind: "choice", options: ["common", "vivid"], default: "common" },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	src: { kind: "string" },
	count: { kind: "number" },
};

export const outputs = { colours: { kind: "array" } };

const SAMPLE = 96;
const browser = typeof document !== "undefined";

export const transform = (inputs, data, { resource, invalidate }) => {
	const count = Math.min(16, Math.max(1, Math.round(Number(inputs.count) || 1)));
	const image = (inputs.marks ?? []).flat(Infinity).find((mark) => mark?.type === "image" && (mark.source || mark.src));
	const picture = image ? { source: image.source, src: image.src, version: image.version } : { src: inputs.src };
	const colours = browser && (picture.source || picture.src) ? resource("sampler", createSampler).colours(picture, count, data.pick === "vivid", invalidate) : [];
	return { colours, ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`colour${i + 1}`, colours[i]])) };
};

// Keeps the last picture's pixels, so a change of `count` groups them again without reloading.
// A picture at a `src` loads once; the node is evaluated again when it arrives.
function createSampler() {
	let key = null;
	let pixels = null;
	let failure = null;
	let loading = null;
	const canvas = Object.assign(document.createElement("canvas"), { width: SAMPLE, height: SAMPLE });
	const context = canvas.getContext("2d", { willReadFrequently: true });
	const read = (drawable, width, height) => {
		canvas.width = SAMPLE;
		canvas.height = Math.max(1, Math.round((SAMPLE * height) / width)) || SAMPLE;
		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
		try {
			return context.getImageData(0, 0, canvas.width, canvas.height).data;
		} catch {
			throw new Error("the image's site doesn't allow reading its pixels (CORS)");
		}
	};
	return {
		colours({ source, src, version }, count, vivid, invalidate) {
			const next = source ? `bitmap:${version}` : `src:${src}`;
			if (next !== key) {
				[key, pixels, failure] = [next, null, null];
				if (source) {
					try {
						pixels = read(source, source.width, source.height);
					} catch (error) {
						failure = error;
					}
				} else {
					const image = new Image();
					image.crossOrigin = "anonymous";
					loading = image;
					image.onload = () => {
						if (loading !== image) return;
						try {
							pixels = read(image, image.naturalWidth, image.naturalHeight);
						} catch (error) {
							failure = error;
						}
						invalidate();
					};
					image.onerror = () => {
						if (loading !== image) return;
						failure = new Error(`couldn't load the image at ${src}`);
						invalidate();
					};
					image.src = src;
				}
			}
			if (failure) throw failure;
			return pixels ? extractPalette(pixels, count, { vivid }).map((entry) => entry.colour) : [];
		},
	};
}
