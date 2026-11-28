// accordion's Display: the same scene the node outputs (accordion-scene.js), on its own canvas,
// with the output frame outlined and what lies outside it dimmed. Drag empty space to orbit the
// camera (editing `yaw` and `pitch`), the wheel to zoom (editing `zoom`), both live and one edit
// on release; a wired field holds still. Drag either end panel of the sheet to fold it in or out,
// live and one edit on release; a wired `fold` is never edited.

import h from "solid-js/h";
import { createEffect, onCleanup, untrack } from "solid-js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FOV, createAccordionScene, fitDistance } from "./accordion-scene.js";
import { foldForReach, foldPanels, reach } from "./accordion-geometry.js";

const NO_MARKS = [];
const DEG = Math.PI / 180;
const DEFAULTS = { yaw: 20, pitch: 15, zoom: 1 };

// The accordion's own part in the Display: its panels, how dragging an end folds it, and its bar.
// The radial accordion brings its own (radial-accordion-display.js).
//   scene(inputs)        the inputs as the scene takes them (with the flat sheet's length and height)
//   panels(inputs)       the folded panels, when the result has none yet
//   normal(camera)       the plane a drag moves on faces this way (through the grabbed point)
//   grab(inputs, end)    what a drag on an `end` ({ side, point }) starts from
//   pull(inputs, drag, point)  the fold for the pointer now at `point` on that plane
//   cursor, label(result, inputs)
export const accordionKind = {
	scene: (inputs) => inputs,
	panels: foldPanels,
	// Containing the sheet's axis (x) and facing the camera as squarely as it can, so x reads
	// steadily from any view but end-on.
	normal: (camera) => camera.getWorldDirection(new THREE.Vector3()).setX(0),
	grab: (p, end) => ({ x0: end.point.x, half: reach(p) / 2 }),
	pull: (p, drag, point) => foldForReach(p, (drag.half + (point.x - drag.x0) * drag.side) * 2),
	cursor: "ew-resize",
	label: (result, inputs) => `${result?.outputs?.panels ?? 0} panels · fold ${Math.round((inputs.fold ?? 0) * 100)}%`,
};

export const AccordionDisplay = (props) => SheetDisplay(props, accordionKind);

export function SheetDisplay({ data, result, edit, editFields }, kind) {
	const inputs = () => kind.scene({ ...DEFAULTS, ...data(), ...(result()?.inputs ?? {}) });
	const wired = () => result()?.wired ?? [];
	const panels = () => result()?.outputs?.folded ?? kind.panels(inputs());

	const stage = h("div.accordion-stage")();
	const canvas = document.createElement("canvas");
	const frameBox = h("div.accordion-frame")();
	stage.append(canvas, frameBox);
	// The Board pans on a background drag and on the wheel: both belong to the scene here.
	for (const type of ["pointerdown", "wheel", "dblclick"]) stage.addEventListener(type, (event) => event.stopPropagation());

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setPixelRatio(devicePixelRatio);
	renderer.setClearColor(0x000000, 0);
	const world = createAccordionScene(renderer);
	const { camera } = world;

	// Drawn on the next animation frame, at most once per frame.
	let frame = 0;
	function render() {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			renderer.render(world.scene, camera);
		});
	}
	const refresh = () => {
		world.update({ inputs: untrack(inputs), panels: untrack(panels), marks: untrack(() => result()?.outputs?.sheet ?? NO_MARKS), redraw: refresh });
		render();
	};

	// ---- the view: the stage shows the output frame whole, centred, and more around it. With the
	// frame's own vertical field of view when the stage is wider than the frame, else a wider one.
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

	// ---- folding: pointer handling for the ends is added before the controls, so a grab on an
	// end can stop the controls from also orbiting.
	const raycaster = new THREE.Raycaster();
	const ndc = (event) => {
		const rect = canvas.getBoundingClientRect();
		return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
	};
	const endAt = (event) => {
		if (wired().includes("fold")) return null;
		raycaster.setFromCamera(ndc(event), camera);
		const hit = raycaster.intersectObjects(world.sheet.children.filter((child) => child.isMesh))[0];
		if (!hit) return null;
		const end = world.ends().find((candidate) => candidate.meshes.includes(hit.object));
		return end && { side: end.side, point: hit.point };
	};
	// Where the pointer is on the plane the drag moves on: through the grabbed point, facing as
	// the kind says.
	const along = (event, through) => {
		const normal = kind.normal(camera);
		if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
		const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), through);
		raycaster.setFromCamera(ndc(event), camera);
		return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
	};
	let drag = null;
	canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		const end = endAt(event);
		if (!end) return;
		event.stopImmediatePropagation();
		event.preventDefault();
		canvas.setPointerCapture(event.pointerId);
		const p = untrack(inputs);
		drag = { ...end, ...kind.grab(p, end), value: p.fold };
	});
	canvas.addEventListener("pointermove", (event) => {
		if (!drag) {
			canvas.style.cursor = endAt(event) ? kind.cursor : "grab";
			return;
		}
		const point = along(event, drag.point);
		if (!point) return;
		drag.value = Math.round(kind.pull(untrack(inputs), drag, point) * 1000) / 1000;
		edit("fold", drag.value, true);
	});
	const release = () => {
		if (!drag) return;
		const { value } = drag;
		drag = null;
		edit("fold", value, false);
	};
	canvas.addEventListener("pointerup", release);
	canvas.addEventListener("pointercancel", release);

	// ---- camera: orbiting and zooming edit yaw, pitch and zoom
	const controls = new OrbitControls(camera, canvas);
	controls.enablePan = false;
	// The stage is often small on the Board, where full speed turns too far per pixel.
	controls.rotateSpeed = 0.5;
	// The fields the camera now stands at, rounded: a tenth of a degree, a thousandth of zoom.
	const reading = () => {
		const { x, y, z } = camera.position;
		const distance = camera.position.length();
		const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
		return {
			yaw: round(Math.atan2(x, z) / DEG, 1),
			pitch: round(Math.asin(y / distance) / DEG, 1),
			zoom: round(fitDistance(untrack(inputs), frameAspect()) / distance, 3),
		};
	};
	const free = (fields) => Object.fromEntries(Object.entries(fields).filter(([field]) => !untrack(wired).includes(field)));
	let orbiting = null; // the fields the gesture last edited, while one is under way
	const finish = () => {
		const { moved, ...fields } = orbiting ?? {};
		orbiting = null;
		if (moved) editFields(free(fields), false);
	};
	// The controls start and end a gesture on every wheel notch; a run of notches is one edit,
	// made once the wheel has been still a moment.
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
	// A gesture edits only the fields it has moved from where they stood when it started.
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

	// ---- size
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

	// ---- the scene follows the node: its marks, the fold and the look
	createEffect(() => {
		inputs();
		panels();
		result()?.outputs?.sheet;
		untrack(refresh);
	});

	// The default angles and zoom, for unwired fields.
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
			h("span", () => kind.label(result(), inputs())),
			h("button", { onClick: reset }, "Reset view"),
		]),
	);
}
