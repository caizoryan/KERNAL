// Rebuilds the Woodgreen campaign Document from scratch: colour Variables, then one small graph per Frame.
import { Builder, call, hexToHsl } from "./lib.mjs";

const DOC = "339512e52ad809b8a5955d58683752ae";
const FONT = "Doyle Unlicensed Trial";

const COLOURS = {
	forest: "#04685A",
	mint: "#8FE59C",
	leaf: "#80D47B",
	pine: "#2E6B58",
	grass: "#56B35D",
	cream: "#FFF8EB",
	lavender: "#9D8FE3",
	lime: "#E6F24A",
	ink: "#3C3F6D",
};

const PHOTO = {
	family: { src: "https://d2w9rnfcy7mm78.cloudfront.net/52840244/original_946f609e4b19536a6ac8350ccac58f24.png?1794856237?bc=0", aspect: 2266 / 2072 },
	man: { src: "https://d2w9rnfcy7mm78.cloudfront.net/52840241/original_d06151fcf96b55e43d99c1b5a9919958.png?1794856231?bc=0", aspect: 3083 / 1392 },
	couple: { src: "https://d2w9rnfcy7mm78.cloudfront.net/52840237/original_7fc8a8f8c0a96ebb777451208103c669.png?1794856225?bc=0", aspect: 1190 / 1416 },
	delivery: { src: "https://d2w9rnfcy7mm78.cloudfront.net/52840214/original_7a22b75c8e80bad518a88bacff932bfc.png?1794856182?bc=0", aspect: 2796 / 4340 },
};

const LOGO = `<svg width="88" height="31" viewBox="0 0 88 31" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M20.5725 5.52564C20.5725 8.57736 18.064 11.0513 14.9696 11.0513C11.8751 11.0513 9.36662 8.57736 9.36662 5.52564C9.36662 2.47391 11.8751 0 14.9696 0C18.064 0 20.5725 2.47391 20.5725 5.52564Z" fill="white"/>
<path d="M49.6422 5.52564C49.6422 8.57736 47.1337 11.0513 44.0393 11.0513C40.9449 11.0513 38.4364 8.57736 38.4364 5.52564C38.4364 2.47391 40.9449 0 44.0393 0C47.1337 0 49.6422 2.47391 49.6422 5.52564Z" fill="white"/>
<path d="M78.712 5.52564C78.712 8.57736 76.2035 11.0513 73.109 11.0513C70.0146 11.0513 67.5061 8.57736 67.5061 5.52564C67.5061 2.47391 70.0146 0 73.109 0C76.2035 0 78.712 2.47391 78.712 5.52564Z" fill="white"/>
<path d="M22.5412 18.8937L28.6057 15.4653C29.157 15.1537 29.8323 15.1537 30.3835 15.4653L36.4481 18.8937C37.1207 19.2737 37.5362 19.9835 37.5362 20.7529V29.931C37.5362 30.1925 37.6306 30.4321 37.7869 30.6179C37.9842 30.8512 38.2801 31 38.6106 31H43.7142L43.773 30.9984L43.8485 30.9916C43.8926 30.9974 43.9367 31 43.9828 31H49.0864C49.6793 31 50.1609 30.5214 50.1609 29.931V20.7529C50.1609 19.9835 50.5753 19.2737 51.2479 18.8937L57.4637 15.3797C58.0148 15.0681 58.6901 15.0681 59.2413 15.3796L65.4591 18.8937C66.1306 19.2737 66.5462 19.9835 66.5462 20.7529V29.931C66.5462 30.5214 67.0267 31 67.6206 31H72.7242L72.784 30.9984L72.8585 30.9916C72.9026 30.9974 72.9477 31 72.9928 31H78.0964C78.3031 31 78.4962 30.9421 78.6599 30.8418C78.7879 30.763 78.8981 30.6581 78.9831 30.5344C79.1016 30.3627 79.1709 30.1549 79.1709 29.931V20.7529C79.1709 19.9835 79.5864 19.2737 80.2579 18.8937L87.4548 14.8261C88.4138 14.2838 88.0266 12.8275 86.9239 12.8275H58.7932C58.7208 12.8275 58.6515 12.8338 58.5854 12.8458C58.5025 12.8604 58.4249 12.8844 58.3535 12.9152C58.2245 12.8593 58.0765 12.8275 57.9139 12.8275H29.7832C29.6804 12.8275 29.5838 12.84 29.4946 12.863C29.4055 12.84 29.3089 12.8275 29.2071 12.8275H1.07644C0.735434 12.8275 0.463675 12.9663 0.277956 13.1741C-0.137551 13.6391 -0.117615 14.4513 0.545518 14.8261L7.74135 18.8937C8.41393 19.2737 8.82944 19.9835 8.82944 20.7529V29.931C8.82944 30.5214 9.31 31 9.90388 31H15.0075C15.0526 31 15.0977 30.9974 15.1418 30.9916C15.1859 30.9974 15.2299 31 15.2761 31H20.3797C20.9725 31 21.4541 30.5214 21.4541 29.931V20.7529C21.4541 19.9835 21.8686 19.2737 22.5412 18.8937Z" fill="white"/>
<path d="M26.0194 23.5793C26.0194 23.2498 26.288 22.9826 26.6192 22.9826H32.4036C32.7348 22.9826 33.0033 23.2498 33.0033 23.5793V30.4032C33.0033 30.7327 32.7348 30.9999 32.4036 30.9999H26.6192C26.288 30.9999 26.0194 30.7327 26.0194 30.4032V23.5793Z" fill="white"/>
<path d="M55.033 23.5793C55.033 23.2498 55.3015 22.9826 55.6328 22.9826H61.4171C61.7484 22.9826 62.0169 23.2498 62.0169 23.5793V30.4032C62.0169 30.7327 61.7484 30.9999 61.4171 30.9999H55.6328C55.3015 30.9999 55.033 30.7327 55.033 30.4032V23.5793Z" fill="white"/>
</svg>`;

// One person, as in the logo: printed along a ribbon to make a chain of people holding hands.
const PERSON_SVG = `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M13.7677 3.92142C13.7677 6.08716 12.0288 7.84284 9.88385 7.84284C7.73886 7.84284 6 6.08716 6 3.92142C6 1.75568 7.73886 0 9.88385 0C12.0288 0 13.7677 1.75568 13.7677 3.92142Z" fill="white"/>
<path d="M20.246 9C21.1359 9 21.4445 10.1231 20.6647 10.5518C18.9863 11.4743 17.2728 12.3514 15.6249 13.3051C15.1586 13.5747 14.8715 14.0785 14.8715 14.6245V21.138C14.8715 21.5569 14.5375 21.8966 14.1269 21.8966H10.5893C10.5571 21.8966 10.5263 21.8948 10.496 21.8907C10.4653 21.8948 10.434 21.8966 10.4028 21.8966H6.86516C6.45354 21.8966 6.12054 21.5569 6.12054 21.138V14.6245C6.12054 14.0785 5.83245 13.5747 5.36614 13.3051L0.37786 10.4183C-0.0816129 10.1523 -0.0952848 9.57599 0.192801 9.24597C0.286063 9.13892 0.411063 9.05762 0.562918 9.02112C0.620047 9.00739 0.681082 9 0.746024 9H20.246Z" fill="white"/>
</svg>`;

// Ribbon plans, seen from above: the line the chain of people stands along.
const PLAN = {
	arc: "M0 0 C300 -160 700 -160 1000 0",
	swoop: "M0 80 C250 -80 500 -80 700 40 C850 120 1050 140 1200 0",
	line: "M0 0 L1000 140",
	bend: "M0 0 L520 120 L900 -60",
	ring: "M500 0 C776 0 1000 224 1000 500 C1000 776 776 1000 500 1000 C224 1000 0 776 0 500 C0 224 224 0 500 0 Z",
};

const b = new Builder();
// Board sizes of each component's node (measured at zoom 1), for laying graphs out without overlap.
const SIZE = { "core/ribbon": [640, 900], "core/union": [300, 320], "core/frame": [260, 280], "core/group": [290, 320], "core/colour": [260, 480], "core/path": [300, 320], "core/rect": [260, 320], "core/text": [290, 340], "core/image": [290, 220], "core/svg": [320, 240], "core/recolour": [340, 190], "core/circle": [320, 270], "core/create-variable": [300, 140] };
const GAP = 60;

// --- Variables ---------------------------------------------------------------------------------
const varIds = [];
Object.entries(COLOURS).forEach(([name, hex], i) => {
	const x = i * 340;
	b.node(`${name}-colour`, "core/colour", x, -1000, hexToHsl(hex));
	b.node(name, "core/create-variable", x, -460, { name });
	b.edge(`${name}-colour`, "colour", name, "value");
	varIds.push(`${name}-colour`, name);
});
b.cluster("colours", "Colours", varIds);
const peopleCluster = () => b.cluster("people", "People ribbons (shared)", ribbonIds);

// --- People ribbons: one per colour, shared by every Frame that uses that colour -----------------------
// A browser keeps only ~16 WebGL contexts and each ribbon holds one, so Frames share a ribbon and
// each places it with a group of its own.
// Every colour's ribbon copies the original doc's: its hand-drawn curve, tile and camera.
const OG_PLAN = "M2.769 9.215C49.951 -29.678 125.846 -15.85 251.629 4.966C321.797 18.82 521.338 39.986 348.071 96.82C302.383 131.082 288.15 213.879 393.374 228.171L743.354 316.196";
const RIBBON = { mint: {}, forest: {}, lavender: {}, pine: {}, ink: {}, grass: {} };
const RIBBON_W = 1200, RIBBON_H = 800;
const ribbonIds = [];
function sharedRibbon(colour) {
	const p = `people-${colour}`;
	if (ribbonIds.includes(p)) return p;
	const i = Object.keys(RIBBON).indexOf(colour);

	const x = i * 1200, y = -2900;
	b.node(`${p}-svg`, "core/svg", x, y, { svg: PERSON_SVG, x: -2.25, y: 3.75, width: 171.6 });
	b.node(`${p}-fill`, "core/union", x + 380, y, { precision: 0.1, stroke: null, strokeWeight: 0 });
	b.node(`${p}-tile`, "core/frame", x + 740, y, { width: 176, height: 181, renderer: "svg" });
	b.node(`${p}-plan`, "core/path", x, y + 420, { d: OG_PLAN, x: -46, y: 203, fill: null, stroke: "#000000", strokeWeight: 2 });
	b.node(p, "core/ribbon", x + 380, y + 420, { width: 197, tile: 161, twist: 0, x: 0, y: 0, frameWidth: RIBBON_W, frameHeight: RIBBON_H, resolution: 2, yaw: 9.8, pitch: 18, zoom: 2.3, shadow: "no", paper: null, back: null, background: null });
	b.edge(`${p}-svg`, "marks", `${p}-fill`, "marks");
	b.ref(colour, `${p}-fill`, "fill");
	b.edge(`${p}-fill`, "marks", `${p}-tile`, "marks");
	b.edge(`${p}-svg`, "handle", `${p}-tile`, "handle");
	b.edge(`${p}-tile`, "marks", p, "marks");
	b.edge(`${p}-plan`, "marks", p, "path");
	ribbonIds.push(`${p}-svg`, `${p}-fill`, `${p}-tile`, `${p}-plan`, p);
	return p;
}

// --- Frame helpers ---------------------------------------------------------------------------------
function frame(id, label, fx, fy, width, height) {
	b.node(id, "core/frame", fx, fy, { width, height, renderer: "svg" });
	const frameOp = b.ops[b.ops.length - 1];
	const nodes = [id];
	const chains = [];
	// A chain of nodes ending in the Frame; done() lays the chains out in columns to its left.
	const chain = (...steps) => {
		const ops = steps.map(([nid, component, data]) => {
			nodes.push(nid);
			const op = b.node(nid, component, 0, 0, data);
			return { op: b.ops[b.ops.length - 1], component };
		});
		chains.push(ops);
	};
	const f = {
		id,
		bg(colour, rect = { x: 0, y: 0, width, height }, name = "bg") {
			const nid = `${id}-${name}`;
			chain([nid, "core/rect", { ...rect, stroke: null, strokeWeight: 0 }]);
			b.ref(colour, nid, "fill");
			b.edge(nid, "marks", id, "marks");
			b.edge(nid, "handle", id, "handle");
		},
		circle(name, colour, x, y, radius) {
			const nid = `${id}-${name}`;
			chain([nid, "core/circle", { x, y, radius, stroke: null, strokeWeight: 0 }]);
			b.ref(colour, nid, "fill");
			b.edge(nid, "marks", id, "marks");
			b.edge(nid, "handle", id, "handle");
		},
		// The colour's shared chain of people, placed in this Frame by a group of its own (drag it to move).
		people(colour, { x = 0, y = 0, scale = 1 } = {}) {
			const ribbon = sharedRibbon(colour);
			const nid = `${id}-people`;
			chain([nid, "core/group", { x, y, scale }]);
			b.edge(ribbon, "marks", nid, "marks");
			b.edge(nid, "marks", id, "marks");
			b.edge(nid, "handle", id, "handle");
		},
		photo(name, which, x, y, w) {
			const nid = `${id}-${name}`;
			chain([nid, "core/image", { src: PHOTO[which].src, x, y, width: w }]);
			b.edge(nid, "marks", id, "marks");
			b.edge(nid, "handle", id, "handle");
		},
		text(name, colour, text, opts) {
			const nid = `${id}-${name}`;
			chain([nid, "core/text", { text, fontFamily: FONT, height: 400, ...opts }]);
			b.ref(colour, nid, "fill");
			b.edge(nid, "marks", id, "marks");
			b.edge(nid, "handle", id, "handle");
		},
		logo(colour, x, y, w = 80) {
			const sid = `${id}-logo`, rid = `${id}-logo-colour`;
			chain([sid, "core/svg", { svg: LOGO, x, y, width: w }], [rid, "core/recolour", {}]);
			b.edge(sid, "marks", rid, "marks");
			b.ref(colour, rid, "colour");
			b.edge(rid, "marks", id, "marks");
			b.edge(sid, "handle", id, "handle");
		},
		done() {
			const limit = Math.max(height, 1500);
			let right = fx - GAP * 2, y = fy, colWidth = 0, used = 0;
			for (const steps of chains) {
				const w = steps.reduce((sum, s) => sum + SIZE[s.component][0] + GAP, 0);
				const h = Math.max(...steps.map((s) => SIZE[s.component][1])) + GAP;
				if (used && used + h > limit) {
					right -= colWidth + GAP * 2;
					y = fy;
					used = 0;
					colWidth = 0;
				}
				let x = right - w;
				for (const s of steps) {
					s.op.value.x = Math.round(x);
					s.op.value.y = Math.round(y);
					x += SIZE[s.component][0] + GAP;
				}
				y += h;
				used += h;
				colWidth = Math.max(colWidth, w);
			}
			b.cluster(`${id}-group`, label, nodes);
			// Shift the frame and its graph right so the graph starts at the cursor.
			const graphWidth = fx - right + colWidth + GAP * 2;
			frameOp.value.x += graphWidth;
			for (const steps of chains) for (const s of steps) s.op.value.x += graphWidth;
			cursorX = fx + graphWidth + width + 300;
		},
	};
	return f;
}

// Board placement: rows of frames, each slot wide enough for its graph to the left.
let cursorX = 0, cursorY = 0, rowHeight = 0;
// Graph width is only known once a frame is done, so frames are placed with a generous slot.
function place(width, height, columns) {
	const x = cursorX;
	const y = cursorY;
	rowHeight = Math.max(rowHeight, height, 1500);
	return [x, y];
}
function newRow() {
	cursorX = 0;
	cursorY += rowHeight + 400;
	rowHeight = 0;
}

// --- Banners 1200 × 500 ------------------------------------------------------------------------------
function banner(id, label, { bg, fig, text, logo, title, people = {} }) {
	const [x, y] = place(1200, 500, 3);
	const f = frame(id, label, x, y, 1200, 500);
	f.bg(bg);
	f.people(fig, { x: -50, y: -170, scale: 1.15, ...people });
	f.photo("photo", "delivery", 330, -115, 950);
	f.text("title", text, title, { x: 48, y: 250, width: 640, fontSize: 112, leading: 112 });
	f.logo(logo, 44, 36, 80);
	f.done();
}
banner("banner-meals", "Banner — Meals on Wheels", { bg: "forest", fig: "mint", text: "cream", logo: "cream", title: "Meals on\nWheels" });
banner("banner-meals-mint", "Banner — Meals on Wheels, mint", { bg: "mint", fig: "forest", text: "forest", logo: "forest", title: "Meals on\nWheels", people: { x: -200, y: -230, scale: 1.3 } });
banner("banner-meals-cream", "Banner — Meals on Wheels, cream", { bg: "cream", fig: "lavender", text: "ink", logo: "ink", title: "Meals on\nWheels", people: { x: -500, y: -300, scale: 1.5 } });
newRow();

// --- Posters 600 × 900 -------------------------------------------------------------------------------
function poster(id, label, { bg, fig, logo, photo, people = {} }) {
	const [x, y] = place(600, 900, 2);
	const f = frame(id, label, x, y, 600, 900);
	f.bg(bg);
	f.people(fig, { x: -728, y: -200, scale: 1.4, ...people });
	photo(f);
	f.logo(logo, 36, 36, 80);
	f.done();
}
const man = (f) => f.photo("photo", "man", 50, 110, 430);
const family = (f) => f.photo("photo", "family", -20, 330, 640);
const couple = (f) => f.photo("photo", "couple", -40, 300, 680);
const delivery = (f) => f.photo("photo", "delivery", -400, 300, 1000);
poster("poster-man", "Poster — man", { bg: "leaf", fig: "pine", logo: "pine", photo: man, people: { x: -1560, y: -300, scale: 1.8 } });
poster("poster-family", "Poster — family", { bg: "leaf", fig: "pine", logo: "pine", photo: family, people: { x: -675, y: -200, scale: 1.5 } });
poster("poster-couple", "Poster — couple", { bg: "leaf", fig: "pine", logo: "pine", photo: couple, people: { x: -60, y: -150, scale: 1.5 } });
poster("poster-delivery", "Poster — delivery", { bg: "leaf", fig: "pine", logo: "pine", photo: delivery });
newRow();
poster("poster-man-lavender", "Poster — man, lavender", { bg: "lavender", fig: "ink", logo: "cream", photo: man, people: { x: -900, y: -250, scale: 1.6 } });
poster("poster-family-lime", "Poster — family, lime", { bg: "lime", fig: "grass", logo: "forest", photo: family, people: { x: -500, y: -100, scale: 1.3 } });
poster("poster-couple-forest", "Poster — couple, forest", { bg: "forest", fig: "mint", logo: "cream", photo: couple, people: { x: -1000, y: -300, scale: 1.7 } });
poster("poster-delivery-cream", "Poster — delivery, cream", { bg: "cream", fig: "lavender", logo: "ink", photo: delivery, people: { x: -300, y: -150, scale: 1.5 } });
newRow();

// --- Door cards 1200 × 720 -------------------------------------------------------------------------------
function door(id, label, { panel, back, fig, ink, logo, photo = "couple", circle = true, people = {} }) {
	const [x, y] = place(1200, 720, 3);
	const f = frame(id, label, x, y, 1200, 720);
	f.bg("cream");
	f.bg(panel, { x: 0, y: 0, width: 515, height: 720 }, "panel");
	if (circle) f.circle("circle", back, 330, 300, 150);
	f.people(fig, { x: -13, y: 150, scale: 1.1, ...people });
	if (photo === "couple") f.photo("photo", "couple", -40, 90, 780);
	else f.photo("photo", "man", 120, 120, 300);
	f.text("title", ink, "The Door\nfrom Unmet\nto Met", { x: 575, y: 40, width: 600, fontSize: 96, leading: 104, fontStyle: "italic" });
	f.logo(logo, 40, 40, 90);
	f.done();
}
door("door-old-figure", "Door — old logo figure", { panel: "grass", back: "pine", fig: "lavender", ink: "ink", logo: "cream" });
door("door-new-figure", "Door — new logo figure", { panel: "grass", back: "pine", fig: "lavender", ink: "ink", logo: "cream" });
door("door-lime", "Door — lime", { panel: "lime", back: "lavender", fig: "lavender", ink: "ink", logo: "ink", people: { x: -250, y: 80, scale: 1.3 } });
newRow();
door("door-forest", "Door — forest", { panel: "forest", back: "mint", fig: "mint", ink: "forest", logo: "cream", people: { x: -100, y: 120, scale: 1.2 } });
door("door-man", "Door — man", { panel: "leaf", back: "pine", fig: "pine", ink: "pine", logo: "pine", photo: "man", people: { x: 300, y: 220, scale: 1 } });
newRow();

// --- Message cards 600 × 800 -------------------------------------------------------------------------------
function message(id, label, { bg, fig, ink, logo, text, size = 78, people = {} }) {
	const [x, y] = place(600, 800, 2);
	const f = frame(id, label, x, y, 600, 800);
	f.bg(bg);
	f.people(fig, { x: -700, y: -150, scale: 1.5, ...people });
	f.text("title", ink, text, { x: 300, y: 250, width: 560, fontSize: size, leading: size * 1.08, align: "center" });
	f.logo(logo, 260, 730, 80);
	f.done();
}
message("message-need", "Message — need / door", { bg: "leaf", fig: "forest", ink: "cream", logo: "forest", text: "You Have\na Need,\nWe Have\na Door" });
message("message-need-forest", "Message — need / door, forest", { bg: "forest", fig: "mint", ink: "cream", logo: "mint", text: "You Have\na Need,\nWe Have\na Door", people: { x: -1560, y: -350, scale: 1.8 } });
message("message-met", "Message — unmet to met", { bg: "cream", fig: "lavender", ink: "ink", logo: "ink", text: "From\nUnmet\nto Met", size: 92, people: { x: -50, y: -100, scale: 1.4 } });
message("message-meals", "Message — meals", { bg: "lavender", fig: "ink", ink: "cream", logo: "cream", text: "A Meal\nat the\nDoor", size: 92, people: { x: -800, y: -200, scale: 1.6 } });

peopleCluster();
if (process.env.PREVIEW) { b.node("preview", "core/frame", -1400, -2900, { width: 1200, height: 800 }); b.edge(sharedRibbon("mint"), "marks", "preview", "marks"); }

// --- Apply: clear the Document, then insert everything in one transaction ----------------------------
const current = JSON.parse(await call("get_document", { document: DOC }));
const clear = [
	...Object.keys(current.edges ?? {}).map((id) => ({ type: "remove", path: ["edges", id] })),
	...Object.keys(current.nodes ?? {}).map((id) => ({ type: "remove", path: ["nodes", id] })),
	...(current.clusters ? [{ type: "remove", path: ["clusters"] }] : []),
];
const result = await call("apply_transaction", { document: DOC, name: "build campaign frames", operations: [...clear, ...b.finish()] });
console.log(JSON.parse(result).position, "ops:", clear.length + b.ops.length);
