// ribbon's Display: the same scene the node outputs (ribbon-scene.js), on its own canvas, with the
// output frame outlined and what lies outside it dimmed. Drag to orbit the camera (editing `yaw`
// and `pitch`) and the wheel to zoom (editing `zoom`), both live and one edit on release; a wired
// field holds still.

import h from "solid-js/h";
import { createEffect, onCleanup, untrack } from "solid-js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FOV, createRibbonScene, fitDistance } from "./ribbon-scene.js";

const NO_MARKS = [];
const DEG = Math.PI / 180;
const DEFAULTS = { yaw: 0, pitch: 20, zoom: 1 };

export function RibbonDisplay({ data, result, editFields }) {
	const inputs = () => ({ ...DEFAULTS, ...data(), ...(result()?.inputs ?? {}) });
	const wired = () => result()?.wired ?? [];

	// Reuses the accordion's stage styles: a canvas filling the node, the frame over it, a bar below.
	const stage = h("div.accordion-stage")();
	const canvas = document.createElement("canvas");
	const frameBox = h("div.accordion-frame")();
	stage.append(canvas, frameBox);
	// The Board pans on a background drag and on the wheel: both belong to the scene here.
	for (const type of ["pointerdown", "wheel", "dblclick"]) stage.addEventListener(type, (event) => event.stopPropagation());

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setPixelRatio(devicePixelRatio);
	renderer.setClearColor(0x000000, 0);
	const world = createRibbonScene(renderer);
	const { camera } = world;

	let frame = 0;
	function render() {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			renderer.render(world.scene, camera);
		});
	}
	const refresh = () => {
		const outputs = untrack(() => result()?.outputs);
		if (!outputs?.mesh) return;
		world.update({ inputs: untrack(inputs), mesh: outputs.mesh, marks: outputs.tile?.marks ?? NO_MARKS, redraw: refresh });
		// The camera's distance follows the ribbon's size, so a new shape re-aims it.
		if (!orbiting) place();
		render();
	};

	// ---- the view: the stage shows the output frame whole, centred, and more around it
	let stageSize = { width: 0, height: 0 };
	const frameAspect = () => {
		const { frameWidth, frameHeight } = untrack(inputs);
		return frameWidth / frameHeight;
	};
	const lens = () => {
		const { width, height } = stageSize;
		const stageAspect = width / height;
		const aspect = frameAspect();
		if (stageAspect >= aspect) return { fov: FOV, box: { width: height * aspect, height } };
		const fov = (2 * Math.atan((Math.tan((FOV / 2) * DEG) * aspect) / stageAspect)) / DEG;
		return { fov, box: { width, height: width / aspect } };
	};
	const place = () => {
		if (!stageSize.width) return;
		const { fov, box } = lens();
		world.aim(untrack(inputs), { aspect: stageSize.width / stageSize.height, fov });
		controls.target.set(0, 0, 0);
		controls.update();
		Object.assign(frameBox.style, {
			width: `${box.width}px`,
			height: `${box.height}px`,
			left: `${(stageSize.width - box.width) / 2}px`,
			top: `${(stageSize.height - box.height) / 2}px`,
		});
	};

	// ---- camera: orbiting and zooming edit yaw, pitch and zoom
	const controls = new OrbitControls(camera, canvas);
	controls.enablePan = false;
	controls.rotateSpeed = 0.5;
	const reading = () => {
		const { x, y, z } = camera.position;
		const distance = camera.position.length();
		const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
		return {
			yaw: round(Math.atan2(x, z) / DEG, 1),
			pitch: round(Math.asin(y / distance) / DEG, 1),
			zoom: round(fitDistance(untrack(() => result()?.outputs?.mesh?.radius), frameAspect()) / distance, 3),
		};
	};
	const free = (fields) => Object.fromEntries(Object.entries(fields).filter(([field]) => !untrack(wired).includes(field)));
	let orbiting = null; // the fields the gesture last edited, while one is under way
	const finish = () => {
		const { moved, ...fields } = orbiting ?? {};
		orbiting = null;
		if (moved) editFields(free(fields), false);
	};
	// The controls start and end a gesture on every wheel notch; a run of notches is one edit.
	let wheeling = 0;
	stage.addEventListener(
		"wheel",
		() => {
			clearTimeout(wheeling);
			wheeling = setTimeout(() => {
				wheeling = 0;
				finish();
			}, 250);
		},
		{ capture: true },
	);
	let base = {};
	controls.addEventListener("start", () => {
		if (orbiting) return;
		orbiting = {};
		const { yaw, pitch, zoom } = untrack(inputs);
		base = { yaw, pitch, zoom };
	});
	controls.addEventListener("change", () => {
		render();
		if (!orbiting) return;
		const { moved, ...last } = orbiting;
		const next = Object.fromEntries(Object.entries(free(reading())).filter(([field, value]) => field in last || value !== base[field]));
		if (Object.entries(next).some(([field, value]) => last[field] !== value)) {
			orbiting = { ...last, ...next, moved: true };
			editFields(next, true);
		}
	});
	controls.addEventListener("end", () => {
		if (!wheeling) finish();
	});

	// Follows the fields (unless this gesture is what changed them) and holds wired ones still.
	createEffect(() => {
		const { pitch, yaw } = inputs();
		const fixed = wired();
		controls.enableRotate = !(fixed.includes("pitch") && fixed.includes("yaw"));
		controls.enableZoom = !fixed.includes("zoom");
		const polar = (90 - Math.max(-89.9, Math.min(89.9, pitch))) * DEG;
		controls.minPolarAngle = fixed.includes("pitch") ? polar : 0;
		controls.maxPolarAngle = fixed.includes("pitch") ? polar : Math.PI;
		controls.minAzimuthAngle = fixed.includes("yaw") ? yaw * DEG : -Infinity;
		controls.maxAzimuthAngle = fixed.includes("yaw") ? yaw * DEG : Infinity;
		if (!orbiting) untrack(place);
		render();
	});

	const resize = () => {
		const width = stage.clientWidth;
		const height = stage.clientHeight;
		if (!width || !height) return;
		stageSize = { width, height };
		renderer.setSize(width, height, false);
		place();
		render();
	};
	const observer = new ResizeObserver(resize);
	observer.observe(stage);

	// ---- the scene follows the node: its marks, its shape and the look
	createEffect(() => {
		inputs();
		result()?.outputs?.tile;
		result()?.outputs?.mesh;
		untrack(refresh);
	});

	const reset = () => {
		const fields = free(DEFAULTS);
		if (Object.keys(fields).length) editFields(fields, false);
	};

	onCleanup(() => {
		cancelAnimationFrame(frame);
		clearTimeout(wheeling);
		observer.disconnect();
		controls.dispose();
		world.dispose();
		renderer.dispose();
		renderer.forceContextLoss();
	});

	return h(
		"div.accordion",
		stage,
		h("div.accordion-bar", [
			h("span", () => `${inputs().shape === "plan" ? "plan" : `${inputs().turns ?? 0} turns`} · ${Math.round(result()?.outputs?.length ?? 0)} pt long`),
			h("button", { onClick: reset }, "Reset view"),
		]),
	);
}
