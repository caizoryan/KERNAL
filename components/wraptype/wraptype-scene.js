// wraptype's three.js scene, browser-only: the text painted onto an open cylinder `arc` degrees
// round, `RADIUS` units from its axis and `BAND` tall, seen by a camera `distance` units away.
// Depth is faked by stacking copies of the cylinder, each a little further in, painted in the
// `edge` colour behind the `fill` front, so the letters read as solid slabs.
//
// createWraptypeRuntime is the output's renderer (one per node, kept in its resource slot): it
// draws the scene onto an offscreen canvas the node outputs as a bitmap mark. The text textures
// are repainted only when the type changes and the cylinders rebuilt only when `arc` or `depth`
// does, so turning the view stays cheap.

import * as THREE from "three";
import { colour } from "../../app/renderers/colour.js";
import { fontOf } from "./wraptype-font.js";

const RADIUS = 3;
const BAND = 2.2;
const TEXTURE_WIDTH = 2048;
const LAYERS_PER_DEPTH = 30;
const DEG = Math.PI / 180;

const isNone = (value) => value == null || value === "" || value === "none" || value === "transparent";


// The texture's height for the band at `arc` radians, so a texel is as tall as it is wide.
export const textureHeight = (arc) => Math.max(128, Math.min(2048, Math.round((TEXTURE_WIDTH * BAND) / (RADIUS * arc))));

// Paints the text across `canvas`, centred, shrunk to fit 94% of its width.
function paintText(canvas, p, fill, height) {
	canvas.width = TEXTURE_WIDTH;
	canvas.height = height;
	const g = canvas.getContext("2d");
	g.clearRect(0, 0, canvas.width, canvas.height);
	const chars = [...(p.text || " ")];
	const spacing = p.spacing ?? 0;
	let px = height * (p.size ?? 0.8);
	const measure = () => {
		g.font = fontOf(p, px);
		return chars.reduce((sum, ch) => sum + g.measureText(ch).width, 0) + spacing * px * (chars.length - 1);
	};
	let width = measure();
	if (width > TEXTURE_WIDTH * 0.94) {
		px *= (TEXTURE_WIDTH * 0.94) / width;
		width = measure();
	}
	const ascent = g.measureText("H").actualBoundingBoxAscent || px * 0.7;
	g.save();
	g.translate(TEXTURE_WIDTH / 2, height / 2);
	g.scale(1, p.stretch ?? 1);
	g.fillStyle = colour(fill) || "black";
	g.textBaseline = "alphabetic";
	let x = -width / 2;
	for (const ch of chars) {
		g.fillText(ch, x, ascent / 2);
		x += g.measureText(ch).width + spacing * px;
	}
	g.restore();
}

export function createWraptypeRuntime() {
	const canvas = document.createElement("canvas");
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
	renderer.setClearColor(0x000000, 0);
	renderer.setPixelRatio(1);
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
	const group = new THREE.Group();
	scene.add(group);

	const layer = () => {
		const source = document.createElement("canvas");
		const texture = new THREE.CanvasTexture(source);
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
		const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false });
		return { source, texture, material };
	};
	const face = layer();
	const edge = layer();

	let painted = null;
	const paint = (p, height, fontReady) => {
		const key = JSON.stringify([p.text, p.fontFamily, p.weight, p.fontStyle, p.size, p.stretch, p.spacing, p.fill, p.edge, height, fontReady]);
		if (key === painted) return;
		painted = key;
		paintText(face.source, p, p.fill, height);
		paintText(edge.source, p, p.edge, height);
		for (const { texture } of [face, edge]) {
			texture.dispose(); // the canvas may have changed size: give it a fresh GPU texture
			texture.needsUpdate = true;
		}
	};

	let built = null;
	const build = (arc, depth) => {
		const key = `${arc}:${depth}`;
		if (key === built) return;
		built = key;
		for (const mesh of [...group.children]) {
			group.remove(mesh);
			mesh.geometry.dispose();
		}
		const layers = depth > 0 ? Math.round(depth * LAYERS_PER_DEPTH) : 0;
		const step = layers ? depth / layers : 0;
		// Back to front: the innermost edge layer first, the face last, on top.
		for (let i = layers; i >= 0; i--) {
			const r = RADIUS - i * step;
			const geometry = new THREE.CylinderGeometry(r, r, BAND, 96, 1, true, -arc / 2, arc);
			const mesh = new THREE.Mesh(geometry, i ? edge.material : face.material);
			mesh.renderOrder = layers - i;
			group.add(mesh);
		}
	};

	return {
		canvas,
		// `p` is the node's resolved inputs; `fontReady` whether its font has loaded (a change
		// repaints the text once it has).
		render(p, fontReady) {
			const arc = Math.max(1, Math.min(360, p.arc ?? 150)) * DEG;
			paint(p, textureHeight(arc), fontReady);
			build(arc, Math.max(0, p.depth ?? 0));
			const { frameWidth, frameHeight, resolution = 2 } = p;
			renderer.setSize(Math.max(1, Math.round(frameWidth * resolution)), Math.max(1, Math.round(frameHeight * resolution)), false);
			camera.fov = p.fov ?? 45;
			camera.aspect = frameWidth / frameHeight;
			camera.position.set(0, 0, p.distance ?? 9);
			camera.updateProjectionMatrix();
			group.rotation.set((p.pitch ?? 0) * DEG, (p.turn ?? 0) * DEG, (p.roll ?? 0) * DEG, "ZXY");
			scene.background = isNone(p.background) ? null : new THREE.Color(colour(p.background) || "#ffffff");
			renderer.render(scene, camera);
			return canvas;
		},
		dispose() {
			for (const mesh of group.children) mesh.geometry.dispose();
			for (const { texture, material } of [face, edge]) {
				texture.dispose();
				material.dispose();
			}
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}
