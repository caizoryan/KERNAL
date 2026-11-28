// The accordion's three.js scene, browser-only, shared by the node's output and its Display so
// both show the same picture: the panels with the marks mapped across them, two lights, and a
// camera aimed by `yaw`, `pitch` and `zoom` at the frame's shape (`frameWidth` × `frameHeight`).
//
// createAccordionRuntime is the output's renderer (one per node, kept in its resource slot): it
// draws the scene onto an offscreen canvas the node outputs as a bitmap mark. The Display makes
// its own scene with createAccordionScene and draws it on its own canvas, as a WebGL context
// can't share textures with another.

import * as THREE from "three";
import { renderMarks } from "../../app/renderers/canvas.js";
import { colour } from "../../app/renderers/colour.js";

// The flat sheet's texture is drawn at up to this many pixels along its longer side.
const MAX_TEXTURE = 4096;
export const FOV = 35;
const DEG = Math.PI / 180;

// No background: the scene is transparent around the paper.
const isNone = (value) => value == null || value === "" || value === "none" || value === "transparent";
const css = (value, fallback) => new THREE.Color(colour(value ?? fallback) || fallback);

// How far the camera sits at zoom 1: far enough that the flat sheet fits the frame across and up,
// with a margin, for a vertical field of view of FOV.
export function fitDistance({ length, height }, aspect) {
	const tan = Math.tan((FOV / 2) * DEG);
	return 1.15 * Math.max(length / 2 / (tan * aspect), height / 2 / tan);
}

// The camera's position for `yaw` (degrees round the sheet, 0 facing its front), `pitch` (degrees
// above it) and `zoom`, looking at the sheet's centre.
export function cameraPosition({ yaw = 20, pitch = 15, zoom = 1, length, height, frameWidth, frameHeight }) {
	const d = fitDistance({ length, height }, frameWidth / frameHeight) / Math.max(zoom || 1, 1e-3);
	const p = Math.max(-89.9, Math.min(89.9, pitch)) * DEG;
	const y = yaw * DEG;
	return new THREE.Vector3(d * Math.cos(p) * Math.sin(y), d * Math.sin(p), d * Math.cos(p) * Math.cos(y));
}

export function createAccordionScene(renderer) {
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(FOV, 4 / 3, 1, 50000);
	scene.add(new THREE.AmbientLight(0xffffff, 1.4));
	const sun = new THREE.DirectionalLight(0xffffff, 1.6);
	sun.position.set(-0.6, 0.8, 1);
	scene.add(sun);
	const sheet = new THREE.Group();
	scene.add(sheet);

	// ---- the marks, drawn onto the flat sheet when they or the sheet change
	const texCanvas = document.createElement("canvas");
	const texture = new THREE.CanvasTexture(texCanvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
	// Each side's materials, lit (the folds shade) or flat (`shadow` off), as the ribbon's. The front
	// is the painted sheet; where it is clear (no `paper`, and nothing printed) it is cut away. The
	// back is its `back` colour; with none it is clear, and the marks show through it, mirrored as
	// seen from behind and cut away where the sheet is clear.
	// Texels fainter than this are cut away: they write no depth, so what lies behind shows.
	const CUT = 0.05;
	const sides = (Material) => ({
		front: new Material({ map: texture, side: THREE.FrontSide, transparent: true, alphaTest: CUT }),
		back: new Material({ side: THREE.BackSide }),
		print: new Material({ map: texture, side: THREE.BackSide, transparent: true, alphaTest: CUT }),
	});
	const lit = sides(THREE.MeshLambertMaterial);
	const flat = sides(THREE.MeshBasicMaterial);
	const allMaterials = [lit, flat].flatMap((set) => Object.values(set));
	const edges = new THREE.LineBasicMaterial({ color: 0x9a948a });

	let painted = null; // what the texture was last painted from
	let stale = false; // an image the marks need arrived after the last paint
	const paint = ({ marks, length, height, paper }, redraw) => {
		if (!stale && painted && painted.marks === marks && painted.length === length && painted.height === height && painted.paper === paper) return;
		stale = false;
		painted = { marks, length, height, paper };
		const scale = Math.min(3, MAX_TEXTURE / Math.max(length, height, 1));
		const onImage = () => {
			stale = true;
			redraw?.();
		};
		// No paper: only the marks are painted, the rest of the sheet clear.
		renderMarks(texCanvas, marks, { width: length, height, scale, background: isNone(paper) ? null : paper, redraw: onImage });
		texture.dispose(); // the canvas may have changed size: give it a fresh GPU texture
		texture.needsUpdate = true;
	};

	// ---- the panels, rebuilt on every update. A panel brings its own `mesh` ({ positions, uvs,
	// index, outline }: flat arrays, uv over the flat sheet, outline one loop), as the radial
	// accordion's wedges do, or is the accordion's upright quad from its fold edges.
	const quad = ({ from, to, start, width }, length, top) => {
		const positions = [from.x, -top, from.z, to.x, -top, to.z, to.x, top, to.z, from.x, top, from.z];
		const u0 = start / length;
		const u1 = (start + width) / length;
		return { positions, uvs: [u0, 0, u1, 0, u1, 1, u0, 1], index: [0, 1, 2, 0, 2, 3], outline: positions };
	};
	let ends = []; // the meshes a drag on which folds the sheet, each with its side (-1 or 1)
	const build = ({ length, height, shadow, outline, back }, panels) => {
		for (const child of [...sheet.children]) {
			sheet.remove(child);
			child.geometry?.dispose();
		}
		const materials = shadow === "no" ? flat : lit;
		const clearBack = isNone(back);
		const top = height / 2;
		ends = [];
		panels.forEach((panel, i) => {
			const mesh = panel.mesh ?? quad(panel, length, top);
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute("position", new THREE.Float32BufferAttribute(mesh.positions, 3));
			geometry.setAttribute("uv", new THREE.Float32BufferAttribute(mesh.uvs, 2));
			geometry.setIndex(mesh.index);
			geometry.computeVertexNormals();
			const face = new THREE.Mesh(geometry, materials.front);
			// The back: its colour, or with none, clear with the marks showing through.
			const rear = new THREE.Mesh(geometry, clearBack ? materials.print : materials.back);
			sheet.add(face, rear);
			if (outline !== "no") {
				// The outline has its own corners: the face's index would also draw its diagonal.
				const corners = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(mesh.outline, 3));
				sheet.add(new THREE.LineLoop(corners, edges));
			}
			if (i === 0) ends.push({ side: -1, meshes: [face, rear] });
			if (i === panels.length - 1) ends.push({ side: 1, meshes: [face, rear] });
		});
	};

	return {
		scene,
		camera,
		sheet,
		ends: () => ends,
		// `inputs` are the node's resolved inputs, `panels` its folded panels, `marks` the flat
		// sheet's layout. `redraw` is called when an image the marks need arrives late.
		update({ inputs, panels, marks, redraw }) {
			const { length, height, paper, back, background } = inputs;
			paint({ marks, length, height, paper }, redraw);
			if (!isNone(back)) for (const materials of [lit, flat]) materials.back.color = css(back, "#e8e4dc");
			scene.background = isNone(background) ? null : css(background, "#f4f2ee");
			build(inputs, panels);
		},
		// Aims the camera from the fields, for a view of `aspect` whose vertical field is `fov`.
		aim(inputs, { aspect = inputs.frameWidth / inputs.frameHeight, fov = FOV } = {}) {
			camera.position.copy(cameraPosition(inputs));
			camera.lookAt(0, 0, 0);
			camera.aspect = aspect;
			camera.fov = fov;
			camera.updateProjectionMatrix();
		},
		dispose() {
			for (const child of sheet.children) child.geometry?.dispose();
			[...allMaterials, edges, texture].forEach((thing) => thing.dispose());
		},
	};
}

// The node's output renderer: draws the scene at frameWidth × frameHeight points, `resolution`
// pixels per point, onto a canvas kept for the bitmap mark.
export function createAccordionRuntime() {
	const canvas = document.createElement("canvas");
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
	renderer.setClearColor(0x000000, 0);
	const view = createAccordionScene(renderer);
	return {
		canvas,
		render({ inputs, panels, marks, redraw }) {
			const { frameWidth, frameHeight, resolution = 2 } = inputs;
			renderer.setPixelRatio(1);
			renderer.setSize(Math.max(1, Math.round(frameWidth * resolution)), Math.max(1, Math.round(frameHeight * resolution)), false);
			view.update({ inputs, panels, marks, redraw });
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
