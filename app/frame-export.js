// A Frame's artwork as a file, for an agent: the same SVG, PNG or JPEG its export buttons make,
// drawn from its evaluated marks (not from pixels on screen), so it is whole at any zoom or scroll.

import { isCore } from "/core/component-versions.js";
import { exportRaster, measureWith } from "./renderers/canvas.js";
import { renderSVG } from "./renderers/svg.js";
import { font } from "./renderers/text-layout.js";

export const FORMATS = { svg: "image/svg+xml", png: "image/png", jpeg: "image/jpeg" };

// The fonts the text marks name, nested groups included.
function fontsOf(marks, found = new Set()) {
	for (const mark of marks) {
		if (mark?.type === "text") found.add(font(mark));
		else if (mark?.type === "group") fontsOf(mark.marks ?? [], found);
	}
	return found;
}

const base64 = async (blob) => {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(text);
};

// `result` is the Frame's evaluation result; `dpi` overrides the Frame's own for PNG and JPEG.
export async function exportFrame(node, result, { format = "svg", dpi } = {}) {
	if (!isCore(node.component, "frame")) throw new Error("requested node is not a Frame");
	const mimeType = FORMATS[format];
	if (!mimeType) throw new Error("format must be svg, png or jpeg");
	if (result?.error) throw new Error(result.error);
	if (!result?.outputs) throw new Error("Frame has not been evaluated yet");
	const marks = result.outputs.marks ?? [];
	const width = result.inputs?.width ?? node.data.width;
	const height = result.inputs?.height ?? node.data.height;
	// Text is measured, and on a canvas drawn, in its web font only once that font has loaded.
	await Promise.all([...fontsOf(marks.flat(Infinity))].map((face) => document.fonts.load(face).catch(() => {})));
	if (format === "svg") {
		const measure = measureWith(document.createElement("canvas").getContext("2d"));
		return { format, mimeType, text: renderSVG(marks, { width, height, measure }), width, height };
	}
	const resolution = dpi ?? node.data.dpi ?? 300;
	if (!(resolution > 0)) throw new Error("dpi must be a positive number");
	const blob = await exportRaster(marks, { width, height, dpi: resolution, type: mimeType });
	if (!blob) throw new Error("browser could not encode the image");
	const scale = resolution / 72;
	return {
		format,
		mimeType,
		data: await base64(blob),
		width,
		height,
		dpi: resolution,
		pixelWidth: Math.round(width * scale),
		pixelHeight: Math.round(height * scale),
	};
}
