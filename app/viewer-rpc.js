// What this tab answers when the server asks it for something only a browser can compute (viewer RPC, ADR 0014):
//   getOutputs { node? }                      -> { outputs }       the evaluated outputs, of one node or all
//   exportFrame { frame, format, dpi? }       -> { format, text } for "svg", { format, base64 } for "png" or "jpeg"
//   screenshot { frame? }                     -> { format: "png", base64 }  the Frame (default: the first) at 72 dpi
import { renderSVG } from "./renderers/svg.js";
import { exportRaster } from "./renderers/canvas.js";
import { FRAME, framePicture } from "./frame.js";
import { screenshotView } from "./screenshot.js";

const MAX_DPI = 600;

const plain = (value) => JSON.parse(JSON.stringify(value ?? null));

async function base64Of(blob) {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(text);
}

// evaluation() and document() are the app's accessors. Returns the handler for channel.onRequest.
export function createViewerHandler({ evaluation, document }) {
	const pictureOf = (id) => {
		const nodes = document()?.nodes ?? {};
		const frame = id ?? Object.keys(nodes).find((key) => nodes[key].component === FRAME);
		const picture = frame !== undefined && Object.hasOwn(nodes, frame) && nodes[frame].component === FRAME ? framePicture(evaluation(), frame) : null;
		if (!picture) throw new Error(id ? `no Frame "${id}"` : "the Document has no Frame");
		return { ...picture, marks: [{ type: "rect", x: 0, y: 0, width: picture.width, height: picture.height, fill: picture.background }, ...picture.marks] };
	};
	const png = async (picture, dpi, type) => {
		const blob = await exportRaster(picture.marks, { width: picture.width, height: picture.height, dpi: Math.min(MAX_DPI, Math.max(1, Number(dpi) || 72)), type });
		if (!blob) throw new Error("the picture is too large to export at that resolution");
		return { format: type === "image/jpeg" ? "jpeg" : "png", base64: await base64Of(blob) };
	};
	return async ({ method, params = {} }) => {
		if (method === "getOutputs") return { outputs: plain(params.node === undefined ? evaluation()?.outputs : Object.hasOwn(evaluation()?.outputs ?? {}, params.node) ? evaluation().outputs[params.node] : undefined) };
		if (method === "screenshot") {
			if (params.target !== "view") return png(pictureOf(params.frame), 72, "image/png");
			const blob = await screenshotView();
			if (!blob) throw new Error("the browser could not encode the screenshot");
			return { format: "png", base64: await base64Of(blob) };
		}
		if (method === "exportFrame") {
			const picture = pictureOf(params.frame);
			if (params.format === "svg") return { format: "svg", text: renderSVG(picture.marks, picture) };
			if (params.format === "png" || params.format === "jpeg") return png(picture, params.dpi, `image/${params.format}`);
			throw new Error("format is svg, png or jpeg");
		}
		throw new Error(`unknown request "${method}"`);
	};
}
