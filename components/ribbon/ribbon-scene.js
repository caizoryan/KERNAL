// The ribbon's three.js scene, browser-only, shared by the node's output and its Display so both
// show the same picture: the strip with its marks painted along it, two lights, and a
// camera aimed by `yaw`, `pitch` and `zoom` at the frame's shape (`frameWidth` × `frameHeight`).
//
// The ribbon's shape arrives as a mesh (ribbon.js, ribbonMesh): a coil, or a strip stood up along
// a plan. One tile of marks is painted onto a canvas and repeated along the ribbon by the texture,
// so a long ribbon keeps its marks sharp; `offset` slides the texture along without repainting.
//
// createRibbonRuntime is the output's renderer (one per node, kept in its resource slot): it draws
// the scene onto an offscreen canvas the node outputs as a bitmap mark. The Display makes its own
// scene with createRibbonScene and draws it on its own canvas, as a WebGL context can't share
// textures with another.

import * as THREE from "three";
import { renderMarks } from "../../app/renderers/canvas.js";
import { colour } from "../../app/renderers/colour.js";
import { tileLength } from "./ribbon-geometry.js";

// The tile's texture is drawn at up to this many pixels along its longer side, and at most this
// many pixels per point.
const MAX_TEXTURE = 4096;
const MAX_DENSITY = 4;
export const FOV = 35;
const DEG = Math.PI / 180;

const isNone = (value) => value == null || value === "" || value === "none" || value === "transparent";
const css = (value, fallback) => new THREE.Color(colour(value ?? fallback) || fallback);

// How far the camera sits at zoom 1: far enough that a ribbon reaching `radius` from its centre
// fits the frame across and up, from any side, with a margin, for a vertical field of view of FOV.
export function fitDistance(radius, aspect) {
	const tan = Math.tan((FOV / 2) * DEG);
	const r = Math.max(radius || 0, 1);
	return 1.1 * Math.max(r / tan, r / (tan * aspect));
}

// The camera's position for `yaw` (degrees round the ribbon, 0 facing it), `pitch` (degrees
// above) and `zoom`, looking at the ribbon's centre, which reaches `radius` from it.
export function cameraPosition(inputs, radius) {
	const { yaw = 0, pitch = 20, zoom = 1, frameWidth, frameHeight } = inputs;
	const d = fitDistance(radius, frameWidth / frameHeight) / Math.max(zoom || 1, 1e-3);
	const p = Math.max(-89.9, Math.min(89.9, pitch)) * DEG;
	const y = yaw * DEG;
	return new THREE.Vector3(d * Math.cos(p) * Math.sin(y), d * Math.sin(p), d * Math.cos(p) * Math.cos(y));
}

export function createRibbonScene(renderer) {
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(FOV, 4 / 3, 1, 100000);
	scene.add(new THREE.AmbientLight(0xffffff, 1.5));
	const sun = new THREE.DirectionalLight(0xffffff, 1.5);
	sun.position.set(-0.6, 0.8, 1);
	scene.add(sun);
	// The ribbon; a coil is leaned `tilt` degrees in the picture plane.
	const coil = new THREE.Group();
	scene.add(coil);

	const texCanvas = document.createElement("canvas");
	const texture = new THREE.CanvasTexture(texCanvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.wrapS = THREE.RepeatWrapping;
	texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
	const maxTexture = Math.min(MAX_TEXTURE, renderer.capabilities.maxTextureSize);
	// Each side's materials, lit (the folds shade) or flat (`shadow` off). The front is the painted
	// tile; where it is clear (no `paper`, and nothing printed) the front is cut away. The back is
	// two layers on one surface: `plain`, the `back` colour (hidden when there is none), and
	// `print`, the tile seen through the paper (hidden with `showThrough` off), drawn just in front
	// of the plain layer and cut away where the tile is clear.
	// Texels fainter than this are cut away: they write no depth, so what lies behind shows.
	const CUT = 0.05;
	const sides = (Material) => ({
		front: new Material({ map: texture, side: THREE.FrontSide, transparent: true, alphaTest: CUT }),
		plain: new Material({ side: THREE.BackSide }),
		print: new Material({ map: texture, side: THREE.BackSide, transparent: true, alphaTest: CUT, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
	});
	const lit = sides(THREE.MeshLambertMaterial);
	const flat = sides(THREE.MeshBasicMaterial);
	const allMaterials = [lit, flat].flatMap((set) => Object.values(set));

	// ---- one tile of marks, painted when they or the tile's size change
	let painted = null;
	let stale = false; // an image the marks need arrived after the last paint
	const paint = ({ marks, tile, width, paper }, redraw) => {
		if (!stale && painted && painted.marks === marks && painted.tile === tile && painted.width === width && painted.paper === paper) return;
		stale = false;
		painted = { marks, tile, width, paper };
		const density = Math.min(MAX_DENSITY, maxTexture / Math.max(tile, width, 1));
		const onImage = () => {
			stale = true;
			redraw?.();
		};
		// No paper: only the marks are painted, the rest of the tile clear.
		renderMarks(texCanvas, marks, { width: tile, height: width, scale: density, background: isNone(paper) ? null : paper, redraw: onImage });
		texture.dispose(); // the canvas may have changed size: give it a fresh GPU texture
		texture.needsUpdate = true;
	};

	// ---- the strip, rebuilt when its mesh changes
	let mesh = null;
	let built = null;
	const build = (next) => {
		if (next === built && mesh) return;
		built = next;
		for (const child of [...coil.children]) coil.remove(child);
		mesh?.geometry.dispose();
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.Float32BufferAttribute(next.position, 3));
		geometry.setAttribute("uv", new THREE.Float32BufferAttribute(next.uv, 2));
		geometry.setIndex(next.index);
		geometry.computeVertexNormals();
		mesh = { geometry, front: new THREE.Mesh(geometry), plain: new THREE.Mesh(geometry), print: new THREE.Mesh(geometry) };
		// The back's print is drawn after its plain colour, over it.
		mesh.print.renderOrder = 1;
		coil.add(mesh.front, mesh.plain, mesh.print);
	};

	return {
		scene,
		camera,
		coil,
		// `inputs` are the node's resolved inputs, `mesh` its shape (ribbonMesh) and `marks` the
		// marks for one tile. `redraw` is called when an image the marks need arrives late.
		update({ inputs, mesh: shape, marks, redraw }) {
			const { width, paper, back, background, shadow, showThrough, offset = 0, tilt = 0 } = inputs;
			const { length } = shape;
			const tile = tileLength(inputs, length);
			paint({ marks, tile, width, paper }, redraw);
			build(shape);
			const materials = shadow === "no" ? flat : lit;
			for (const layer of ["front", "plain", "print"]) mesh[layer].material = materials[layer];
			// The back: its colour, unless it has none (then it is clear), with the marks showing
			// through, mirrored as seen from behind and tinted by that colour, unless `showThrough`
			// is off. With no back colour the marks show through untinted.
			const clearBack = isNone(back);
			mesh.plain.visible = !clearBack;
			mesh.print.visible = showThrough !== "no";
			for (const set of [lit, flat]) {
				set.plain.color = clearBack ? new THREE.Color(0xffffff) : css(back, "#d9d5cc");
				set.print.color = set.plain.color;
			}
			// The texture spans one tile; across the ribbon's length it repeats length / tile times,
			// slid `offset` points along.
			texture.repeat.set(Math.max(length, 1e-6) / tile, 1);
			texture.offset.set(-(offset || 0) / tile, 0);
			// A plan stands on its floor, so only a coil leans.
			coil.rotation.z = inputs.shape === "plan" ? 0 : (tilt || 0) * DEG;
			scene.background = isNone(background) ? null : css(background, "#f4f2ee");
		},
		aim(inputs, { aspect = inputs.frameWidth / inputs.frameHeight, fov = FOV } = {}) {
			camera.position.copy(cameraPosition(inputs, built?.radius));
			camera.lookAt(0, 0, 0);
			// Near and far follow the distance, so the depth buffer stays sharp whatever the size.
			const distance = camera.position.length();
			camera.near = distance / 50;
			camera.far = distance * 50;
			camera.aspect = aspect;
			camera.fov = fov;
			camera.updateProjectionMatrix();
		},
		dispose() {
			mesh?.geometry.dispose();
			[...allMaterials, texture].forEach((thing) => thing.dispose());
		},
	};
}

// The node's output renderer: draws the scene at frameWidth × frameHeight points, `resolution`
// pixels per point, onto a canvas kept for the bitmap mark.
export function createRibbonRuntime() {
	const canvas = document.createElement("canvas");
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
	renderer.setClearColor(0x000000, 0);
	const view = createRibbonScene(renderer);
	return {
		canvas,
		render({ inputs, mesh, marks, redraw }) {
			const { frameWidth, frameHeight, resolution = 2 } = inputs;
			renderer.setPixelRatio(1);
			renderer.setSize(Math.max(1, Math.round(frameWidth * resolution)), Math.max(1, Math.round(frameHeight * resolution)), false);
			view.update({ inputs, mesh, marks, redraw });
			view.aim(inputs);
			renderer.render(view.scene, view.camera);
			return canvas;
		},
		dispose() {
			view.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}
