// The View screenshot for MCP. Rasterize a styled clone that includes live canvas and control values.
const image = (src) => new Promise((resolve, reject) => {
	const img = new Image();
	img.onload = () => resolve(img);
	img.onerror = () => reject(new Error("screenshot image could not be rendered"));
	img.src = src;
});

const dataUrl = (blob) => new Promise((resolve, reject) => {
	const reader = new FileReader();
	reader.onload = () => resolve(reader.result);
	reader.onerror = () => reject(reader.error);
	reader.readAsDataURL(blob);
});

async function embed(src) {
	if (src.startsWith("data:")) return src;
	const url = new URL(src, document.baseURI);
	if (url.origin !== location.origin) return null;
	const response = await fetch(url);
	return response.ok ? dataUrl(await response.blob()) : null;
}

async function clonePixels(node) {
	if (node.nodeType !== Node.ELEMENT_NODE) return node.cloneNode(true);
	if (node.matches("script, style, link, iframe")) return document.createTextNode("");
	if (node.classList.contains("node")) {
		const { top, left, right, bottom } = node.getBoundingClientRect();
		if (right < 0 || bottom < 0 || left > innerWidth || top > innerHeight) return document.createTextNode("");
	}
	const canvas = node instanceof HTMLCanvasElement;
	const clone = canvas ? document.createElement("img") : node.cloneNode(false);
	const style = getComputedStyle(node);
	for (const key of style) clone.style?.setProperty(key, style.getPropertyValue(key));
	if (canvas) clone.src = node.toDataURL();
	if (node instanceof HTMLImageElement) {
		const src = node.currentSrc && await embed(node.currentSrc);
		clone.removeAttribute("srcset");
		if (src) clone.src = src;
		else clone.removeAttribute("src");
	}
	if (node instanceof SVGImageElement) {
		const src = node.href.baseVal && await embed(node.href.baseVal);
		clone.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
		if (src) clone.setAttribute("href", src);
		else clone.removeAttribute("href");
	}
	if (node instanceof HTMLInputElement) {
		clone.setAttribute("value", node.value);
		clone.toggleAttribute("checked", node.checked);
	}
	if (node instanceof HTMLTextAreaElement) clone.textContent = node.value;
	else if (!canvas) clone.append(...await Promise.all([...node.childNodes].map(clonePixels)));
	if (node instanceof HTMLSelectElement) [...node.options].forEach((option, i) => clone.options[i].toggleAttribute("selected", option.selected));
	if ((node.scrollLeft || node.scrollTop) && clone.children.length) {
		const content = document.createElement("div");
		content.style.transform = `translate(${-node.scrollLeft}px,${-node.scrollTop}px)`;
		content.append(...clone.childNodes);
		clone.append(content);
	}
	return clone;
}

export async function screenshotView() {
	await document.fonts.ready;
	const [clone, font] = await Promise.all([clonePixels(document.body), embed("/app/styles/font.otf")]);
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	const foreign = document.createElementNS(svg.namespaceURI, "foreignObject");
	const style = document.createElement("style");
	style.textContent = `@font-face{font-family:Hermit;src:url('${font}')}`;
	clone.prepend(style);
	foreign.append(clone);
	svg.append(foreign);
	const width = innerWidth;
	const height = innerHeight;
	svg.setAttribute("width", width);
	svg.setAttribute("height", height);
	foreign.setAttribute("width", "100%");
	foreign.setAttribute("height", "100%");
	const rendered = await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	canvas.getContext("2d").drawImage(rendered, 0, 0);
	return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
