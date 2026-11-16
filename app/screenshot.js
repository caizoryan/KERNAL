// Capture the current browser view without requesting screen-sharing permissions. A clone
// keeps computed styles, form values and live canvas pixels; the browser rasterizes it.

import { isCore } from "/core/component-versions.js";
import { xmlSafe } from "/core/xml-safe.js";

const asDataURL = (blob) =>
	new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
const image = (src) =>
	new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("screenshot image could not be rendered"));
		img.src = src;
	});
const png = async (blob, width, height) => {
	if (!blob) throw new Error("browser could not encode the screenshot");
	return { mimeType: "image/png", data: (await asDataURL(blob)).split(",")[1], width, height };
};

export async function screenshotFrame(id, node, components, result) {
	if (!isCore(node.component, "frame")) throw new Error("requested node is not a Frame");
	if (result?.error) throw new Error(result.error);
	await document.fonts.ready;
	const surface = document.querySelector(`[data-id="${CSS.escape(id)}"] .frame-stage > div:first-child`);
	const source = surface?.firstElementChild;
	if (!source) throw new Error("Frame has not drawn yet");
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(parseFloat(getComputedStyle(source).width));
	canvas.height = Math.round(parseFloat(getComputedStyle(source).height));
	canvas.getContext("2d").fillStyle = getComputedStyle(source).backgroundColor;
	canvas.getContext("2d").fillRect(0, 0, canvas.width, canvas.height);
	if (source instanceof HTMLCanvasElement) canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
	else {
		const clone = await clonePixels(source);
		const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
		style.textContent = `@font-face{font-family:Hermit;src:url('${await fontData()}')}`;
		clone.prepend(style);
		const svg = xmlSafe(new XMLSerializer().serializeToString(clone));
		canvas
			.getContext("2d")
			.drawImage(await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), 0, 0, canvas.width, canvas.height);
	}
	return png(await new Promise((resolve) => canvas.toBlob(resolve, "image/png")), canvas.width, canvas.height);
}

const fontData = async () => asDataURL(await (await fetch("/app/font.otf")).blob());

export async function screenshotView() {
	await document.fonts.ready;
	const clone = await clonePixels(document.body);
	// The editor font must travel inside the image: external font references cannot load in SVG images.
	const font = await fontData();
	const width = innerWidth,
		height = innerHeight;
	const html = xmlSafe(new XMLSerializer().serializeToString(clone));
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>@font-face{font-family:Hermit;src:url('${font}')}</style>${html}</div></foreignObject></svg>`;
	const rendered = await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	canvas.getContext("2d").drawImage(rendered, 0, 0);
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
	return png(blob, width, height);
}

async function clonePixels(node) {
	if (node.nodeType !== Node.ELEMENT_NODE) return node.cloneNode(true);
	if (node.classList.contains("node")) {
		const rect = node.getBoundingClientRect();
		if (rect.right < 0 || rect.bottom < 0 || rect.left > innerWidth || rect.top > innerHeight) return document.createTextNode("");
	}
	if (["SCRIPT", "LINK", "STYLE"].includes(node.tagName)) return document.createTextNode("");
	const canvas = node instanceof HTMLCanvasElement;
	const clone = canvas ? document.createElement("img") : node.cloneNode(false);
	const style = getComputedStyle(node);
	for (const key of style) clone.style.setProperty(key, style.getPropertyValue(key), style.getPropertyPriority(key));
	if (canvas) clone.src = node.toDataURL("image/png");
	else if (node instanceof HTMLImageElement && node.currentSrc) {
		clone.src = await asDataURL(await (await fetch(node.currentSrc)).blob());
		clone.removeAttribute("srcset");
	}
	if (node.namespaceURI === "http://www.w3.org/2000/svg" && node.localName === "image") {
		const href = node.getAttribute("href") ?? node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
		if (href) clone.setAttribute("href", await asDataURL(await (await fetch(href)).blob()));
	}
	if (node instanceof HTMLInputElement) {
		clone.setAttribute("value", node.value);
		if (node.checked) clone.setAttribute("checked", "");
		else clone.removeAttribute("checked");
	}
	if (node instanceof HTMLTextAreaElement) clone.textContent = node.value;
	else if (!canvas) for (const child of node.childNodes) clone.appendChild(await clonePixels(child));
	if (node instanceof HTMLSelectElement)
		for (let i = 0; i < node.options.length; i++) {
			if (node.options[i].selected) clone.options[i].setAttribute("selected", "");
			else clone.options[i].removeAttribute("selected");
		}
	// Scroll offsets are properties, not markup. Translate the contents into their visible viewport.
	if ((node.scrollLeft || node.scrollTop) && clone.children.length) {
		const content = document.createElement("div");
		content.style.transform = `translate(${-node.scrollLeft}px,${-node.scrollTop}px)`;
		while (clone.firstChild) content.appendChild(clone.firstChild);
		clone.appendChild(content);
	}
	return clone;
}
